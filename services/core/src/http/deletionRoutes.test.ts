// The routes of a deletion through the real boundary, each with its proof (deletionRoutes.ts): a document of a Space deleted with every
// row of it, by an administrator; a Space and a project marked deleted, read as none from then on; each refused to a member who
// administers nothing, and a project's to an administrator who does not own it; each asked again, 404; and what each costs, its
// statements and round trips on the server's log. A Space's deletion against a key's issue that names it, in both orders, and the keys
// that write in it revoked where those that read it stay; a Space's, a project's and its Space's creations asked again once the worker has
// deleted them, 422. The documents are written by the route's own statement and their first stage (repositories/testing/stageWorld.ts), in
// a Space of the minted form the path takes.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { projectIdOf, spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { keyProofOf, newTestKey } from '../../../../packages/seal/src/testing/signers.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { DELETION_KEPT_MS, purgeDeletedProject, purgeDeletedSpace } from '../repositories/deletions.ts';
import { DELETIONS_CHANNEL } from '../repositories/stepAsks.ts';
import { INGEST_QUEUE_BATCH } from '../worker/ingestWorker.ts';
import { KEEPS, UNTOLD } from '../masker/testing/untold.ts';
import { createDeletionRunner } from '../worker/deletionRunner.ts';
import { apiKeyWorld } from '../repositories/testing/apiKeyWorld.ts';
import { answersHeld, failingOnce, held, heldAt, soon } from '../repositories/testing/held.ts';
import { claimed, embedder, firstPorts, lockWaits, receive, stageJob, WAITS, type StageWorld } from '../repositories/testing/stageWorld.ts';
import { maskerWith, ORIGIN, refusal, rows, startHarness, type Harness, type Reply } from './testing/harness.ts';

let h: Harness;
const PRJ = projectIdOf('deletions');
const SPACE = spaceIdOf('deletions-1');
const OTHER_SPACE = spaceIdOf('deletions-2');
const OWNER = 'owner-deletions';
const ADMIN = 'admin-deletions';
const MEMBER = 'member-deletions';
let world: StageWorld;

before(async () => {
    // A masker whose one call is a key's minting, a project's root or a Space's first epoch key, a wrap of the minted form, its kid one of the suite's.
    // The masker's tells of a deletion, by workspace, in their order: what its sessions were told to drop.
    h = await startHarness({ relay: {}, masker: maskerWith({
        keyMint: async (asked) => ({ purpose: asked.space === null ? 1 : 2, space: asked.space, counter: 0, kid: `${'A'.repeat(42)}A`, blob: Buffer.alloc(60, 7).toString('base64url') }),
        erasureForget: async (asked) => { told.push(asked.workspace); return { sessions: 0 }; },
    }) });
    const r = rows(h);
    await r.project(PRJ, OWNER);
    await r.space(PRJ, SPACE);
    await r.space(PRJ, OTHER_SPACE);
    for (const subject of [OWNER, MEMBER]) await r.member(PRJ, SPACE, subject);
    await r.user(ADMIN);
    await h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${PRJ}, ${ADMIN}, ${OWNER})`;
    const [{ incarnation_id: incarnation }] = await h.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${PRJ}`;
    world = { projectId: PRJ, clusterId: SPACE, owner: OWNER, writer: OWNER, member: MEMBER, incarnation, project: { id: PRJ, incarnation } };
});
after(async () => { await h?.close(); });

const auth = (bearer: string) => ({ authorization: `Bearer ${bearer}` });

/** The workspaces the masker was told of a deletion in, in their order. */
const told: string[] = [];

/** The worker's instant once every mark a lesson made is due, on the harness's clock or the database's, whichever is later, and a second past. */
const due = () => Math.max(h.clock.now(), Date.now()) + DELETION_KEPT_MS + 1_000;

/** A document written in the world's Space, or in `space`, through its first stage: its passages, their words and vectors. */
async function written(content: string, space = SPACE): Promise<string> {
    const at: StageWorld = { ...world, clusterId: space };
    const received = await receive(h.scratch, at, { content });
    const [job] = await claimed(h.scratch, [stageJob(received, 1)]);
    assert.equal((await runStageOne(firstPorts(at, h.scratch.db, embedder()), job!)).kind, 'committed', 'the control: its first stage committed');
    // Its next stage's job, which no lesson here runs, out of the queue that the next document's first stage is claimed from.
    await h.scratch.sql`DELETE FROM core.ingest_jobs WHERE state = 'queued'`;
    return received.documentId;
}

/** The rows of a document in each store that holds its rows by its id. */
async function rowsOf(documentId: string): Promise<Record<string, number>> {
    const [counted] = await h.scratch.sql<Array<Record<string, number>>>`SELECT
        (SELECT count(*)::int FROM core.documents WHERE project_id = ${PRJ} AND document_id = ${documentId}) AS documents,
        (SELECT count(*)::int FROM core.passages WHERE project_id = ${PRJ} AND document_id = ${documentId}) AS passages,
        (SELECT count(*)::int FROM core.passage_lexicon WHERE project_id = ${PRJ} AND document_id = ${documentId}) AS words`;
    return counted!;
}

/** A request, its statements' first words and its round trips, on the relay the harness chains to the server. */
async function counted(t: TestContext, what: string, send: () => Promise<Reply>): Promise<{ reply: Reply; statements: string[]; roundTrips: number }> {
    h.log.clear();
    const before = h.relay!.counts().roundTrips;
    const reply = await send();
    const roundTrips = h.relay!.counts().roundTrips - before;
    const statements = h.log.statements().map((text) => text.trim().split(/\s+/).slice(0, 2).join(' ').toLowerCase());
    t.diagnostic(`${what}: ${statements.length} statements, ${roundTrips} round trips: ${JSON.stringify(statements)}`);
    return { reply, statements, roundTrips };
}

/** The deletion counter of the Space `space`, which a document's deletion moves first. */
const counterOf = async (space: string): Promise<bigint> => BigInt((await h.scratch.sql<Array<{ counter: string }>>`
    SELECT counter::text FROM core.deletion_counters WHERE project_id = ${PRJ} AND cluster_id = ${space}`)[0]!.counter);

// @lesson -- red with a document's deletion asked in a Space that does not hold it moving a counter, or reading more than its caller's statement in
// its transaction (storeErasure.ts, askedDocument): a turn of the document's Space in flight refused for a deletion that took nothing.
test('an administrator deletes a document of a Space: 204, every row of it gone, the other document kept, its Space\'s counter moved; asked again, or in another Space, 404, nothing taken and no counter moved', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const gone = await written('TEST The lease of the depot, signed in March.');
    const kept = await written('TEST The lease of the yard, renewed in May.');
    assert.deepEqual([await rowsOf(gone), await rowsOf(kept)], [{ documents: 1, passages: 1, words: 1 }, { documents: 1, passages: 1, words: 1 }], 'the control: both written');
    const counter = await counterOf(SPACE);
    const elsewhere = await counted(t, 'a document asked in another Space', () => h.request('DELETE', `/v1/projects/${PRJ}/spaces/${OTHER_SPACE}/documents/${gone}`,
        { headers: auth(admin.bearer) }));
    assert.deepEqual([elsewhere.reply.status, elsewhere.reply.body], [404, refusal('document_not_found')], 'named in a Space that does not hold it');
    assert.deepEqual([elsewhere.statements.length, elsewhere.roundTrips], [3, 4], 'BEGIN, the Space\'s counter with the caller, which moves none, ROLLBACK');
    assert.deepEqual(await rowsOf(gone), { documents: 1, passages: 1, words: 1 }, 'nothing taken');
    assert.equal(await counterOf(SPACE), counter, 'no counter moved');
    const deleted = await counted(t, 'a document deleted', () => h.request('DELETE', `/v1/projects/${PRJ}/spaces/${SPACE}/documents/${gone}`, { headers: auth(admin.bearer) }));
    assert.equal(deleted.reply.status, 204, JSON.stringify(deleted.reply.body));
    assert.equal(await counterOf(SPACE), counter + 1n, 'its Space\'s counter moved');
    assert.deepEqual([deleted.statements.length, deleted.roundTrips], [13, 24],
        'BEGIN, the Space\'s counter with the caller, the lock with the audit\'s line, six statements of the deletion, the walk of its derived answers, the upkeep\'s ask, COMMIT, its memory\'s settling');
    assert.deepEqual(await rowsOf(gone), { documents: 0, passages: 0, words: 0 }, 'every row of it gone');
    assert.deepEqual(await rowsOf(kept), { documents: 1, passages: 1, words: 1 }, 'the other document kept');
    const again = await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${SPACE}/documents/${gone}`, { headers: auth(admin.bearer) });
    assert.deepEqual([again.status, again.body], [404, refusal('document_not_found')], 'asked again');
});

test('a member who administers nothing is refused each deletion, 403 operation_not_permitted, and nothing is taken, no counter moved', WAITS, async () => {
    const member = await h.signIn(MEMBER, { use: 'admin' });
    const document = await written('TEST The minutes of the board.');
    const counter = await counterOf(SPACE);
    for (const path of [`/v1/projects/${PRJ}/spaces/${SPACE}/documents/${document}`, `/v1/projects/${PRJ}/spaces/${OTHER_SPACE}`, `/v1/projects/${PRJ}`]) {
        const reply = await h.request('DELETE', path, { headers: auth(member.bearer) });
        assert.deepEqual([reply.status, reply.body], [403, refusal('operation_not_permitted')], path);
    }
    assert.deepEqual(await rowsOf(document), { documents: 1, passages: 1, words: 1 }, 'the document kept');
    assert.equal(await counterOf(SPACE), counter, 'no counter moved');
    const [marks] = await h.scratch.sql<Array<{ spaces: number; projects: number }>>`SELECT
        (SELECT count(*)::int FROM core.clusters WHERE project_id = ${PRJ} AND deleted_at IS NOT NULL) AS spaces,
        (SELECT count(*)::int FROM core.projects WHERE project_id = ${PRJ} AND deleted_at IS NOT NULL) AS projects`;
    assert.deepEqual(marks, { spaces: 0, projects: 0 }, 'nothing marked deleted');
});

// @lesson -- red with a document's deletion that moves its Space's counter before it reads its caller and the Space asked (storeErasure.ts,
// askedDocument): a member's, or an administrator's naming another Space, held the counter, and a turn of that Space in flight was refused for it.
test('a document\'s deletion refused to a member, or asked in another Space, holds no counter: an administrator\'s of the document\'s Space alone waits on it', WAITS, async (t) => {
    const [admin, member] = [await h.signIn(ADMIN, { use: 'admin' }), await h.signIn(MEMBER, { use: 'admin' })];
    const document = await written('TEST The ledger of the slipway.');
    const letGo = await heldAt(t, h.scratch.sql, 'deletion_counters', 'UPDATE');
    const asked = (bearer: string, space: string) => h.request('DELETE', `/v1/projects/${PRJ}/spaces/${space}/documents/${document}`, { headers: auth(bearer) });
    const answer = (reply: Reply | 'waiting') => (reply === 'waiting' ? reply : [reply.status, reply.body]);
    assert.deepEqual(answer(await soon(asked(member.bearer, SPACE))), [403, refusal('operation_not_permitted')], 'a member\'s, refused holding nothing');
    assert.deepEqual(answer(await soon(asked(admin.bearer, OTHER_SPACE))), [404, refusal('document_not_found')], 'another Space\'s, none found holding nothing');
    const deleting = asked(admin.bearer, SPACE);
    assert.equal(await soon(deleting), 'waiting', 'the control: the administrator\'s, held at its Space\'s counter');
    await letGo();
    assert.equal((await deleting).status, 204);
});

// @lesson -- red with a document's deletion that finds its document gone under its lock committing the counter it moved (storeErasure.ts, eraseDocument,
// NothingErased): a turn of its Space in flight refused for a deletion that took nothing.
test('a document deleted by another while its deletion waits for its row: 404, nothing taken by it, its Space\'s counter moved back', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const document = await written('TEST The lease of the boatyard.');
    const counter = await counterOf(SPACE);
    const other = await h.scratch.sql.reserve();
    t.after(async () => { await other`ROLLBACK`.catch(() => undefined); other.release(); });
    await other`BEGIN`;
    await other`SELECT 1 FROM core.documents WHERE project_id = ${PRJ} AND document_id = ${document} FOR UPDATE`;
    const deleting = h.request('DELETE', `/v1/projects/${PRJ}/spaces/${SPACE}/documents/${document}`, { headers: auth(admin.bearer) });
    await lockWaits(t, h.scratch, 1, 'the deletion waits for the document\'s row', deleting);
    await other`DELETE FROM core.documents WHERE project_id = ${PRJ} AND document_id = ${document}`;
    await other`COMMIT`;
    const reply = await deleting;
    assert.deepEqual([reply.status, reply.body], [404, refusal('document_not_found')]);
    assert.equal(await counterOf(SPACE), counter, 'the counter it moved, moved back with its rollback');
});

test('a Space deleted: 204, from then on read as none, not listed; a document of it deleted meanwhile as the worker deletes it; asked again, 404 space_not_found', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const data = await h.signIn(OWNER);
    await rows(h).member(PRJ, OTHER_SPACE, OWNER);
    const inIt = await written('TEST The lease of the yard, a Space\'s last.', OTHER_SPACE);
    const listed = async () => ((await h.request('GET', `/v1/projects/${PRJ}/spaces`, { headers: auth(data.bearer) })).body as { data: Array<{ spaceId: string }> }).data.map((s) => s.spaceId);
    assert.ok((await listed()).includes(OTHER_SPACE), 'the control: listed before');
    const deleted = await counted(t, 'a Space deleted', () => h.request('DELETE', `/v1/projects/${PRJ}/spaces/${OTHER_SPACE}`, { headers: auth(admin.bearer) }));
    assert.equal(deleted.reply.status, 204, JSON.stringify(deleted.reply.body));
    assert.deepEqual([deleted.statements.length, deleted.roundTrips], [4, 6], 'BEGIN, the mark with its caller, the revocation, COMMIT');
    assert.ok(!(await listed()).includes(OTHER_SPACE), 'listed no more');
    assert.deepEqual(await rowsOf(inIt), { documents: 1, passages: 1, words: 1 }, 'the control: its rows the worker\'s to delete');
    const named = await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${OTHER_SPACE}/documents/${inIt}`, { headers: auth(admin.bearer) });
    assert.equal(named.status, 204, 'a document of it deleted by its route, its Space\'s mark read by none');
    assert.deepEqual(await rowsOf(inIt), { documents: 0, passages: 0, words: 0 }, 'its rows gone, as the worker\'s step takes them');
    const again = await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${OTHER_SPACE}`, { headers: auth(admin.bearer) });
    assert.deepEqual([again.status, again.body], [404, refusal('space_not_found')], 'asked again');
});

test('a project deleted by its owner alone: an administrator who does not own it 403 and nothing marked; the owner 204, the project read as none from then on; asked again, 404', WAITS, async (t) => {
    const project = projectIdOf('del-gone');
    await rows(h).project(project, OWNER);
    await h.scratch.sql`INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (${project}, ${ADMIN}, ${OWNER})`;
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const byAdmin = await h.request('DELETE', `/v1/projects/${project}`, { headers: auth(admin.bearer) });
    assert.deepEqual([byAdmin.status, byAdmin.body], [403, refusal('operation_not_permitted')], 'an administrator not its owner');
    const [{ marked }] = await h.scratch.sql<Array<{ marked: boolean }>>`SELECT deleted_at IS NOT NULL AS marked FROM core.projects WHERE project_id = ${project}`;
    assert.equal(marked, false, 'nothing marked');
    const deleted = await counted(t, 'a project deleted', () => h.request('DELETE', `/v1/projects/${project}`, { headers: auth(owner.bearer) }));
    assert.equal(deleted.reply.status, 204, JSON.stringify(deleted.reply.body));
    assert.deepEqual([deleted.statements.length, deleted.roundTrips], [1, 2], 'the mark with its caller, one statement');
    const read = await h.request('GET', `/v1/projects/${project}/policy`, { headers: auth(owner.bearer) });
    assert.deepEqual([read.status, read.body], [404, refusal('project_not_found')], 'read as no project');
    const again = await h.request('DELETE', `/v1/projects/${project}`, { headers: auth(owner.bearer) });
    assert.deepEqual([again.status, again.body], [404, refusal('project_not_found')], 'asked again');
});

/** A Space of the project of its own, made for one lesson. */
let spaces = 0;
async function newSpace(): Promise<string> {
    const space = spaceIdOf(`del-${++spaces}`);
    await rows(h).space(PRJ, space);
    return space;
}

/** A key's issue through its route, by the administrator `bearer`, its spaces and read spaces those given. */
function issue(bearer: string, app: string, spaces: readonly string[], readSpaces: readonly string[] = []): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys`;
    const key = newTestKey();
    const body = {
        appId: app, spaces, readSpaces, operations: ['ingest', 'search'], clientKey: key.jwk,
        clientKeyProof: keyProofOf(key, { method: 'POST', htu: `${ORIGIN}${target}`, iat: Math.floor(h.clock.now() / 1000), bearer }),
    };
    return h.request('POST', target, { headers: { ...auth(bearer), 'idempotency-key': randomUUID() }, body });
}

/** Whether each key is revoked, by its id. */
async function revokedOf(keyIds: readonly string[]): Promise<boolean[]> {
    const found = await h.scratch.sql<Array<{ key_id: string; revoked: boolean }>>`SELECT key_id, revoked_at IS NOT NULL AS revoked FROM core.api_keys WHERE key_id = ANY(${[...keyIds]})`;
    return keyIds.map((id) => found.find((k) => k.key_id === id)?.revoked ?? false);
}

// @lesson -- red with the revocation writing no audit line, or one for a key ended already (deletions.ts, deleteSpace, audit): the revoked
// keys' lines missing, or an expired key's line written though its end was not the deletion's.
test('a Space deleted revokes every key whose spaces name it, a rotation\'s heir with it, an audit line each live one, and keeps a key that only reads it, its read cone as it was', WAITS, async () => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const [gone, kept] = [await newSpace(), await newSpace()];
    const keys = apiKeyWorld(h.scratch);
    const app = await keys.app(PRJ);
    const at = new Date(h.clock.now() - 60_000);
    const writes = await keys.key({ projectId: PRJ, appId: app, heldBy: ADMIN, spaceIds: [gone], createdAt: at });
    const heir = await keys.replace(writes, 'rotation', { heldBy: ADMIN, spaceIds: [gone], createdAt: at }, new Date(h.clock.now() + 3_600_000));
    const both = await keys.key({ projectId: PRJ, appId: app, heldBy: ADMIN, spaceIds: [kept, gone], createdAt: at });
    const reads = await keys.key({ projectId: PRJ, appId: app, heldBy: ADMIN, spaceIds: [kept], readSpaceIds: [gone], createdAt: at });
    const ended = await keys.key({ projectId: PRJ, appId: app, heldBy: ADMIN, spaceIds: [gone], createdAt: new Date(at.getTime() - 60_000), expiresAt: new Date(at.getTime() - 1_000) });
    assert.deepEqual(await revokedOf([writes.keyId, heir.keyId, both.keyId, reads.keyId]), [false, false, false, false], 'the control: none revoked');
    const deleted = await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${gone}`, { headers: auth(admin.bearer) });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.deepEqual(await revokedOf([writes.keyId, heir.keyId, both.keyId, reads.keyId, ended.keyId]), [true, true, true, false, true],
        'the keys that write in it revoked, its lineage with it, an ended one too; the key that only reads it kept');
    const lines = await h.scratch.sql<Array<{ path: string; actor: string }>>`SELECT target_doc_path AS path, actor_id AS actor FROM core.audit_logs
        WHERE project_id = ${PRJ} AND action = 'api_key_revoked' AND target_doc_path = ANY(${[writes, heir, both, reads, ended].map((k) => `api_keys:${k.keyId}`)})
        ORDER BY 1`;
    assert.deepEqual([...lines], [writes, heir, both].map((k) => ({ path: `api_keys:${k.keyId}`, actor: ADMIN })).sort((a, b) => (a.path < b.path ? -1 : 1)),
        'a line each live key revoked, its administrator its actor; none for the key ended already');
    const read = await h.scratch.sql<Array<{ read_space_ids: string[] }>>`SELECT read_space_ids FROM core.api_keys WHERE key_id = ${reads.keyId}`;
    assert.deepEqual(read[0]!.read_space_ids, [gone], 'its read cone kept as it was, no write to the key');
});

// @lesson -- red with the issue's probe of its spaces holding no lock (delegation.ts, liveSpaces): the issue read the Space live on its
// snapshot, the mark not committed, waited for nothing, and wrote a key whose spaces name a deleted Space, which no revocation reached.
test('a key issued while a Space\'s deletion holds its mark waits for the deletion and is refused, 404 space_not_found, writing no key', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const gone = await newSpace();
    const app = await apiKeyWorld(h.scratch).app(PRJ);
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let marked!: () => void;
    const holding = new Promise<void>((resolve) => { marked = resolve; });
    const mark = h.scratch.sql.begin(async (q) => {
        await q`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${PRJ} AND cluster_id = ${gone}`;
        marked();
        await released;
    });
    t.after(() => release());
    await holding;
    const issued = issue(admin.bearer, app, [gone]);
    await lockWaits(t, h.scratch, 1, "the key's issue, on the Space's row", issued);
    release();
    await mark;
    const answer = await issued;
    assert.equal(answer.status, 404, JSON.stringify(answer.body));
    assert.equal((answer.body as { code?: string }).code, 'space_not_found');
    const named = await h.scratch.sql`SELECT 1 FROM core.api_keys WHERE ${gone} = ANY(space_ids)`;
    assert.equal(named.length, 0, 'no key names the deleted Space');
});

// @lesson -- red with the revocation read on the mark's own snapshot (deletions.ts, deleteSpace, one statement): a key whose issue held the
// Space's row committed while the mark waited, after that snapshot, and stayed unrevoked, its spaces naming a deleted Space.
test('a Space\'s deletion that waits for a key\'s issue holding its row revokes the key that issue committed', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const gone = await newSpace();
    const keys = apiKeyWorld(h.scratch);
    const app = await keys.app(PRJ);
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    let held!: () => void;
    const holding = new Promise<void>((resolve) => { held = resolve; });
    // An issue's hold of the Space's row, FOR SHARE, as its statement takes it; the mark waits on it, and the key is committed meanwhile,
    // after the snapshot the mark's statement took, before the hold ends.
    const delegation = h.scratch.sql.begin(async (q) => {
        await q`SELECT 1 FROM core.clusters WHERE project_id = ${PRJ} AND cluster_id = ${gone} AND deleted_at IS NULL FOR SHARE`;
        held();
        await released;
    });
    t.after(() => release());
    await holding;
    const deleting = h.request('DELETE', `/v1/projects/${PRJ}/spaces/${gone}`, { headers: auth(admin.bearer) });
    await lockWaits(t, h.scratch, 1, "the Space's mark, on the issue's hold of its row", deleting);
    const issuedId = (await keys.key({ projectId: PRJ, appId: app, heldBy: ADMIN, spaceIds: [gone], createdAt: new Date(h.clock.now() - 1_000) })).keyId;
    release();
    await delegation;
    const deleted = await deleting;
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    assert.deepEqual(await revokedOf([issuedId]), [true], 'the key the issue committed while the mark waited, revoked');
});

// @lesson -- red with the creation keeping no receipt with its row, or not reading one (creations.ts, writeSpace, keptAt, readSpaceCreation):
// the Space's row gone, its creation's key made a new Space, 201, where the contract says the key makes it no more.
test('a Space\'s creation asked again under its key once the worker deleted the Space answers 422 and makes nothing, as it does while the Space is marked', WAITS, async () => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const key = randomUUID();
    const create = () => h.request('POST', `/v1/projects/${PRJ}/spaces`, { headers: { ...auth(admin.bearer), 'idempotency-key': key }, body: { name: 'A Space made once' } });
    const made = await create();
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const spaceId = (made.body as { spaceId: string }).spaceId;
    assert.equal((await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${spaceId}`, { headers: auth(admin.bearer) })).status, 204);
    const marked = await create();
    assert.deepEqual([marked.status, marked.body], [422, refusal('idempotency_key_reused')], 'marked deleted, its row there');
    let purged = await purgeDeletedSpace(h.scratch.db, due(), INGEST_QUEUE_BATCH, KEEPS);
    while (purged !== null && purged.spaceId !== spaceId) purged = await purgeDeletedSpace(h.scratch.db, due(), INGEST_QUEUE_BATCH, KEEPS);
    assert.deepEqual(purged, { projectId: PRJ, spaceId }, 'the control: the worker deleted its row');
    const counted = async () => (await h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.clusters WHERE project_id = ${PRJ}`)[0]!.n;
    const before = await counted();
    const again = await create();
    assert.deepEqual([again.status, again.body], [422, refusal('idempotency_key_reused')], 'its row deleted, the receipt kept');
    assert.equal(await counted(), before, 'no Space made');
});

// @lesson -- red with a project's creation, or a Space's, keeping no receipt with its row (creations.ts, writeProject, writeSpace, keptAt):
// the rows gone, the project's key made a project anew and the Space's a Space in another project, each 201, where the contract says a key
// makes what it made no more.
test('a project\'s creation asked again under its key once the worker deleted the project answers 422, and so does a Space\'s under the key that made a Space of it; nothing made', WAITS, async () => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const [projectKey, spaceKey] = [randomUUID(), randomUUID()];
    const createProject = () => h.request('POST', '/v1/projects', { headers: { ...auth(owner.bearer), 'idempotency-key': projectKey }, body: { name: 'A project made once' } });
    const createSpace = (project: string) => h.request('POST', `/v1/projects/${project}/spaces`, { headers: { ...auth(owner.bearer), 'idempotency-key': spaceKey }, body: { name: 'A Space made once' } });
    const made = await createProject();
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const project = (made.body as { projectId: string }).projectId;
    const space = await createSpace(project);
    assert.equal(space.status, 201, JSON.stringify(space.body));
    assert.equal((await h.request('DELETE', `/v1/projects/${project}`, { headers: auth(owner.bearer) })).status, 204);
    const marked = await createProject();
    assert.deepEqual([marked.status, marked.body], [422, refusal('idempotency_key_reused')], 'marked deleted, its row there');
    const steps: string[] = [];
    for (let step = await purgeDeletedProject(h.scratch.db, due(), INGEST_QUEUE_BATCH); step !== null; step = await purgeDeletedProject(h.scratch.db, due(), INGEST_QUEUE_BATCH)) {
        if (step.projectId === project) steps.push(step.spaceId === null ? 'its row' : 'a Space');
    }
    assert.deepEqual(steps, ['a Space', 'its row'], 'the control: the worker deleted its Space, then its row');
    const counted = async () => (await h.scratch.sql<Array<{ projects: number; spaces: number }>>`SELECT
        (SELECT count(*)::int FROM core.projects WHERE owner_id = ${OWNER}) AS projects, (SELECT count(*)::int FROM core.clusters WHERE project_id = ${PRJ}) AS spaces`)[0]!;
    const before = await counted();
    const again = await createProject();
    assert.deepEqual([again.status, again.body], [422, refusal('idempotency_key_reused')], 'its row deleted, the receipt kept');
    const elsewhere = await createSpace(PRJ);
    assert.deepEqual([elsewhere.status, elsewhere.body], [422, refusal('idempotency_key_reused')], 'the Space\'s key, asked of another project');
    assert.deepEqual(await counted(), before, 'no project and no Space made');
});

/** A runner of the deletions listening on the harness's client, its clock past every mark's due; its pass at its listening ended. */
async function listening(t: TestContext) {
    const runner = createDeletionRunner({ masker: UNTOLD, database: h.database, now: due });
    t.after(() => runner.close());
    await runner.start();
    await runner.pass();
    return runner;
}

/** Waits for `gone` to hold, ten seconds at most: what a pass the runner was woken for did. */
async function untilGone(gone: () => Promise<boolean>): Promise<boolean> {
    for (const end = Date.now() + 10_000; Date.now() < end;) {
        if (await gone()) return true;
        await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return gone();
}

// @lesson -- red with a Space's mark telling the worker nothing (deletions.ts, deleteSpace, pg_notify): the runner, listening, was not woken,
// and the Space's rows stayed past their due until another deletion or the worker's start woke it.
test('a Space\'s deletion wakes the listening worker, which deletes the Space once due, woken by nothing else', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const space = await newSpace();
    await listening(t);
    assert.equal((await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${space}`, { headers: auth(admin.bearer) })).status, 204);
    assert.ok(await untilGone(async () => (await h.scratch.sql`SELECT 1 FROM core.clusters WHERE project_id = ${PRJ} AND cluster_id = ${space}`).length === 0),
        'deleted by the pass its mark woke');
});

// @lesson -- red with a project's mark telling the worker nothing (deletions.ts, deleteProject, pg_notify): the runner, listening, was not
// woken, and the project's rows stayed past their due until another deletion or the worker's start woke it.
test('a project\'s deletion wakes the listening worker, which deletes the project once due, woken by nothing else', WAITS, async (t) => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const project = projectIdOf('del-woken');
    await rows(h).project(project, OWNER);
    await listening(t);
    assert.equal((await h.request('DELETE', `/v1/projects/${project}`, { headers: auth(owner.bearer) })).status, 204);
    assert.ok(await untilGone(async () => (await h.scratch.sql`SELECT 1 FROM core.projects WHERE project_id = ${project}`).length === 0),
        'deleted by the pass its mark woke');
});

/** Every mark the suite left due deleted by the worker's steps: none marked, so that the runner's read of the next due reads none. */
async function noneMarked(): Promise<void> {
    while (await purgeDeletedSpace(h.scratch.db, due(), INGEST_QUEUE_BATCH, KEEPS) !== null);
    while (await purgeDeletedProject(h.scratch.db, due(), INGEST_QUEUE_BATCH) !== null);
}

// @lesson -- red with the runner arming its timer after its loop (worker/deletionRunner.ts, pass): a deletion told while the runner read the
// next mark due, on a snapshot before the mark, was lost -- no pass ran for it, no timer was armed --, the Space kept past its due.
test('a Space\'s deletion told while the runner reads its next mark due is not lost: the Space deleted once due, woken by nothing else', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const space = await newSpace();
    await noneMarked();
    let gate: Promise<void> | null = null;
    let reached!: () => void;
    const reading = new Promise<void>((resolve) => { reached = resolve; });
    const db = answersHeld(h.database.db, 'AS "endUsers"', async () => {
        if (gate === null) return;
        reached();
        await gate;
    });
    const runner = createDeletionRunner({ masker: UNTOLD, database: { ...h.database, db }, now: due });
    t.after(() => runner.close());
    await runner.start();
    await runner.pass();
    let open!: () => void;
    gate = new Promise<void>((resolve) => { open = resolve; });
    t.after(() => open());
    // A pass woken by a notification of the lesson's own, held once its read of the next mark due -- none -- has its answer.
    await h.scratch.sql`SELECT pg_catalog.pg_notify(${DELETIONS_CHANNEL}, '')`;
    await reading;
    assert.equal((await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${space}`, { headers: auth(admin.bearer) })).status, 204);
    await new Promise((resolve) => setTimeout(resolve, 300));
    gate = null;
    open();
    assert.ok(await untilGone(async () => (await h.scratch.sql`SELECT 1 FROM core.clusters WHERE project_id = ${PRJ} AND cluster_id = ${space}`).length === 0),
        'deleted by the pass its notification asked');
});

// @lesson -- red with the runner arming no timer after a pass that failed (worker/deletionRunner.ts, wake): its client failed, and the Space
// marked waited for another deletion's notification or the worker's start, past its due.
test('a pass of the runner that fails is taken again after its pause: the Space deleted, woken by nothing else', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const space = await newSpace();
    await noneMarked();
    const next = { fail: false };
    const runner = createDeletionRunner({ masker: UNTOLD, database: { ...h.database, db: failingOnce(h.database.db, 'transaction', next) }, now: due });
    t.after(() => runner.close());
    await runner.start();
    await runner.pass();
    next.fail = true;
    assert.equal((await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${space}`, { headers: auth(admin.bearer) })).status, 204);
    const there = async () => (await h.scratch.sql`SELECT 1 FROM core.clusters WHERE project_id = ${PRJ} AND cluster_id = ${space}`).length > 0;
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    assert.deepEqual([next.fail, await there()], [false, true], 'the control: the pass its mark woke failed, the Space kept');
    assert.ok(await untilGone(async () => !(await there())), 'deleted by the pass taken again after its pause');
});

// @lesson -- red with a Space's creation keeping its key only once the worker deletes its row (repositories/creations.ts, writeSpace, keptAt):
// a creation asked again while that deletion committed read no receipt on its snapshot, waited for the row the deletion took, and made the
// Space anew, 201.
test('a Space\'s creation asked again while the worker\'s deletion of the Space commits answers 422 at once and makes nothing', WAITS, async (t) => {
    const admin = await h.signIn(ADMIN, { use: 'admin' });
    const key = randomUUID();
    const create = () => h.request('POST', `/v1/projects/${PRJ}/spaces`, { headers: { ...auth(admin.bearer), 'idempotency-key': key }, body: { name: 'A Space made once' } });
    const made = await create();
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const spaceId = (made.body as { spaceId: string }).spaceId;
    while (await purgeDeletedSpace(h.scratch.db, due(), INGEST_QUEUE_BATCH, KEEPS) !== null);
    assert.equal((await h.request('DELETE', `/v1/projects/${PRJ}/spaces/${spaceId}`, { headers: auth(admin.bearer) })).status, 204);
    // The worker's last step held at the delete of the Space's row, before its commit, by a trigger of the lesson's own.
    const letGo = await heldAt(t, h.scratch.sql, 'clusters', 'DELETE');
    const purging = purgeDeletedSpace(h.scratch.db, due(), INGEST_QUEUE_BATCH, KEEPS);
    await lockWaits(t, h.scratch, 1, 'the worker\'s deletion of the Space\'s row, before its commit', purging);
    const again = await soon(create());
    await letGo();
    assert.deepEqual(again === 'waiting' ? again : [again.status, again.body], [422, refusal('idempotency_key_reused')], 'asked again while the deletion commits');
    assert.deepEqual(await purging, { projectId: PRJ, spaceId }, 'the control: the worker deleted it');
    const named = await h.scratch.sql`SELECT 1 FROM core.clusters WHERE project_id = ${PRJ} AND cluster_name = 'A Space made once'`;
    assert.equal(named.length, 0, 'no Space made');
});

// @lesson -- red with a project's creation keeping its key only once the worker deletes its row (repositories/creations.ts, writeProject,
// keptAt): a creation asked again while that deletion committed read no receipt on its snapshot, waited for the row the deletion took, and
// made the project anew, 201.
test('a project\'s creation asked again while the worker\'s deletion of the project commits answers 422 at once and makes nothing', WAITS, async (t) => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const key = randomUUID();
    const create = () => h.request('POST', '/v1/projects', { headers: { ...auth(owner.bearer), 'idempotency-key': key }, body: { name: 'A project made once' } });
    const made = await create();
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const project = (made.body as { projectId: string }).projectId;
    while (await purgeDeletedProject(h.scratch.db, due(), INGEST_QUEUE_BATCH) !== null);
    assert.equal((await h.request('DELETE', `/v1/projects/${project}`, { headers: auth(owner.bearer) })).status, 204);
    // The worker's last step held at the delete of the project's row, before its commit, by a trigger of the lesson's own.
    const letGo = await heldAt(t, h.scratch.sql, 'projects', 'DELETE');
    const purging = purgeDeletedProject(h.scratch.db, due(), INGEST_QUEUE_BATCH);
    await lockWaits(t, h.scratch, 1, 'the worker\'s deletion of the project\'s row, before its commit', purging);
    const again = await soon(create());
    await letGo();
    assert.deepEqual(again === 'waiting' ? again : [again.status, again.body], [422, refusal('idempotency_key_reused')], 'asked again while the deletion commits');
    assert.deepEqual(await purging, { projectId: project, spaceId: null }, 'the control: the worker deleted its row');
    const named = await h.scratch.sql`SELECT 1 FROM core.projects WHERE owner_id = ${OWNER} AND project_name = 'A project made once'`;
    assert.equal(named.length, 0, 'no project made');
});

/** A rotation of `replaces` through its route, by its holder `bearer`. */
function rotate(bearer: string, app: string, spaces: readonly string[], replaces: string): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys`;
    const key = newTestKey();
    const body = {
        appId: app, spaces, operations: ['ingest', 'search'], replaces, overlapSeconds: 10, clientKey: key.jwk,
        clientKeyProof: keyProofOf(key, { method: 'POST', htu: `${ORIGIN}${target}`, iat: Math.floor(h.clock.now() / 1000), bearer }),
    };
    return h.request('POST', target, { headers: { ...auth(bearer), 'idempotency-key': randomUUID() }, body });
}

/** An adoption of `keyId` through its route, by the administrator `bearer`. */
function adopt(bearer: string, keyId: string): Promise<Reply> {
    const target = `/v1/projects/${PRJ}/keys/${keyId}/adoptions`;
    const key = newTestKey();
    return h.request('POST', target, {
        headers: { ...auth(bearer), 'idempotency-key': randomUUID() },
        body: { clientKey: key.jwk, clientKeyProof: keyProofOf(key, { method: 'POST', htu: `${ORIGIN}${target}`, iat: Math.floor(h.clock.now() / 1000), bearer }) },
    });
}

/** A key held by the suite's administrator whose write cone is `space`, made a minute ago. */
async function keyIn(space: string): Promise<{ readonly app: string; readonly keyId: string }> {
    const keys = apiKeyWorld(h.scratch);
    const app = await keys.app(PRJ);
    const { keyId } = await keys.key({ projectId: PRJ, appId: app, heldBy: ADMIN, spaceIds: [space], createdAt: new Date(h.clock.now() - 60_000) });
    return { app, keyId };
}

/** The keys that replaced `keyId`, and whether each is revoked. */
const heirsOf = async (keyId: string) => (await h.scratch.sql<Array<{ revoked: boolean }>>`SELECT revoked_at IS NOT NULL AS revoked FROM core.api_keys
    WHERE replaces = ${keyId}`).map((r) => r.revoked);

for (const kind of ['rotation', 'adoption'] as const) {
    const ask = (admin: string, owner: string, space: string, key: { readonly app: string; readonly keyId: string }) =>
        kind === 'rotation' ? rotate(admin, key.app, [space], key.keyId) : adopt(owner, key.keyId);

    // @lesson -- red with a rotation that locks its key before the Spaces it inherits (repositories/delegation.ts, lockReplacedStatement):
    // meeting a deletion that held the Space and asked for the key, the two deadlocked, and Postgres broke it -- the delegation answered 503,
    // or the deletion tried again once the delegation had written an heir naming the Space.
    test(`a${kind === 'adoption' ? 'n' : ''} ${kind} asked while a Space's deletion holds the Space waits for the deletion, and is refused, its key revoked and no heir written`, WAITS, async (t) => {
        const [admin, owner] = [await h.signIn(ADMIN, { use: 'admin' }), await h.signIn(OWNER, { use: 'admin' })];
        const space = await newSpace();
        const key = await keyIn(space);
        const letGo = await heldAt(t, h.scratch.sql, 'clusters', 'UPDATE OF deleted_at');
        const deleting = h.request('DELETE', `/v1/projects/${PRJ}/spaces/${space}`, { headers: auth(admin.bearer) });
        await lockWaits(t, h.scratch, 1, 'the deletion, held after its mark', deleting);
        const asked = ask(admin.bearer, owner.bearer, space, key);
        await lockWaits(t, h.scratch, 2, `the ${kind}, on the Space the deletion holds`, asked);
        await letGo();
        const [deleted, answered] = [await deleting, await asked];
        assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
        assert.deepEqual([answered.status, answered.body], [404, refusal('key_not_found')], 'refused, its key revoked: never written, never 503');
        assert.deepEqual([await revokedOf([key.keyId]), await heirsOf(key.keyId)], [[true], []], 'its key revoked by the deletion, no heir');
    });

    test(`a${kind === 'adoption' ? 'n' : ''} ${kind} that holds the Space when its deletion comes commits first, the deletion waiting for it, and its heir is revoked with the key it replaced`, WAITS, async (t) => {
        const [admin, owner] = [await h.signIn(ADMIN, { use: 'admin' }), await h.signIn(OWNER, { use: 'admin' })];
        const space = await newSpace();
        const key = await keyIn(space);
        const letGo = await heldAt(t, h.scratch.sql, 'api_keys', 'INSERT');
        const asked = ask(admin.bearer, owner.bearer, space, key);
        await lockWaits(t, h.scratch, 1, `the ${kind}, held at its heir's insert`, asked);
        const deleting = h.request('DELETE', `/v1/projects/${PRJ}/spaces/${space}`, { headers: auth(admin.bearer) });
        await lockWaits(t, h.scratch, 2, `the deletion's mark, on the ${kind}'s hold of the Space`, deleting);
        await letGo();
        const [answered, deleted] = [await asked, await deleting];
        assert.equal(answered.status, 201, JSON.stringify(answered.body));
        assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
        assert.deepEqual([await revokedOf([key.keyId]), await heirsOf(key.keyId)], [[true], [true]], 'the key and its heir revoked');
    });
}

/** A project the owner makes through its route, with a Space of it: their ids. */
async function made(owner: { readonly bearer: string }, name: string): Promise<{ readonly project: string; readonly space: string }> {
    const project = await h.request('POST', '/v1/projects', { headers: { ...auth(owner.bearer), 'idempotency-key': randomUUID() }, body: { name } });
    assert.equal(project.status, 201, JSON.stringify(project.body));
    const projectId = (project.body as { projectId: string }).projectId;
    const space = await h.request('POST', `/v1/projects/${projectId}/spaces`, { headers: { ...auth(owner.bearer), 'idempotency-key': randomUUID() }, body: { name: `${name}, its Space` } });
    assert.equal(space.status, 201, JSON.stringify(space.body));
    return { project: projectId, space: (space.body as { spaceId: string }).spaceId };
}

/** The audit lines of the deletions of `project`, in their order, each as its row holds it but its key, its incarnation and its instants. */
const deletionLines = async (project: string) => (await h.scratch.sql<Array<{ line: Record<string, string> }>>`SELECT to_jsonb(d) - 'id'
    - 'project_incarnation_id' - 'occurred_at' - 'expires_at' AS line FROM core.deletion_audits d WHERE d.project_ref = ${project}
    ORDER BY d.occurred_at, d.kind`).map((r) => r.line);

// @lesson -- red with a deletion's audit line left out (storeErasure.ts, askedDocument; deletions.ts, deleteSpace, deleteProject; each
// `audited`): a document's, a Space's and a project's deletion left no line of who deleted what kind when; red with a line its project's
// key cascades (core.deletion_audits, project_ref): the project's purge took the line of its own deletion.
test('each deletion an administrator asks writes one audit line, who, the kind and when, nothing of what it took; none where it deletes nothing; a project\'s outlives its purge', WAITS, async () => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const { project, space } = await made(owner, 'A project audited');
    const [{ incarnation_id: incarnation }] = await h.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${project}`;
    const received = await receive(h.scratch, { ...world, projectId: project, clusterId: space, incarnation, project: { id: project, incarnation } }, { content: 'TEST The lease of the quay.' });
    const line = (kind: string) => ({ project_ref: project, actor_kind: 'subject', actor_id: OWNER, kind });
    const document = `/v1/projects/${project}/spaces/${space}/documents/${received.documentId}`;
    assert.equal((await h.request('DELETE', document, { headers: auth(owner.bearer) })).status, 204);
    assert.equal((await h.request('DELETE', document, { headers: auth(owner.bearer) })).status, 404, 'the control: asked again, nothing deleted');
    assert.equal((await h.request('DELETE', `/v1/projects/${project}/spaces/${space}`, { headers: auth(owner.bearer) })).status, 204);
    assert.equal((await h.request('DELETE', `/v1/projects/${project}/spaces/${space}`, { headers: auth(owner.bearer) })).status, 404, 'the control: asked again');
    assert.deepEqual(await deletionLines(project), [line('document'), line('space')], 'one line each, none for what deleted nothing');
    assert.equal((await h.request('DELETE', `/v1/projects/${project}`, { headers: auth(owner.bearer) })).status, 204);
    while (await purgeDeletedProject(h.scratch.db, due(), INGEST_QUEUE_BATCH) !== null);
    const [{ left }] = await h.scratch.sql<{ left: number }[]>`SELECT count(*)::int AS left FROM core.projects WHERE project_id = ${project}`;
    assert.deepEqual([left, await deletionLines(project)], [0, [line('document'), line('space'), line('project')]], 'the project purged, its lines kept to their term');
    const [{ year }] = await h.scratch.sql<{ year: boolean }[]>`SELECT bool_and(expires_at - occurred_at = interval '365 days') AS year FROM core.deletion_audits WHERE project_ref = ${project}`;
    assert.equal(year, true, 'each kept the audit\'s year');
});

// @lesson -- red with the masker left untold (deletionRoutes.ts, tell): a deletion committed, and the masker's sessions of its workspace
// kept whatever they held of what it took until their idle end.
test('each deletion that committed tells the masker of its workspace once, after its commit; one that deleted nothing tells it nothing', WAITS, async () => {
    const owner = await h.signIn(OWNER, { use: 'admin' });
    const { project, space } = await made(owner, 'A project told');
    const [{ incarnation_id: incarnation }] = await h.scratch.sql<{ incarnation_id: string }[]>`SELECT incarnation_id FROM core.projects WHERE project_id = ${project}`;
    const received = await receive(h.scratch, { ...world, projectId: project, clusterId: space, incarnation, project: { id: project, incarnation } }, { content: 'TEST The lease of the pier.' });
    const since = told.length;
    const document = `/v1/projects/${project}/spaces/${space}/documents/${received.documentId}`;
    for (const path of [document, document, `/v1/projects/${project}/spaces/${space}`, `/v1/projects/${project}/spaces/${space}`, `/v1/projects/${project}`, `/v1/projects/${project}`]) {
        await h.request('DELETE', path, { headers: auth(owner.bearer) });
    }
    assert.deepEqual(told.slice(since), [project, project, project], 'the document, the Space and the project, each once; asked again, none');
});
