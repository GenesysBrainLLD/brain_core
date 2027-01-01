// The claim and the registry on the real schema, at Read Committed: the ingest's second statement (maskedIngest.ts) and the registry a
// stage saves with its rows (registryWrite.ts, through documentStages.ts, StageTransaction.saveRegistry), each through the product's
// code, the waits read in pg_stat_activity: the race with one commitment and its collisions, the registry saved under the type the map
// holds and after a correction, the registry's FOR SHARE in the order of the ids, a correction among overlapping stages, the rotation
// against the route's statement, the namespaces' unique, the dictionary once a write, the erasure of the four tables, and the
// credential first whatever the plan. A stage's commit and its reseal are services/core/src/worker/sealedJob.test.ts's, and a namespace
// a row names, kept from under it, documentStores.test.ts's. A wait is provoked -- a row this suite holds, a transaction it keeps
// open -- and never a sleep's; each is bounded by its test. Needs a server, as the other suites here.

import { after, before, test, type TestContext } from 'node:test';
import { heldWaiters } from './testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type postgres from 'postgres';
import type { Database, Executor } from '../../../../packages/db/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { sealedFamilyOf, type SealedColumn, type SealedFamily, type SealedMaterial } from '../ingest/contract.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { DICTIONARY_BLOB_MAX_BYTES, DICTIONARY_PIECES_MAX, GBC_FIXED_BYTES, GBC_VALUE_BYTES } from '../schema/masking-registry.ts';
import { StageTransaction, type StageJob } from './documentStages.ts';
import { enqueueMaskedIngest, type MaskedEnqueue, type MaskedEnqueued } from './maskedIngest.ts';
import { eraseDocument, erasePerson, type ClearFormsRewrite } from './storeErasure.ts';
import { blobUnder, commitmentOf, namespaceOf, receiptTicketOf, sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { delegatedNamespace } from '../../../../packages/kernel-authorization/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { searchWorld } from './testing/searchWorld.ts';
import {
    AT as STAGE_AT, admitted, claimed, embedder, firstPorts, laterDoubles, laterPorts, lockWaits, reachedBy, receive, relayed, stageJob, stageKey, stageWorld, throughStages, watched,
    type Received, type StageWorld, type StageWrite,
} from './testing/stageWorld.ts';
import { heldAt } from './testing/held.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

/** A test that waits on the server fails, rather than hangs, when the wait never ends. */
const WAITS = { timeout: 30_000 };
const AT = new Date(Date.UTC(2026, 9, 31, 12, 0, 0));

let worlds = 0;
const hex = (bytes: number) => randomBytes(bytes).toString('hex');
const idOf = (n: number) => n.toString(16).padStart(16, '0');
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64url');

type World = { readonly projectId: string; readonly clusterId: string; readonly other: string; readonly owner: string; readonly incarnation: string };

/** A project of its own: its owner and two Spaces, so that a suite's tests do not meet. */
async function world(): Promise<World> {
    const n = ++worlds;
    const projectId = `prj_reg${n}`;
    const owner = `owner-reg${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnation }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`Registry ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'Default Space'), (${projectId}, 'other', 'Other Space')`;
    return { projectId, clusterId: 'default', other: 'other', owner, incarnation };
}

const person = (id: string) => `[PERSON_${id}]`;
const firm = (id: string) => `[ORGANIZATION_${id}]`;

/** The receipt's tickets of this suite's writes, in the order they are built: each write received after the one built before it. */
let tickets = 0;

/** The route's second statement for `sealed`, in a Space of the world's: under a key of its own unless given. */
function enqueued(w: World, sealed: SealedMaterial, patch: Partial<MaskedEnqueue> = {}): MaskedEnqueue {
    const memoryId = patch.memoryId ?? hex(16);
    return {
        jobId: `job_${hex(16)}`, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor: { kind: 'subject', subject: w.owner },
        idempotencyKeyDigest: hex(32), projectIncarnationId: w.incarnation, request: { source: { type: 'text', content: 'x', memoryId } }, sealed, at: AT, ...patch,
        erasureMark: patch.erasureMark ?? 0, registryGeneration: 0, receiptTicket: patch.receiptTicket ?? ++tickets,
        writing: patch.writing ?? { speaker: 'person', source: 'document', host: null },
    };
}

/** The backends of this suite's database waiting on a lock, read when `n` wait: each wait's type and event. */
async function waiting(t: TestContext, n: number, what: string): Promise<string[]> {
    for (;;) {
        const rows = (await heldWaiters(s.sql, s.name)).map((w) => `Lock|${w.event}`).sort();
        if (rows.length >= n) return rows;
        if (t.signal.aborted) throw new Error(`${rows.length} backends waited on a lock the lesson holds, not ${n}: ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** A barrier a held transaction waits on, let go by the suite or by the test's end. */
function barrier(t: TestContext): { readonly opened: Promise<void>; open(): void } {
    let open!: () => void;
    const opened = new Promise<void>((resolve) => { open = resolve; });
    t.signal.addEventListener('abort', () => open(), { once: true });
    return { opened, open };
}

class RolledBack extends Error {}

/** The statement in a transaction of the suite's, held open until `gate` opens; rolled back if `rollback`. */
function heldStatement(t: TestContext, input: MaskedEnqueue, rollback = false) {
    const gate = barrier(t);
    let ran!: (answer: MaskedEnqueued) => void;
    const answered = new Promise<MaskedEnqueued>((resolve) => { ran = resolve; });
    const done = s.db.transaction(async (tx) => {
        ran(await enqueueMaskedIngest(tx, input));
        await gate.opened;
        if (rollback) throw new RolledBack();
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    return { answered, finish: async () => { gate.open(); await done; } };
}

const identitiesOf = async (w: World) => [...await s.sql<Array<{ entity_id: string; entity_type: string; commitment: string }>>`
    SELECT entity_id, entity_type, commitment FROM core.entity_identity WHERE project_id = ${w.projectId} ORDER BY entity_id`];
const jobOf = async (jobId: string) => (await s.sql<Array<{ type_map: Record<string, string>; tier3_ns: string; sealed: SealedColumn; state: string }>>`
    SELECT type_map, tier3_ns, sealed, state FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0];
/**
 * A project's jobs, by kind: each write's page, held for its version's stages, and the first stages of the versions those writes completed
 * -- a write of no source, a version of its document of one page, completes its own at once (maskedIngest.ts, the ingest by document).
 */
const jobsOf = async (w: World) => (await s.sql<Array<{ pages: number; stages: number }>>`SELECT count(*) FILTER (WHERE kind = 'page')::int AS pages,
    count(*) FILTER (WHERE kind = 'stage')::int AS stages FROM core.ingest_jobs WHERE project_id = ${w.projectId}`).map((r) => [r.pages, r.stages])[0];
const namespacesOf = async (w: World) => [...await s.sql<Array<{ ns: string; memory_id: string }>>`SELECT ns, memory_id FROM core.tier3_namespaces WHERE project_id = ${w.projectId} ORDER BY created_at, ns`];
const boundOf = async (w: World) => (await s.sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memory_ids WHERE project_id = ${w.projectId} ORDER BY memory_id`).map((r) => r.memory_id);
const piecesOf = async (w: World, ns: string) => (await s.sql<Array<{ piece: number; piece_count: number }>>`
    SELECT piece, piece_count FROM core.family_tier3_dictionaries WHERE project_id = ${w.projectId} AND ns = ${ns} ORDER BY piece`).map((row) => [row.piece, row.piece_count]);
const valuesOf = async (w: World, clusterId = w.clusterId) => (await s.sql<Array<{ entity_id: string }>>`
    SELECT entity_id FROM core.entity_values WHERE project_id = ${w.projectId} AND cluster_id = ${clusterId} ORDER BY entity_id`).map((row) => row.entity_id);
/** A write's family as its stage saves its registry: its memory id, its sealed material under its namespace and its map, its Space. */
type Family = { readonly memoryId: string; readonly sealed: SealedFamily; readonly clusterId: string };

/** A job's family as its stage reads it, off the job's row. */
async function familyOfJob(input: MaskedEnqueue): Promise<Family> {
    const row = await jobOf(input.jobId);
    assert.ok(row !== undefined, 'the job the statement wrote');
    return { memoryId: input.memoryId, sealed: sealedFamilyOf(row.sealed, row.tier3_ns, row.type_map), clusterId: input.clusterId };
}

/** A family under the map given, as a stage that read the map again hands it. */
const familyOf = (memoryId: string, map: Readonly<Record<string, string>>, ns: string, column: SealedColumn, clusterId: string): Family =>
    ({ memoryId, sealed: sealedFamilyOf(column, ns, map), clusterId });

/** The SQLSTATE of a statement's failure, as the driver throws it or as the ORM wraps it. */
const codeOf = (error: unknown): unknown => (error as { code?: unknown }).code ?? (error as { cause?: { code?: unknown } }).cause?.code;

/**
 * A family's registry saved as a stage saves it beside its rows (documentStages.ts, StageTransaction.saveRegistry), in a transaction of the
 * product's, `fence` run after it and before the commit: saved, or retyped -- GB002, which the stage answers by reading the map again --;
 * any other failure thrown.
 */
async function save(w: World, family: Family, fence?: () => Promise<void>): Promise<'saved' | 'retyped'> {
    const job = { projectId: w.projectId, clusterId: family.clusterId } as StageJob;
    try {
        await s.db.transaction(async (tx) => {
            await new StageTransaction(tx, job, () => AT).saveRegistry(family.memoryId, family.sealed);
            if (fence !== undefined) await fence();
        });
        return 'saved';
    } catch (error) {
        if (codeOf(error) === 'GB002') return 'retyped';
        throw error;
    }
}

/** A family enqueued and its registry saved, as its stage saves it: its memory id and its namespace. */
async function written(w: World, anchors: readonly string[], patch: Partial<SealedMaterial> = {}, input: Partial<MaskedEnqueue> = {}): Promise<{ readonly memoryId: string; readonly ns: string }> {
    const job = enqueued(w, sealedFor(anchors, patch), input);
    const answer = await enqueueMaskedIngest(s.db, job);
    assert.ok(answer.ok, JSON.stringify(answer));
    assert.equal(await save(w, await familyOfJob(job)), 'saved');
    return { memoryId: job.memoryId, ns: job.sealed.namespace };
}

/** A correction of an identity's type: nothing of the product writes one yet. */
const corrected = (w: World, id: string, type: string) => s.sql`UPDATE core.entity_identity SET entity_type = ${type}, type_version = type_version + 1 WHERE project_id = ${w.projectId} AND entity_id = ${id}`;

// ------------------------------------------------------------------------------------------------ the claim

test('the race with one commitment: the second waits on the lock, then reads the first\'s type for the shared id and its own for the other', WAITS, async (t) => {
    const w = await world();
    const [x, y] = [hex(8), hex(8)];
    const first = heldStatement(t, enqueued(w, sealedFor([person(x)])));
    assert.equal((await first.answered).ok, true);
    const second = enqueued(w, sealedFor([firm(x), firm(y)]));
    const running = enqueueMaskedIngest(s.db, second);
    assert.deepEqual(await waiting(t, 1, 'the second on the first\'s identity'), ['Lock|transactionid']);
    await first.finish();
    const answer = await running;
    assert.ok(answer.ok, JSON.stringify(answer));
    assert.deepEqual((await jobOf(second.jobId))!.type_map, { [x]: 'PERSON', [y]: 'ORGANIZATION' }, 'the winners, the first\'s for x');
    assert.deepEqual((await identitiesOf(w)).map((row) => [row.entity_id, row.entity_type]).sort(), [[x, 'PERSON'], [y, 'ORGANIZATION']].sort());
});

test('the first rolled back, the second inserts its own type', WAITS, async (t) => {
    const w = await world();
    const x = hex(8);
    const first = heldStatement(t, enqueued(w, sealedFor([person(x)])), true);
    await first.answered;
    const second = enqueued(w, sealedFor([firm(x)]));
    const running = enqueueMaskedIngest(s.db, second);
    await waiting(t, 1, 'the second on the first\'s identity');
    await first.finish();
    assert.equal((await running).ok, true);
    assert.deepEqual((await jobOf(second.jobId))!.type_map, { [x]: 'ORGANIZATION' });
});

test('the collision with a row committed: GB001, 409\'s refusal, no identity and no job of the request, its other identity included', WAITS, async () => {
    const w = await world();
    const [x, y] = [hex(8), hex(8)];
    assert.equal((await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)])))).ok, true);
    const [identitiesBefore, jobsBefore, namespacesBefore] = [await identitiesOf(w), await jobsOf(w), await namespacesOf(w)];
    const other = `${x}${createHash('sha256').update('another canonical').digest('hex').slice(16)}`;
    const sealed = sealedFor([person(x), person(y)]);
    const answer = await enqueueMaskedIngest(s.db, enqueued(w, { ...sealed, identities: sealed.identities.map((one) => (one.id === x ? { ...one, commitment: other } : one)) }));
    assert.deepEqual(answer, { ok: false, refusal: 'entity_collision' }, 'and no id in the answer');
    assert.deepEqual([await identitiesOf(w), await jobsOf(w), await namespacesOf(w)], [identitiesBefore, jobsBefore, namespacesBefore]);
});

test('the collision in the race: the second waits, then GB001, and nothing of it stays', WAITS, async (t) => {
    const w = await world();
    const [x, y] = [hex(8), hex(8)];
    const first = heldStatement(t, enqueued(w, sealedFor([person(x)])));
    await first.answered;
    const other = `${x}${createHash('sha256').update('another canonical').digest('hex').slice(16)}`;
    const sealed = sealedFor([person(x), person(y)]);
    const running = enqueueMaskedIngest(s.db, enqueued(w, { ...sealed, identities: sealed.identities.map((one) => (one.id === x ? { ...one, commitment: other } : one)) }));
    await waiting(t, 1, 'the second on the first\'s identity');
    await first.finish();
    assert.deepEqual(await running, { ok: false, refusal: 'entity_collision' });
    assert.deepEqual((await identitiesOf(w)).map((row) => row.entity_id), [x]);
    assert.deepEqual(await jobsOf(w), [1, 1], 'the first write\'s page and its version\'s first stage, and nothing of the second');
});

test('an identity known: the same tuple, its xmin and its ctid, and the type saved whatever the proposal', WAITS, async () => {
    const w = await world();
    const x = hex(8);
    assert.equal((await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)])))).ok, true);
    const tuple = () => s.sql<Array<{ xmin: string; ctid: string }>>`SELECT xmin::text, ctid::text FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${x}`;
    const before = await tuple();
    const again = enqueued(w, sealedFor([firm(x)]));
    assert.equal((await enqueueMaskedIngest(s.db, again)).ok, true);
    assert.deepEqual(await tuple(), before, 'no write on the honest path');
    assert.deepEqual((await jobOf(again.jobId))!.type_map, { [x]: 'PERSON' });
});

test('an operation asked again reserves nothing and claims nothing new: its first job named, its namespace the first time\'s', WAITS, async () => {
    const w = await world();
    const x = hex(8);
    const y = hex(8);
    const first = enqueued(w, sealedFor([person(x)]));
    assert.equal((await enqueueMaskedIngest(s.db, first)).ok, true);
    const again = await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)]), { idempotencyKeyDigest: first.idempotencyKeyDigest, memoryId: first.memoryId }));
    assert.ok(again.ok);
    assert.deepEqual([again.named.jobId, again.named.enqueued], [first.jobId, false]);
    assert.deepEqual((await namespacesOf(w)).map((row) => row.ns), [first.sealed.namespace], 'no second namespace');
    // The operation asked again with an identity the first did not name: it claims under the DO UPDATE of the job's key, as a request
    // that lost the race does; the job is the first's, and the identity is a reservation like any a failed job leaves.
    await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(y)]), { idempotencyKeyDigest: first.idempotencyKeyDigest, memoryId: first.memoryId }));
    assert.deepEqual(await jobsOf(w), [1, 1], 'the first write\'s page and its version\'s first stage, none of the asking again');
});

/** An erasure by her tag alone asks the masker nothing. */
const askedNothing: ClearFormsRewrite = async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); };

// A page masked before an erasure and received after it -- the mark the route read before the masking older than the project's -- claims
// none of its identities the registry does not hold, so that it gives the registry back no identity an erasure took and teaches it none,
// and keeps nothing it carried: its job refused at once, masked_before_an_erasure, its receipt's columns alone. The control: masked under
// the project's mark, it claims what it proposes. @lesson -- red when the statement does not compare the page's mark with the project's:
// her registry's row comes back with the page; and red when it holds such a page for its first stage, her tag in its request.
test('a page masked before an erasure and received after it claims no identity the registry does not hold and keeps nothing it carried: hers stays gone; its job refused at once; masked under the mark, it claims', WAITS, async () => {
    const w = await world();
    const [she, he, known] = [hex(8), hex(8), hex(8)];
    // She and another are claimed by a page; she is erased, the project's mark moved; the erasure's step of her identities erases her entries.
    assert.equal((await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(she), person(known)])))).ok, true);
    assert.equal((await erasePerson(s.db, { projectId: w.projectId, tags: [person(she)], erasureKeys: [], pieceKeys: [] }, askedNothing)).mark, 1, 'the control: her erasure moved the mark');
    await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${she}`;
    // A page naming her, him -- whom the registry does not hold -- and the known one, masked before the erasure, received after it.
    const late = enqueued(w, sealedFor([person(she), person(he), person(known)]), { erasureMark: 0 });
    const answer = await enqueueMaskedIngest(s.db, late);
    assert.ok(answer.ok && answer.named.enqueued && answer.named.state === 'refused', JSON.stringify(answer));
    assert.deepEqual((await identitiesOf(w)).map((row) => row.entity_id), [known], 'the registry holds the known one alone: neither hers back nor his');
    const [row] = await s.sql<Array<{ state: string; outcome: unknown; finished: boolean; kept: boolean; page: number | null; version: number | null; mark: string | null }>>`
        SELECT state, outcome, finished_at IS NOT NULL AS finished, (request IS NOT NULL OR type_map IS NOT NULL OR tier3_ns IS NOT NULL OR sealed IS NOT NULL) AS kept,
            page_number AS page, document_version AS version, erasure_mark AS mark FROM core.ingest_jobs WHERE job_id = ${late.jobId}`;
    assert.deepEqual({ ...row }, { state: 'refused', outcome: { reason: 'masked_before_an_erasure' }, finished: true, kept: false, page: 1, version: 1, mark: '0' },
        'refused at once with nothing it carried: its page, its version and the mark it was masked under, what its version\'s first stage reads');
    assert.equal((await namespacesOf(w)).some((ns) => ns.ns === late.sealed.namespace), false, 'no namespace reserved for its values');
    assert.deepEqual(await jobsOf(w), [2, 2], 'each page, and its version\'s first stage');
    // The control: the same page masked after the erasure, under the project's mark, claims what it proposes.
    const masked = enqueued(w, sealedFor([person(she), person(he), person(known)]), { erasureMark: 1 });
    assert.equal((await enqueueMaskedIngest(s.db, masked)).ok, true);
    assert.deepEqual((await identitiesOf(w)).map((row) => row.entity_id).sort(), [she, he, known].sort(), 'masked under the mark: each identity claimed');
    assert.deepEqual((await jobOf(masked.jobId))!.type_map, { [she]: 'PERSON', [he]: 'PERSON', [known]: 'PERSON' });
});

// @lesson -- a page masked before an erasure, asked again under its operation's key: the statement places no receipt for a request asked
// again, so the row it proposes is the held page's shape and the key's conflict answers the first job, refused, nothing written twice. Red
// with a refused row proposed where no receipt was placed: no document, no attempt, refused by the jobs' CHECK, the request answered 500.
test('a page masked before an erasure asked again under its key answers its first job, refused, and writes nothing more', WAITS, async () => {
    const w = await world();
    assert.equal((await erasePerson(s.db, { projectId: w.projectId, tags: [person(hex(8))], erasureKeys: [], pieceKeys: [] }, askedNothing)).mark, 1);
    const late = enqueued(w, sealedFor([person(hex(8))]), { erasureMark: 0 });
    const first = await enqueueMaskedIngest(s.db, late);
    assert.ok(first.ok && first.named.state === 'refused', JSON.stringify(first));
    const again = await enqueueMaskedIngest(s.db, { ...late, jobId: `job_${hex(16)}` });
    assert.ok(again.ok, JSON.stringify(again));
    assert.deepEqual([again.named.jobId, again.named.enqueued, again.named.state], [late.jobId, false, 'refused'], 'the first job, refused');
    assert.deepEqual(await jobsOf(w), [1, 1], 'its page, and its version\'s first stage, once');
});

// ------------------------------------------------------------------------------------------------ the registry a stage saves

test('the registry with the type the map holds: the value and the piece, under the write\'s namespace', WAITS, async () => {
    const w = await world();
    const x = hex(8);
    const { ns } = await written(w, [person(x)]);
    assert.deepEqual(await valuesOf(w), [x]);
    assert.deepEqual(await piecesOf(w, ns), [[1, 1]]);
});

test('a correction after the claim: GB002, the stage rolled back, no value, no piece; the map read again, it saves', WAITS, async () => {
    const w = await world();
    const x = hex(8);
    const job = enqueued(w, sealedFor([person(x)]));
    assert.equal((await enqueueMaskedIngest(s.db, job)).ok, true);
    const family = await familyOfJob(job);
    await corrected(w, x, 'ORGANIZATION');
    assert.equal(await save(w, family), 'retyped');
    assert.deepEqual([await valuesOf(w), await piecesOf(w, job.sealed.namespace)], [[], []]);
    // The stage's next read of the map, its texts retyped: the same write, under the winner.
    const row = await jobOf(job.jobId);
    assert.equal(await save(w, familyOf(job.memoryId, { [x]: 'ORGANIZATION' }, row!.tier3_ns, row!.sealed, w.clusterId)), 'saved');
    assert.deepEqual([await valuesOf(w), await piecesOf(w, job.sealed.namespace)], [[x], [[1, 1]]]);
});

test('an identity of the map the registry does not hold is the writer\'s error, GB004, never GB002: the stage rolled back', WAITS, async () => {
    const w = await world();
    const x = hex(8);
    const y = hex(8);
    const job = enqueued(w, sealedFor([person(x)]));
    assert.equal((await enqueueMaskedIngest(s.db, job)).ok, true);
    const row = await jobOf(job.jobId);
    await assert.rejects(save(w, familyOf(job.memoryId, { [x]: 'PERSON', [y]: 'PERSON' }, row!.tier3_ns, row!.sealed, w.clusterId)), (error: unknown) => codeOf(error) === 'GB004');
    assert.deepEqual([await valuesOf(w), await piecesOf(w, job.sealed.namespace)], [[], []]);
});

test('a correction waits for the stage\'s transaction in flight, and passes when it has committed', WAITS, async (t) => {
    const w = await world();
    const x = hex(8);
    const job = enqueued(w, sealedFor([person(x)]));
    assert.equal((await enqueueMaskedIngest(s.db, job)).ok, true);
    const gate = barrier(t);
    const fenced = barrier(t);
    const order: string[] = [];
    const saving = save(w, await familyOfJob(job), async () => { fenced.open(); await gate.opened; });
    await fenced.opened;
    const correcting = corrected(w, x, 'ORGANIZATION').then(() => { order.push('correction'); });
    assert.deepEqual(await waiting(t, 1, 'the correction on the registry\'s FOR SHARE'), ['Lock|transactionid']);
    // The correction still waits on the stage's transaction when the stage is let go, so it passes no earlier than that transaction ends.
    // Once both are past it, the stage's promise and the correction's resolve in no order the database makes: the order read is the release's
    // and the correction's.
    order.push('released');
    gate.open();
    const result = await saving;
    await correcting;
    assert.equal(result, 'saved', 'saved under the type it read');
    assert.deepEqual(order, ['released', 'correction']);
    assert.deepEqual(await valuesOf(w), [x]);
    assert.equal((await identitiesOf(w))[0]!.entity_type, 'ORGANIZATION');
});

/** Whether another transaction holds a lock on an identity's row. */
async function locked(w: World, id: string): Promise<boolean> {
    try {
        await s.sql.begin(async (q) => {
            await q`SELECT 1 FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${id} FOR UPDATE NOWAIT`;
            throw new RolledBack();
        });
    } catch (error) {
        if (error instanceof RolledBack) return false;
        if ((error as { code?: unknown }).code === '55P03') return true;
        throw error;
    }
    return false;
}

/** Holds an identity's row FOR UPDATE in a transaction of the suite's, until `release` or the test's end. */
async function holding(t: TestContext, w: World, id: string) {
    const gate = barrier(t);
    const taken = barrier(t);
    const done = s.sql.begin(async (q) => {
        await q`SELECT 1 FROM core.entity_identity WHERE project_id = ${w.projectId} AND entity_id = ${id} FOR UPDATE`;
        taken.open();
        await gate.opened;
    });
    await taken.opened;
    return { release: async () => { gate.open(); await done; } };
}

/** N identities committed in the reverse of their ids' order, so that the heap's order is not the ids', the planner reading them fresh. */
async function identitiesInReverse(w: World, count: number): Promise<string[]> {
    const ids = Array.from({ length: count }, (_, i) => idOf(i + 1));
    for (const id of [...ids].reverse()) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${commitmentOf(id)})`;
    }
    await s.sql.unsafe('ANALYZE core.entity_identity');
    return ids;
}

const COUNT_FOR_THE_PLAN = 300;

/** A family of these identities with its namespace reserved, as a job's claim left them. */
async function reservedFor(w: World, ids: readonly string[]): Promise<Family> {
    const blob = b64(blobUnder(0));
    const family = familyOf(hex(16), Object.fromEntries(ids.map((id) => [id, 'PERSON'])), namespaceOf(), { epoch: 0, dictionary: [blob], values: ids.map((id) => ({ id, blob })), redactedLarge: 0 }, w.clusterId);
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${w.projectId}, ${family.sealed.namespace}, 'family', ${w.clusterId}, ${family.memoryId}, '{}')`;
    return family;
}

test('the registry\'s FOR SHARE takes the identities in the order of their ids: stopped on one, those before it held and those after it free', WAITS, async (t) => {
    const w = await world();
    const ids = await identitiesInReverse(w, COUNT_FOR_THE_PLAN);
    const middle = ids[COUNT_FOR_THE_PLAN >> 1]!;
    const held = await holding(t, w, middle);
    const family = await reservedFor(w, ids);
    const saving = save(w, family);
    assert.deepEqual(await waiting(t, 1, 'the stage on the row the suite holds'), ['Lock|transactionid']);
    const [before, after] = [await locked(w, ids[10]!), await locked(w, ids[COUNT_FOR_THE_PLAN - 10]!)];
    assert.deepEqual({ before, after }, { before: true, after: false }, 'in the order of the ids, whatever the heap\'s');
    await held.release();
    assert.equal(await saving, 'saved');
});

test('the claim on the DO UPDATE branch under concurrency with a stage\'s registry: each waits for the other in one order, and no deadlock', WAITS, async (t) => {
    const w = await world();
    const ids = Array.from({ length: COUNT_FOR_THE_PLAN }, (_, i) => idOf(i + 1));
    // The claim's statement takes its snapshot and waits on its Space's row, which the suite holds.
    const spaceLet = barrier(t);
    const spaceHeld = barrier(t);
    const holdingSpace = s.sql.begin(async (q) => {
        await q`SELECT 1 FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.other} FOR UPDATE`;
        spaceHeld.open();
        await spaceLet.opened;
    });
    await spaceHeld.opened;
    // The proposals in the reverse of the ids' order, as a masker's may come: the order of the claim's locks is the statement's own.
    const proposals = sealedFor(ids.map(person));
    const claim = enqueued(w, { ...proposals, identities: [...proposals.identities].reverse() }, { clusterId: w.other });
    const claiming = enqueueMaskedIngest(s.db, claim);
    await waiting(t, 1, 'the claim on its Space');
    // The identities committed since its snapshot, which its `seen` does not read: the claim will be on the DO UPDATE branch.
    await identitiesInReverse(w, COUNT_FOR_THE_PLAN);
    // The stage, in the other Space, stopped by the suite in the middle of its registry's FOR SHARE.
    const middle = ids[COUNT_FOR_THE_PLAN >> 1]!;
    const held = await holding(t, w, middle);
    const family = await reservedFor(w, ids);
    const [{ deadlocks: deadlocksBefore }] = await s.sql<{ deadlocks: string }[]>`SELECT deadlocks::text FROM pg_stat_database WHERE datname = ${s.name}`;
    const saving = save(w, family);
    await waiting(t, 2, 'the claim on its Space, the stage on the row the suite holds');
    // The claim goes on, and meets the identities the commit holds.
    spaceLet.open();
    await holdingSpace;
    await waiting(t, 2, 'the claim on the registry\'s FOR SHARE, the stage on the row the suite holds');
    await held.release();
    const [claimed, result] = await Promise.all([claiming, saving]);
    assert.ok(claimed.ok, JSON.stringify(claimed));
    assert.equal(result, 'saved');
    const [{ deadlocks }] = await s.sql<{ deadlocks: string }[]>`SELECT pg_stat_force_next_flush()::text AS flushed, deadlocks::text FROM pg_stat_database WHERE datname = ${s.name}`;
    assert.equal(deadlocks, deadlocksBefore, 'no deadlock');
    assert.equal(Object.keys((await jobOf(claim.jobId))!.type_map).length, COUNT_FOR_THE_PLAN);
});

test('a correction among overlapping stages holds a lock_timeout and tries again: refused with nothing written while one holds, through once none does, and the next stage\'s registry is GB002', WAITS, async (t) => {
    const w = await world();
    const x = hex(8);
    const job = enqueued(w, sealedFor([person(x)]));
    const late = enqueued(w, sealedFor([person(x)]));
    for (const each of [job, late]) assert.equal((await enqueueMaskedIngest(s.db, each)).ok, true);
    const correctionUnderTimeout = () => s.sql.begin(async (q) => {
        await q`SET LOCAL lock_timeout = '50ms'`;
        await q`UPDATE core.entity_identity SET entity_type = 'ORGANIZATION', type_version = type_version + 1 WHERE project_id = ${w.projectId} AND entity_id = ${x}`;
    });
    const gate = barrier(t);
    const fenced = barrier(t);
    const saving = save(w, await familyOfJob(job), async () => { fenced.open(); await gate.opened; });
    await fenced.opened;
    // A stage holds the identity: the correction's try gives up on its lock_timeout, and a stage that came after it has lost nothing.
    await assert.rejects(correctionUnderTimeout(), (error: { code?: unknown }) => error.code === '55P03');
    assert.equal((await identitiesOf(w))[0]!.entity_type, 'PERSON', 'nothing written by the try');
    gate.open();
    assert.equal(await saving, 'saved');
    const lateFamily = await familyOfJob(late);
    await correctionUnderTimeout();
    assert.equal((await identitiesOf(w))[0]!.entity_type, 'ORGANIZATION', 'through, with no stage holding it');
    assert.equal(await save(w, lateFamily), 'retyped', 'the stage that read the old map');
});

// ------------------------------------------------------------------------------------------------ the epoch

/** A rotation in flight: the Space's row updated in a transaction kept open until `finish`. */
async function rotating(t: TestContext, w: World, to: number) {
    const gate = barrier(t);
    const updated = barrier(t);
    const done = s.sql.begin(async (q) => {
        await q`UPDATE core.clusters SET current_epoch = ${to} WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
        updated.open();
        await gate.opened;
    });
    await updated.opened;
    return { finish: async () => { gate.open(); await done; } };
}

test('the route\'s statement: the rotation first, it waits on the Space, reads the new epoch and refuses, past a byte; nothing written', WAITS, async (t) => {
    const w = await world();
    await s.sql`UPDATE core.clusters SET current_epoch = 300 WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const x = hex(8);
    const rotation = await rotating(t, w, 301);
    const running = enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)], { epoch: 300 })));
    assert.deepEqual(await waiting(t, 1, 'the statement on the rotation'), ['Lock|transactionid']);
    await rotation.finish();
    assert.deepEqual(await running, { ok: false, refusal: 'stale_epoch', currentEpoch: 301 });
    assert.deepEqual([await identitiesOf(w), await jobsOf(w), await namespacesOf(w)], [[], [0, 0], []]);
    // The same request sealed anew under the current epoch: a job, with the same key, which no job took.
    assert.equal((await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)], { epoch: 301 })))).ok, true);
});

test('the route\'s statement: the statement first, the rotation waits on its FOR SHARE, and what it wrote is of before the rotation', WAITS, async (t) => {
    const w = await world();
    const job = enqueued(w, sealedFor([person(hex(8))]));
    const first = heldStatement(t, job);
    assert.equal((await first.answered).ok, true);
    const epochNow = async () => (await s.sql<Array<{ current_epoch: number }>>`SELECT current_epoch FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`)[0]!.current_epoch;
    const rotation = s.sql`UPDATE core.clusters SET current_epoch = 1 WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`.execute();
    assert.deepEqual(await waiting(t, 1, 'the rotation on the statement'), ['Lock|transactionid']);
    assert.equal(await epochNow(), 0, 'the rotation not committed while the statement holds the Space');
    await first.finish();
    await rotation;
    assert.equal(await epochNow(), 1);
    assert.equal((await jobOf(job.jobId))!.sealed.epoch, 0, 'what it wrote is of before the rotation');
});

// ------------------------------------------------------------------------------------------------ the namespaces

test('the namespaces\' unique: a duplicate between two families refused in the statement, nothing written; the retry with the same key passes with a new one; the same ns in another project admitted', WAITS, async () => {
    const w = await world();
    const ns = namespaceOf();
    const x = hex(8);
    const y = hex(8);
    assert.equal((await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)], { namespace: ns })))).ok, true);
    const [identities, jobs] = [await identitiesOf(w), await jobsOf(w)];
    const digest = hex(32);
    const taken = await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(y)], { namespace: ns }), { idempotencyKeyDigest: digest }));
    assert.deepEqual(taken, { ok: false, refusal: 'tier3_namespace_taken' });
    assert.deepEqual([await identitiesOf(w), await jobsOf(w)], [identities, jobs], 'no identity and no job of the refused statement');
    const retried = await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(y)]), { idempotencyKeyDigest: digest }));
    assert.ok(retried.ok && retried.named.enqueued, JSON.stringify(retried));
    const v = await world();
    assert.equal((await enqueueMaskedIngest(s.db, enqueued(v, sealedFor([person(x)], { namespace: ns })))).ok, true, 'the same ns in another project');
});

// ------------------------------------------------------------------------------------------------ the dictionary and its life

test('the dictionary once a write, in the registry a stage saves: k pieces numbered from 1 under one namespace, a duplicate refused and never a replacement', WAITS, async () => {
    const w = await world();
    const pieces = [0xa1, 0xa2, 0xa3].map((fill) => b64(blobUnder(0, fill)));
    const { ns } = await written(w, [person(hex(8))], { dictionary: pieces });
    assert.deepEqual(await piecesOf(w, ns), [[1, 3], [2, 3], [3, 3]]);
    const stored = await s.sql<Array<{ piece: number; bytes: string }>>`SELECT piece, encode(ciphertext, 'hex') AS bytes FROM core.family_tier3_dictionaries WHERE project_id = ${w.projectId} ORDER BY piece`;
    assert.deepEqual(stored.map((row) => row.bytes), pieces.map((piece) => Buffer.from(piece, 'base64url').toString('hex')), 'in their order, byte for byte');
    await assert.rejects(s.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
        VALUES (${w.projectId}, ${ns}, 2, 3, ${w.clusterId}, ${hex(16)}, ${Buffer.from(blobUnder(0))})`, (error: { code?: unknown }) => error.code === '23505');
    await assert.rejects(s.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
        VALUES (${w.projectId}, ${ns}, ${DICTIONARY_PIECES_MAX + 1}, ${DICTIONARY_PIECES_MAX + 1}, ${w.clusterId}, ${hex(16)}, ${Buffer.from(blobUnder(0))})`,
    (error: { code?: unknown; constraint_name?: unknown }) => error.code === '23514' && error.constraint_name === 'family_tier3_dictionaries_piece_chk', 'a piece past the most, by the CHECK too');
    await s.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
        VALUES (${w.projectId}, ${ns}, ${DICTIONARY_PIECES_MAX}, ${DICTIONARY_PIECES_MAX}, ${w.clusterId}, ${hex(16)}, ${Buffer.from(blobUnder(0))})`;
});

// @lesson -- red with a stored blob's CHECK held to another length than the masker seals (masking-registry.ts): the store takes a value as
// long as its canonical, or a piece of no content.
test('@lesson a stored blob is as wide as the masker seals it: a registry value of GBC_VALUE_BYTES and no other length, a dictionary\'s piece past its fixed bytes and within DICTIONARY_BLOB_MAX_BYTES; any other refused by its CHECK', WAITS, async () => {
    const w = await world();
    const [id, other] = [hex(8), hex(8)];
    const edges = [DICTIONARY_BLOB_MAX_BYTES, GBC_FIXED_BYTES + 1];
    const { ns } = await written(w, [person(id)], { dictionary: edges.map((bytes, k) => b64(blobUnder(0, 0xa1 + k, bytes))) });
    const lengths = async (table: string) => (await s.sql.unsafe(`SELECT octet_length(ciphertext) AS n FROM core.${table} WHERE project_id = $1 ORDER BY 1 DESC`, [w.projectId])).map((row) => Number(row.n));
    assert.deepEqual([await lengths('family_tier3_dictionaries'), await lengths('entity_values')], [edges, [GBC_VALUE_BYTES]], 'the control: a piece at either edge and a value at its width, saved');
    const refused = (constraint: string) => (error: { code?: unknown; constraint_name?: unknown }) => error.code === '23514' && error.constraint_name === constraint;
    for (const bytes of [GBC_FIXED_BYTES, DICTIONARY_BLOB_MAX_BYTES + 1]) {
        await assert.rejects(s.sql`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext)
            VALUES (${w.projectId}, ${ns}, 3, 3, ${w.clusterId}, ${hex(16)}, ${Buffer.from(blobUnder(0, 0xab, bytes))})`, refused('family_tier3_dictionaries_ciphertext_chk'), `a piece of ${bytes} bytes`);
    }
    await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${other}, 'name', 'PERSON', ${commitmentOf(other)})`;
    for (const bytes of [GBC_VALUE_BYTES - 1, GBC_VALUE_BYTES + 1, GBC_FIXED_BYTES + 1, DICTIONARY_BLOB_MAX_BYTES]) {
        await assert.rejects(s.sql`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) VALUES (${w.projectId}, ${w.clusterId}, ${other}, ${Buffer.from(blobUnder(0, 0xab, bytes))})`,
            refused('entity_values_ciphertext_chk'), `a value of ${bytes} bytes`);
    }
});

const orphans = async (w: World) => [...await s.sql<Array<{ ns: string; pieces: number }>>`
    SELECT n.ns, (SELECT count(*)::int FROM core.family_tier3_dictionaries d WHERE d.project_id = n.project_id AND d.ns = n.ns) AS pieces FROM core.tier3_namespaces n
    WHERE n.project_id = ${w.projectId} AND NOT EXISTS (SELECT 1 FROM core.memories m WHERE m.project_id = n.project_id AND m.tier3_ns = n.ns)`];

// @lesson -- red with each statement reading the other's row on a snapshot of before the other's commit: each read the namespace as named, and neither retired it.
test('no job from the second statement says why: a key that stopped holding, or a live key whose Space went', WAITS, async () => {
    const w = await world();
    const x = hex(8);
    const noKey = await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)]), {
        actor: { kind: 'api_key', proof: { tokenHash: 'A'.repeat(43) as never, thumbprint: 'B'.repeat(43), at: AT.getTime() } as never, appId: 'app', owner: { kind: 'app', id: 'app' } as never },
    }));
    assert.deepEqual(noKey, { ok: false, refusal: 'no_live_key' });
    const noSession = await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)]), {
        actor: { kind: 'subject', subject: w.owner, session: { tokenHash: bearerSecretHash('gbs_gone'), thumbprint: 'B'.repeat(43), at: AT.getTime() } as never },
    }));
    assert.deepEqual(noSession, { ok: false, refusal: 'no_live_session' });
    assert.deepEqual(await identitiesOf(w), [], 'no identity claimed by either');
    await s.sql`UPDATE core.clusters SET deleted_at = now() WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    assert.deepEqual(await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)]))), { ok: false, refusal: 'no_space' }, 'a subject, its Space gone');
});

// @lesson -- red with a stale epoch's GB003, or a collision's GB001, raised beside the credential the statement holds again (`actor`),
// whichever the plan evaluated first: a session closed or a key revoked while the masker worked is answered 409 -- sent to seal again,
// or to fix its request, where it must authenticate again. With no actor nothing raises.
test('the credential first: a key or a session that stopped holding is answered so before a stale epoch or a collision; with the subject that holds, each is its own 409 (the controls); nothing written', WAITS, async () => {
    const w = await world();
    const x = hex(8);
    assert.equal((await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(x)])))).ok, true);
    const before = [await identitiesOf(w), await jobsOf(w), await namespacesOf(w), await boundOf(w)];
    const actors = {
        'no key': { kind: 'api_key', proof: { tokenHash: 'A'.repeat(43), thumbprint: 'B'.repeat(43), at: AT.getTime() }, appId: 'app', owner: { kind: 'app', id: 'app' } },
        'no session': { kind: 'subject', subject: w.owner, session: { tokenHash: bearerSecretHash('gbs_gone'), thumbprint: 'B'.repeat(43), at: AT.getTime() } },
        'the subject': { kind: 'subject', subject: w.owner },
    } as unknown as Record<string, MaskedEnqueue['actor']>;
    // x known under another commitment, and a new identity beside it: the collision, sealed under the Space's epoch.
    const other = `${x}${createHash('sha256').update('another canonical').digest('hex').slice(16)}`;
    const sealed = sealedFor([person(x), person(hex(8))]);
    const collision = { ...sealed, identities: sealed.identities.map((one) => (one.id === x ? { ...one, commitment: other } : one)) };
    const answers: Record<string, unknown> = {};
    for (const [name, actor] of Object.entries(actors)) answers[`a collision, ${name}`] = await enqueueMaskedIngest(s.db, enqueued(w, collision, { actor }));
    // The Space's epoch moved since the material was sealed, under 0.
    await s.sql`UPDATE core.clusters SET current_epoch = 1 WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    for (const [name, actor] of Object.entries(actors)) answers[`a stale epoch, ${name}`] = await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(hex(8))]), { actor }));
    assert.deepEqual(answers, {
        'a collision, no key': { ok: false, refusal: 'no_live_key' },
        'a collision, no session': { ok: false, refusal: 'no_live_session' },
        'a collision, the subject': { ok: false, refusal: 'entity_collision' },
        'a stale epoch, no key': { ok: false, refusal: 'no_live_key' },
        'a stale epoch, no session': { ok: false, refusal: 'no_live_session' },
        'a stale epoch, the subject': { ok: false, refusal: 'stale_epoch', currentEpoch: 1 },
    });
    assert.deepEqual([await identitiesOf(w), await jobsOf(w), await namespacesOf(w), await boundOf(w)], before, 'nothing written by any, no memory id bound');
    assert.equal(before[3]!.length, 1, 'the first write\'s memory id, bound');
});

// ------------------------------------------------------------------------------------------------ the credential first, whatever the plan

/** Where a statement's text is not read as SQL: within a string, a dollar quote or a comment. */
const UNREAD = -1;

/**
 * `text` as Postgres's scanner reads it: each character's depth of parentheses, UNREAD within a string -- '' doubled, an E string's
 * backslash escapes --, a dollar quote or a comment -- a line's, or a block's, nested blocks among them --, a quoted identifier read at
 * its depth, its parentheses none ("" doubled); and which characters are a comment's.
 */
function scanned(text: string): { readonly depth: number[]; readonly comment: boolean[] } {
    const depth = new Array<number>(text.length).fill(UNREAD);
    const comment = new Array<boolean>(text.length).fill(false);
    const word = (at: number) => at >= 0 && /[A-Za-z0-9_$]/.test(text[at] as string);
    let level = 0;
    for (let i = 0; i < text.length;) {
        const c = text[i] as string;
        const start = i;
        if (text.startsWith('--', i)) {
            const end = text.indexOf('\n', i);
            i = end < 0 ? text.length : end;
            comment.fill(true, start, i);
        } else if (text.startsWith('/*', i)) {
            let nested = 0;
            do {
                if (text.startsWith('/*', i)) {
                    nested++;
                    i += 2;
                } else if (text.startsWith('*/', i)) {
                    nested--;
                    i += 2;
                } else {
                    i++;
                }
            } while (nested > 0 && i < text.length);
            comment.fill(true, start, i);
        } else if (c === "'") {
            const escapes = /[Ee]/.test(text[i - 1] ?? '') && !word(i - 2);
            for (i++; i < text.length; i++) {
                if (escapes && text[i] === '\\') i++;
                else if (text[i] === "'" && text[i + 1] === "'") i++;
                else if (text[i] === "'") break;
            }
            i++;
        } else if (c === '"') {
            for (depth[i++] = level; i < text.length; i++) {
                depth[i] = level;
                if (text[i] === '"' && text[i + 1] === '"') depth[++i] = level;
                else if (text[i] === '"') break;
            }
            i++;
        } else if (c === '$' && !word(i - 1) && /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.test(text.slice(i))) {
            const tag = (/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(text.slice(i)) as RegExpExecArray)[0];
            const end = text.indexOf(tag, i + tag.length);
            i = end < 0 ? text.length : end + tag.length;
        } else {
            depth[i] = c === '(' ? level++ : c === ')' ? --level : level;
            i++;
        }
    }
    return { depth, comment };
}

/** Each character's depth of parentheses in `text`, UNREAD where the scanner reads no SQL (scanned). */
const depths = (text: string): number[] => scanned(text).depth;

/** `text` with each of its comments blanked, its strings, identifiers and dollar quotes as they are: the same length, the same offsets. */
function uncommented(text: string): string {
    const { comment } = scanned(text);
    return [...text].map((c, i) => (comment[i] === true && c !== '\n' ? ' ' : c)).join('');
}

/** The matches of `pattern` in `text` whose every character is read at `depth`, from `from` on. */
function matchesAt(text: string, d: readonly number[], pattern: RegExp, depth: number, from = 0): RegExpExecArray[] {
    const re = new RegExp(pattern.source, 'gi');
    re.lastIndex = from;
    const found: RegExpExecArray[] = [];
    for (let m = re.exec(text); m !== null; m = re.exec(text)) {
        const at = m.index;
        if (m[0].length > 0 && [...m[0]].every((_, k) => d[at + k] === depth)) found.push(m);
        if (m[0].length === 0) re.lastIndex++;
    }
    return found;
}

/** The matches of `pattern` in `text` read at one depth, whatever it is, in the order of the text. */
function readMatches(text: string, d: readonly number[], pattern: RegExp): RegExpExecArray[] {
    const re = new RegExp(pattern.source, 'gi');
    const found: RegExpExecArray[] = [];
    for (let m = re.exec(text); m !== null; m = re.exec(text)) {
        const at = m.index;
        const depth = d[at] as number;
        if (depth !== UNREAD && [...m[0]].every((_, k) => d[at + k] === depth)) found.push(m);
        if (m[0].length === 0) re.lastIndex++;
    }
    return found;
}

/** `text` cut at `separator`'s matches at its top level. */
function cutAtTop(text: string, separator: RegExp): string[] {
    const pieces: string[] = [];
    let start = 0;
    for (const m of matchesAt(text, depths(text), separator, 0)) {
        pieces.push(text.slice(start, m.index));
        start = m.index + m[0].length;
    }
    pieces.push(text.slice(start));
    return pieces;
}

/** A piece of SQL as one line: its spacing one space, none inside a parenthesis's edges, and every parenthesis around it all taken off. */
function bare(piece: string): string {
    let s = piece.replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim();
    for (;;) {
        const d = depths(s);
        if (!s.startsWith('(') || !s.endsWith(')') || d.slice(1, -1).includes(0)) return s;
        s = s.slice(1, -1).trim();
    }
}

/** The CTEs of a statement `WITH a AS (...), b AS (...) SELECT ...`, in order, each its name, its body and where the body starts; and where the final SELECT starts. */
function withClause(text: string): { readonly ctes: ReadonlyArray<{ readonly name: string; readonly body: string; readonly at: number }>; readonly select: number } {
    const d = depths(text);
    const head = /^\s*WITH\s+/i.exec(text);
    assert.ok(head !== null, `no WITH clause: ${text.slice(0, 60)}`);
    const ctes: Array<{ readonly name: string; readonly body: string; readonly at: number }> = [];
    for (let at = head[0].length; ;) {
        const cte = /^([a-z_][a-z0-9_]*)\s+AS\s+\(/i.exec(text.slice(at));
        assert.ok(cte !== null, `no CTE where one is due: ${text.slice(at, at + 60)}`);
        const open = at + cte[0].length - 1;
        let close = open + 1;
        while (close < text.length && !(text[close] === ')' && d[close] === d[open])) close++;
        ctes.push({ name: (cte[1] as string).toLowerCase(), body: text.slice(open + 1, close), at: open + 1 });
        const next = /^\s*(,?)\s*/.exec(text.slice(close + 1)) as RegExpExecArray;
        at = close + 1 + next[0].length;
        if (next[1] === '') return { ctes, select: at };
    }
}

/** What ends a SELECT's FROM, or its WHERE, at its top level. */
const FROM_END = /\b(?:WHERE|GROUP\s+BY|ORDER\s+BY|LIMIT|OFFSET|ON\s+CONFLICT|RETURNING|HAVING|WINDOW|FOR\s+(?:NO\s+KEY\s+)?(?:SHARE|UPDATE)|FOR\s+KEY\s+SHARE)\b/;
const WHERE_END = /\b(?:GROUP\s+BY|ORDER\s+BY|LIMIT|OFFSET|ON\s+CONFLICT|RETURNING|HAVING|WINDOW|FOR\s+(?:NO\s+KEY\s+)?(?:SHARE|UPDATE)|FOR\s+KEY\s+SHARE)\b/;
/** A relation as a FROM writes it: its name, and its alias or none. */
const RELATION = /^([a-z_][a-z0-9_]*)(?: (?:AS )?([a-z_][a-z0-9_]*))?$/i;

/**
 * How one SELECT of a CTE -- an INSERT's SELECT, or a branch of a UNION, an EXCEPT or an INTERSECT -- holds no row while each relation `held`
 * names holds none, as its text says at its top level: one of them in its FROM, alone or inner or cross joined, or EXISTS of one in each
 * disjunct of its WHERE; null where nothing does. Another spelling -- an IN, a count -- is refused (the lesson below holds each form).
 */
function heldSelect(branch: string, held: ReadonlySet<string>): string | null {
    const d = depths(branch);
    const [select] = matchesAt(branch, d, /\bSELECT\b/, 0);
    if (select === undefined) return null;
    const [from] = matchesAt(branch, d, /(?<!\bDISTINCT\s+)\bFROM\b/, 0, select.index);
    if (from !== undefined) {
        const [end] = matchesAt(branch, d, FROM_END, 0, from.index + from[0].length);
        for (const item of cutAtTop(branch.slice(from.index + from[0].length, end?.index ?? branch.length), /,/).map(bare)) {
            const alone = RELATION.exec(item)?.[1]?.toLowerCase();
            if (alone !== undefined && held.has(alone)) return `${alone} among its FROM`;
            if (/\b(?:RIGHT|FULL)\b/i.test(item)) continue;
            const first = /^([a-z_][a-z0-9_]*)\b/i.exec(item)?.[1]?.toLowerCase();
            if (first !== undefined && held.has(first) && /\bJOIN\b/i.test(item)) return `${first} among its FROM, joined`;
            for (const m of item.matchAll(/(?<!\bLEFT(?: OUTER)? )\bJOIN ([a-z_][a-z0-9_]*)\b/gi)) {
                if (held.has((m[1] as string).toLowerCase())) return `${(m[1] as string).toLowerCase()} joined in its FROM`;
            }
        }
    }
    const [where] = matchesAt(branch, d, /\bWHERE\b/, 0, (from ?? select).index);
    if (where === undefined) return null;
    const [end] = matchesAt(branch, d, WHERE_END, 0, where.index + where[0].length);
    const disjuncts = cutAtTop(branch.slice(where.index + where[0].length, end?.index ?? branch.length), /\bOR\b/);
    const exists = disjuncts.map((disjunct) => cutAtTop(disjunct, /\bAND\b/).map(bare)
        .map((conjunct) => /^EXISTS \(SELECT (?:1 |\* )?FROM ([a-z_][a-z0-9_]*)(?: (?:AS )?[a-z_][a-z0-9_]*)?(?: LIMIT \d+)?\)$/i.exec(conjunct)?.[1]?.toLowerCase())
        .find((name) => name !== undefined && held.has(name)));
    if (exists.some((name) => name === undefined)) return null;
    return `EXISTS (SELECT 1 FROM ${exists[0] as string}) in its WHERE${disjuncts.length > 1 ? `, in each of its ${disjuncts.length} disjuncts` : ''}`;
}

/** Where the FROM of each SELECT of `body` stands -- an INSERT's SELECT, or each branch of a UNION, an EXCEPT or an INTERSECT --, as offsets in `body`. */
function fromSpans(body: string): Array<readonly [number, number]> {
    const spans: Array<readonly [number, number]> = [];
    let at = 0;
    for (const branch of cutAtTop(body, /\b(?:UNION|EXCEPT|INTERSECT)(?:\s+ALL|\s+DISTINCT)?\b/)) {
        const start = body.indexOf(branch, at);
        const d = depths(branch);
        const [select] = matchesAt(branch, d, /\bSELECT\b/, 0);
        const [from] = select === undefined ? [] : matchesAt(branch, d, /(?<!\bDISTINCT\s+)\bFROM\b/, 0, select.index);
        if (from !== undefined) {
            const [end] = matchesAt(branch, d, FROM_END, 0, from.index + from[0].length);
            spans.push([start + from.index + from[0].length, start + (end?.index ?? branch.length)]);
        }
        at = start + branch.length;
    }
    return spans;
}

/** How a CTE's body holds no row while the relations `held` names hold none: each of its SELECTs held; null where one is not. */
function heldBody(body: string, held: ReadonlySet<string>): string | null {
    const branches = cutAtTop(body, /\b(?:UNION|EXCEPT|INTERSECT)(?:\s+ALL|\s+DISTINCT)?\b/);
    const each = branches.map((branch) => heldSelect(branch, held));
    if (each.some((reason) => reason === null)) return null;
    return branches.length === 1 ? each[0] as string : `each of its ${branches.length} SELECTs: ${each.join('; ')}`;
}

/** A call of the raise, however its name is quoted or spaced, qualified by its schema or not. */
const RAISE = /(?:"?core"?\s*\.\s*)?"?raise_gb"?\s*\(/;

/**
 * Where each raise of the statement `text` stands, by its code, and what keeps it from being due with no credential: a CTE that holds no
 * row without `actor` or a CTE held so far (heldBody), or, in the final SELECT, the THEN of a CASE whose WHEN compares a column of a held
 * relation or says it IS NOT NULL. A raise in an item of a FROM is evaluated before what holds it: refused. 'nothing' where neither.
 */
function raisesHeld(sent: string): { readonly ctes: Record<string, string>; readonly final: string[] } {
    const text = uncommented(sent);
    const { ctes, select } = withClause(text);
    const d = depths(text);
    const held = new Set(['actor']);
    const reasons = new Map<string, string | null>();
    for (const cte of ctes) {
        const reason = heldBody(cte.body, held);
        reasons.set(cte.name, reason);
        if (reason !== null) held.add(cte.name);
    }
    const codeOf = (at: number) => /^\s*'([A-Z0-9]+)'/.exec(text.slice(at))?.[1] ?? 'a raise';
    const out: { ctes: Record<string, string>; final: string[] } = { ctes: {}, final: [] };
    const final = text.slice(select);
    const df = depths(final);
    const [finalFrom] = matchesAt(final, df, /(?<!\bDISTINCT\s+)\bFROM\b/, 0);
    const aliases = new Map<string, string>();
    if (finalFrom !== undefined) {
        const [end] = matchesAt(final, df, FROM_END, 0, finalFrom.index + finalFrom[0].length);
        const from = bare(final.slice(finalFrom.index + finalFrom[0].length, end?.index ?? final.length));
        if (!/\b(?:RIGHT|FULL)\b/i.test(from)) {
            for (const m of from.matchAll(/(?:^|,|\bJOIN) ?([a-z_][a-z0-9_]*)(?: (?:AS )?([a-z_][a-z0-9_]*))?(?= ON\b|,|$| (?:LEFT |INNER |CROSS )?JOIN\b)/gi)) {
                const relation = (m[1] as string).toLowerCase();
                if (held.has(relation)) aliases.set(((m[2] ?? m[1]) as string).toLowerCase(), relation);
            }
        }
    }
    for (const m of readMatches(text, d, RAISE)) {
        const at = m.index;
        const call = at + m[0].length;
        const cte = ctes.find((c) => at >= c.at && at < c.at + c.body.length);
        if (cte !== undefined) {
            // A raise inside an item of its FROM -- a subquery, a LATERAL -- is evaluated before what holds the CTE: refused.
            const inFrom = fromSpans(cte.body).some(([start, end]) => at - cte.at >= start && at - cte.at < end);
            out.ctes[cte.name] = inFrom || out.ctes[cte.name] === 'nothing' ? 'nothing' : reasons.get(cte.name) ?? 'nothing';
            continue;
        }
        if (at < select) {
            out.final.push(`${codeOf(call)} outside any CTE and the final SELECT`);
            continue;
        }
        // In the final SELECT: the nearest THEN before it at its depth, nothing between them but its own expression, and that THEN's WHEN.
        const p = at - select;
        const depth = df[p] as number;
        const inFrom = fromSpans(final).some(([start, end]) => p >= start && p < end);
        const thens = matchesAt(final.slice(0, p), df, /\bTHEN\b/, depth);
        const then = thens.at(-1);
        const between = then === undefined ? '' : final.slice(then.index + then[0].length, p);
        const whens = then === undefined ? [] : matchesAt(final.slice(0, then.index), df, /\bWHEN\b/, depth);
        const when = whens.at(-1);
        let on: string | null = null;
        if (!inFrom && then !== undefined && when !== undefined && matchesAt(between, depths(between), /\b(?:WHEN|ELSE|END|CASE)\b/, 0).length === 0) {
            const condition = final.slice(when.index + when[0].length, then.index);
            const disjuncts = cutAtTop(condition, /\bOR\b/);
            if (disjuncts.length === 1) {
                for (const conjunct of cutAtTop(condition, /\bAND\b/).map(bare)) {
                    const column = /^([a-z_][a-z0-9_]*)\.[a-z_][a-z0-9_]* ?(?:<>|!=|<=|>=|=|<|>) ?(?![=<>!])/i.exec(conjunct)?.[1]
                        ?? / ?(?:<>|!=|<=|>=|=|<|>) ?([a-z_][a-z0-9_]*)\.[a-z_][a-z0-9_]*$/i.exec(conjunct)?.[1]
                        ?? /^([a-z_][a-z0-9_]*)\.[a-z_][a-z0-9_]* IS NOT NULL$/i.exec(conjunct)?.[1];
                    const relation = column === undefined ? undefined : aliases.get(column.toLowerCase());
                    if (relation !== undefined) {
                        on = relation;
                        break;
                    }
                }
            }
        }
        out.final.push(`${codeOf(call)} ${on === null ? 'on nothing' : `on ${on}'s row`}`);
    }
    return out;
}

const dialect = new PgDialect();

/** An executor of this suite's own: what `enqueueMaskedIngest` sends, as its text and its parameters, handed to `send`, whose rows it answers. */
function sending(send: (text: string, params: readonly unknown[]) => Promise<ReadonlyArray<Record<string, unknown>>>): Executor {
    const own = Object.create(s.db) as Database;
    own.execute = (async (statement: SQL) => {
        const { sql: text, params } = dialect.sqlToQuery(statement);
        return send(text, params);
    }) as unknown as Database['execute'];
    return own;
}

/** A statement's text and its parameters as a statement again, each $n bound to its parameter, in the order the text holds them. */
const bound = (text: string, params: readonly unknown[]): SQL => sql.join(text.split(/\$(\d+)/)
    .map((part, i) => (i % 2 === 0 ? sql.raw(part) : sql`${sql.param(params[Number(part) - 1])}`)));

/** The statement's text, its final SELECT reading each CTE `names` names first, on its own: its rows as JSON, every column computed. */
function forcing(text: string, names: readonly string[]): string {
    const { select } = withClause(text);
    const head = /^SELECT\s+/i.exec(text.slice(select));
    assert.ok(head !== null, `no final SELECT: ${text.slice(select, select + 60)}`);
    const reads = names.map((name) => `(SELECT pg_catalog.json_agg(f) FROM ${name} f) AS "${name}"`).join(', ');
    return `${text.slice(0, select)}SELECT ${reads}, ${text.slice(select + head[0].length)}`;
}

type Plan = { readonly 'Node Type': string; readonly 'CTE Name'?: string; readonly 'Subplan Name'?: string; readonly 'Parent Relationship'?: string; readonly Plans?: readonly Plan[] };
const scansOf = (plan: Plan): string[] => [...(plan['Node Type'] === 'CTE Scan' ? [plan['CTE Name'] as string] : []), ...(plan.Plans ?? []).flatMap(scansOf)];
/** The CTEs each subplan of a statement's main query scans -- its own subqueries, the CTEs' definitions left out. */
const mainSubplans = (plan: Plan): string[][] => (plan.Plans ?? [])
    .filter((sub) => (sub['Parent Relationship'] === 'InitPlan' || sub['Parent Relationship'] === 'SubPlan') && !String(sub['Subplan Name']).startsWith('CTE '))
    .map(scansOf);
/** A statement's plan, as the server explains it. */
async function explained(statement: SQL): Promise<Plan> {
    const [row] = await s.db.execute(sql`EXPLAIN (FORMAT JSON, COSTS OFF) ${statement}`) as unknown as Array<{ 'QUERY PLAN': Array<{ Plan: Plan }> }>;
    return row?.['QUERY PLAN'][0]?.Plan as Plan;
}

/** The statement `enqueueMaskedIngest` sends for `input`, as its text, read off an executor of the suite's own and sent nowhere. */
async function statementOf(input: MaskedEnqueue): Promise<string> {
    let text = '';
    await assert.rejects(enqueueMaskedIngest(sending(async (sent) => { text = sent; throw new RolledBack(); }), input));
    return text;
}

/** A writer's documents, and two versions of one, in their grammars: a PDF's id, a version's 32 hex. */
const DOC_OPEN = 'pdf_00000000000000a1';
const DOC_VERSIONED = 'pdf_00000000000000b2';
const VERSION_OPEN = `${'0'.repeat(31)}1`;
const VERSION_NEW = `${'0'.repeat(31)}2`;

/** The forms the statement takes, by what the write names: its memory alone, a page sent alone or of a version, an item. */
const FORMS: Record<string, Partial<MaskedEnqueue>> = {
    'a memory': {},
    'a page sent alone': { page: { sourceDoc: DOC_OPEN, pageNumber: 2, version: null } },
    'a page of a version': { page: { sourceDoc: DOC_VERSIONED, pageNumber: 1, version: { id: VERSION_NEW, pages: '1-2' } } },
    'an item': { item: { source: 'drive', externalId: 'item-held' } },
};

const WHERE_HELD = 'EXISTS (SELECT 1 FROM actor) in its WHERE';
const FROM_HELD = 'actor among its FROM';
/** The final SELECT's raises as the statement holds them today, each on the job's row: the key reused, the memory id taken, and `late`. */
const FINAL_TODAY = ['GB007 on job_row\'s row', 'GB008 on job_row\'s row', 'GB012 on job_row\'s row'];
/**
 * The CTEs that raise, form by form, as the statement is today: each must hold no row without actor, however its text says so. Every form
 * is received into its document's row through the ingest by document's receipt: a memory's and an item's documents of one page too, whose
 * row raises GB006 as a page's does.
 */
const RAISING_TODAY: Record<string, readonly string[]> = {
    'a memory': ['epoch_ok', 'guard', 'mem_row', 'document_row', 'placed', 'replace_decided'],
    'a page sent alone': ['epoch_ok', 'guard', 'mem_row', 'document_row', 'placed', 'replace_decided'],
    'a page of a version': ['epoch_ok', 'guard', 'mem_row', 'document_row', 'placed', 'replace_decided'],
    'an item': ['epoch_ok', 'guard', 'mem_row', 'document_row', 'placed', 'replace_decided'],
};

/**
 * A statement of the sealed ingest's shape, its parts given: what the reading must refuse, and what it must read as the same, read on
 * it rather than on the statement as it is spelled today.
 */
const shaped = (parts: { readonly epoch?: string; readonly guard?: string; readonly extra?: string; readonly final?: string } = {}) => `WITH actor AS (SELECT 'subject' AS kind FROM core.users),
space AS (
    SELECT current_epoch FROM core.clusters WHERE project_id = $1 FOR SHARE
),
epoch_ok AS (
    SELECT CASE WHEN current_epoch <> $2::pg_catalog.int4 THEN core.raise_gb('GB003', current_epoch::pg_catalog.text) ELSE true END AS ok FROM space
    ${parts.epoch ?? 'WHERE EXISTS (SELECT 1 FROM actor)'}
),${parts.extra ?? ''}
proposed AS (
    SELECT p.entity_id FROM ROWS FROM (pg_catalog.unnest($3::pg_catalog.text[])) AS p(entity_id)
),
guard AS (
    SELECT CASE WHEN EXISTS (
        SELECT entity_id FROM proposed EXCEPT SELECT entity_id FROM core.entity_identity
    ) THEN core.raise_gb('GB001', NULL) ELSE true END AS ok
    ${parts.guard ?? 'WHERE EXISTS (SELECT 1 FROM actor)'}
),
job_row AS (
    INSERT INTO core.ingest_jobs (job_id) SELECT $4 FROM actor, epoch_ok, guard WHERE guard.ok AND epoch_ok.ok
    RETURNING job_id, request_fingerprint
)
SELECT ${parts.final === undefined ? '' : `${parts.final}, `}j.job_id AS "jobId",
    CASE WHEN j.request_fingerprint <> $5::pg_catalog.text THEN core.raise_gb('GB007', j.job_id) END AS refused
FROM (SELECT 1) AS one LEFT JOIN job_row j ON true`;

// @lesson -- red with `WHERE true` in place of guard's condition (maskedIngest.ts): with no credential `actor` is empty, and today's plan
// never evaluates `guard`, which `job_row` and the memory id's row read beside it; but `claimed` writes nothing then, so a new identity
// falls in `proposed EXCEPT verdict`, and a plan that evaluated `guard` would answer a credential that stopped holding the collision's 409,
// where its 401 is owed. Held whatever plan Postgres picks, on the statement as the server is sent it, by two lessons: this one reads its
// text in each form (raisesHeld), each raise named, so that a reading that found none is red, and what it does not read is refused.
test('the credential first whatever the plan, by the statement\'s text: in each of its forms, every raise in a CTE that holds no row without actor or on the row of one, each named; an OR, a second branch, a quoted raise, a raise in the final SELECT on nothing refused, a comment or another spelling of the condition read', WAITS, async (t) => {
    const w = await world();
    const held: Record<string, unknown> = {};
    const reasons: Record<string, unknown> = {};
    for (const [form, patch] of Object.entries(FORMS)) {
        const read = raisesHeld(await statementOf(enqueued(w, sealedFor([person(hex(8))]), patch)));
        held[form] = { ctes: Object.fromEntries(Object.entries(read.ctes).map(([name, reason]) => [name, reason !== 'nothing'])), final: read.final };
        reasons[form] = read.ctes;
    }
    t.diagnostic(JSON.stringify(reasons));
    assert.deepEqual(held, Object.fromEntries(Object.entries(RAISING_TODAY).map(([form, names]) => [form, { ctes: Object.fromEntries(names.map((name) => [name, true])), final: FINAL_TODAY }])));
    // The reading itself, on a statement of the same shape: what it must refuse, and what it must read as the same.
    const guardIs = (where: string) => raisesHeld(shaped({ guard: where })).ctes.guard;
    const epochIs = (where: string) => raisesHeld(shaped({ epoch: where })).ctes.epoch_ok;
    const finalWith = (column: string) => raisesHeld(shaped({ final: column })).final;
    assert.deepEqual(raisesHeld(shaped()), { ctes: { epoch_ok: WHERE_HELD, guard: WHERE_HELD }, final: ['GB007 on job_row\'s row'] }, 'the shape, as the statement holds it');
    assert.deepEqual({
        'an OR after the condition': guardIs('WHERE EXISTS (SELECT 1 FROM actor) AND true OR true'),
        'an OR of another column': epochIs('WHERE EXISTS (SELECT 1 FROM actor) AND true OR current_epoch > 5'),
        'a second branch, with no condition': epochIs('WHERE EXISTS (SELECT 1 FROM actor) UNION ALL SELECT core.raise_gb(\'GB003\', NULL) AS ok FROM space WHERE current_epoch > 5'),
        'NOT EXISTS': guardIs('WHERE NOT EXISTS (SELECT 1 FROM actor)'),
        'a count of actor': guardIs('WHERE (SELECT count(*) FROM actor) >= 0'),
        'the condition and a WHERE of its own inside': guardIs('WHERE EXISTS (SELECT 1 FROM actor WHERE false)'),
        'actor beside, by a left join': epochIs('LEFT JOIN actor ON true'),
        'actor beside, by a right join': epochIs('RIGHT JOIN actor ON true'),
        'a raise quoted, in a CTE of no condition': raisesHeld(shaped({ extra: '\nextra AS (SELECT "core"."raise_gb"(\'GB003\', NULL) AS ok FROM space),' })).ctes.extra,
        'a raise spaced and unqualified, in a CTE of no condition': raisesHeld(shaped({ extra: '\nextra AS (SELECT raise_gb (\'GB003\', NULL) AS ok FROM space),' })).ctes.extra,
        'a raise in the final SELECT on nothing': finalWith('(SELECT CASE WHEN current_epoch > 5 THEN core.raise_gb(\'GB003\', NULL) END FROM space) AS stale'),
        'a raise in the final SELECT on the job\'s row by IS NULL': finalWith('CASE WHEN j.job_id IS NULL THEN core.raise_gb(\'GB003\', NULL) END AS stale'),
        'a raise in the final SELECT in an ELSE': finalWith('CASE WHEN j.job_id = \'x\' THEN 1 ELSE core.raise_gb(\'GB003\', NULL) END AS stale'),
        'a raise in the final SELECT on the job\'s row OR another': finalWith('CASE WHEN j.job_id = \'x\' OR true THEN core.raise_gb(\'GB003\', NULL) END AS stale'),
        'a raise in a LATERAL of a held CTE\'s FROM': epochIs(', LATERAL (SELECT core.raise_gb(\'GB003\', NULL) AS z) zz WHERE EXISTS (SELECT 1 FROM actor)'),
        'a raise in a subquery of a held CTE\'s FROM': raisesHeld(shaped({ extra: '\nextra AS (SELECT 1 AS ok FROM actor, (SELECT core.raise_gb(\'GB003\', NULL) AS z) zz),' })).ctes.extra,
        'an IN, by design': guardIs('WHERE 1 IN (SELECT 1 FROM actor)'),
        'a count, by design': guardIs('WHERE (SELECT count(*) FROM actor) = 1'),
    }, {
        'an OR after the condition': 'nothing',
        'an OR of another column': 'nothing',
        'a second branch, with no condition': 'nothing',
        'NOT EXISTS': 'nothing',
        'a count of actor': 'nothing',
        'the condition and a WHERE of its own inside': 'nothing',
        'actor beside, by a left join': 'nothing',
        'actor beside, by a right join': 'nothing',
        'a raise quoted, in a CTE of no condition': 'nothing',
        'a raise spaced and unqualified, in a CTE of no condition': 'nothing',
        'a raise in the final SELECT on nothing': ['GB003 on nothing', 'GB007 on job_row\'s row'],
        'a raise in the final SELECT on the job\'s row by IS NULL': ['GB003 on nothing', 'GB007 on job_row\'s row'],
        'a raise in the final SELECT in an ELSE': ['GB003 on nothing', 'GB007 on job_row\'s row'],
        'a raise in the final SELECT on the job\'s row OR another': ['GB003 on nothing', 'GB007 on job_row\'s row'],
        'a raise in a LATERAL of a held CTE\'s FROM': 'nothing',
        'a raise in a subquery of a held CTE\'s FROM': 'nothing',
        'an IN, by design': 'nothing',
        'a count, by design': 'nothing',
    }, 'refused: what the reading does not hold, or does not read');
    assert.deepEqual({
        'SELECT alone': guardIs('WHERE EXISTS (SELECT FROM actor)'),
        'an alias': epochIs('WHERE EXISTS (SELECT 1 FROM actor a)'),
        'a join instead': epochIs('JOIN actor ON true'),
        'parentheses around it': guardIs('WHERE (EXISTS (SELECT 1 FROM actor))'),
        'a comment after it, with a quote': guardIs('WHERE EXISTS (SELECT 1 FROM actor) -- the actor\'s row'),
        'a block comment in it': guardIs('WHERE EXISTS (SELECT /* a quote\' */ 1 FROM actor)'),
        'spaces inside': guardIs('WHERE EXISTS ( SELECT 1 FROM actor )'),
        'another conjunct first': guardIs('WHERE true AND EXISTS (SELECT 1 FROM actor)'),
        'the condition in each disjunct': guardIs('WHERE EXISTS (SELECT 1 FROM actor) AND true OR EXISTS (SELECT 1 FROM actor) AND false'),
        'a dollar quote and an E string beside': guardIs('WHERE EXISTS (SELECT 1 FROM actor) AND $q$ \'( $q$ <> E\'\\\'(\''),
        'a CTE held by another held one': raisesHeld(shaped({ extra: '\nextra AS (SELECT core.raise_gb(\'GB003\', NULL) AS ok FROM epoch_ok),' })).ctes.extra,
        'a LIMIT inside it': epochIs('WHERE EXISTS (SELECT 1 FROM actor LIMIT 1)'),
        'an alias by AS': epochIs('WHERE EXISTS (SELECT 1 FROM actor AS a)'),
        'a raise in the final SELECT on the job\'s row by IS NOT NULL': finalWith('CASE WHEN j.job_id IS NOT NULL THEN core.raise_gb(\'GB003\', NULL) END AS stale'),
    }, {
        'SELECT alone': WHERE_HELD,
        'an alias': WHERE_HELD,
        'a join instead': 'actor joined in its FROM',
        'parentheses around it': WHERE_HELD,
        'a comment after it, with a quote': WHERE_HELD,
        'a block comment in it': WHERE_HELD,
        'spaces inside': WHERE_HELD,
        'another conjunct first': WHERE_HELD,
        'the condition in each disjunct': `${WHERE_HELD}, in each of its 2 disjuncts`,
        'a dollar quote and an E string beside': WHERE_HELD,
        'a CTE held by another held one': 'epoch_ok among its FROM',
        'a LIMIT inside it': WHERE_HELD,
        'an alias by AS': WHERE_HELD,
        'a raise in the final SELECT on the job\'s row by IS NOT NULL': ['GB003 on job_row\'s row', 'GB007 on job_row\'s row'],
    }, 'read as the same: what holds the condition otherwise spelled');
});

// @lesson -- the same by a plan the suite forces: the statement, its final SELECT reading each CTE that raises first, on its own -- a
// subplan of the main query's that scans it alone, the plan says, never beside `actor` --, in each form, with each credential that stopped
// holding, every raise due were it evaluated: epoch_ok's, guard's, the document's and the final SELECT's. The rows' order raises (GB006: a
// row moved under the statement) a forced plan cannot make due: those CTEs are read for their emptiness, their FROM holding actor by the
// text above. The controls, the subject that holds, one raise due at a time: each its refusal, and with none due each CTE its row.
test('the credential first whatever the plan, in a plan the suite forces: each form, each credential that stopped holding, every raise due were it evaluated -- the epoch past a byte, a collision and two new identities, an open version, a reused key --: nothing raises, each CTE read on its own is empty, the credential\'s refusal answered; the controls, the subject, one raise at a time; the plan shown', WAITS, async (t) => {
    const w = await world();
    const x = hex(8);
    const subject: MaskedEnqueue['actor'] = { kind: 'subject', subject: w.owner };
    const reused = hex(32);
    // The rows each raise needs: x known, a version of DOC_OPEN open (one page of two), the item's row, the key's job of another request.
    const prepared: MaskedEnqueued[] = [];
    for (const [patch, anchors] of [
        [{}, [person(x)]],
        [{ page: { sourceDoc: DOC_OPEN, pageNumber: 1, version: { id: VERSION_OPEN, pages: '1-2' } } }, [person(hex(8))]],
        [{ item: { source: 'drive', externalId: 'item-held' } }, [person(hex(8))]],
        [{ idempotencyKeyDigest: reused }, [person(hex(8))]],
    ] as const) {
        const answer = await enqueueMaskedIngest(s.db, enqueued(w, sealedFor(anchors), { actor: subject, ...patch }));
        assert.equal(answer.ok, true, JSON.stringify(patch));
        prepared.push(answer);
    }
    const reusedJob = (prepared[3] as { readonly named?: { readonly jobId: string } }).named?.jobId;
    const read: Record<string, unknown> = {};
    const plans: Record<string, { readonly sent: Plan; readonly forced: Plan }> = {};
    const raising: Record<string, string[]> = {};
    let label = '';
    let form = '';
    const forced = sending(async (text, params) => {
        raising[form] ??= Object.keys(raisesHeld(text).ctes);
        const names = raising[form] as string[];
        const statement = bound(forcing(text, names), params);
        plans[form] ??= { sent: await explained(bound(text, params)), forced: await explained(statement) };
        const rows = await s.db.execute(statement) as unknown as Array<Record<string, unknown>>;
        read[label] = Object.fromEntries(names.map((name) => [name, rows[0]?.[name] ?? null]));
        return rows;
    });
    const other = `${x}${createHash('sha256').update('another canonical').digest('hex').slice(16)}`;
    /** x under another commitment, and two new identities, sealed under `epoch`. */
    const colliding = (epoch: number) => {
        const sealed = sealedFor([person(x), person(hex(8)), person(hex(8))], { epoch, fingerprint: 'e'.repeat(64) });
        return { ...sealed, identities: sealed.identities.map((one) => (one.id === x ? { ...one, commitment: other } : one)) };
    };
    // The Space's epoch moved since the material was sealed, under 0, past a byte.
    await s.sql`UPDATE core.clusters SET current_epoch = 300 WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const before = [await identitiesOf(w), await jobsOf(w), await namespacesOf(w)];
    const gone = {
        'a session': { kind: 'subject', subject: w.owner, session: { tokenHash: bearerSecretHash('gbs_gone'), thumbprint: 'B'.repeat(43), at: AT.getTime() } },
        'a key': { kind: 'api_key', proof: { tokenHash: 'A'.repeat(43), thumbprint: 'B'.repeat(43), at: AT.getTime() }, appId: 'app', owner: { kind: 'app', id: 'app' } },
    } as unknown as Record<string, MaskedEnqueue['actor']>;
    const answers: Record<string, unknown> = {};
    for (const [name, patch] of Object.entries(FORMS)) {
        for (const [credential, actor] of Object.entries(gone)) {
            form = name;
            label = `${name}, ${credential} that stopped holding`;
            answers[label] = await enqueueMaskedIngest(forced, enqueued(w, colliding(0), { actor, idempotencyKeyDigest: reused, ...patch }));
        }
    }
    const nothing = [await identitiesOf(w), await jobsOf(w), await namespacesOf(w)];
    // The controls: the subject that holds, one raise due at a time.
    form = 'a memory';
    label = 'the subject, a stale epoch';
    answers[label] = await enqueueMaskedIngest(forced, enqueued(w, sealedFor([person(hex(8))]), { actor: subject }));
    label = 'the subject, a collision';
    answers[label] = await enqueueMaskedIngest(forced, enqueued(w, colliding(300), { actor: subject }));
    label = 'the subject, the key another request\'s';
    answers[label] = await enqueueMaskedIngest(forced, enqueued(w, sealedFor([person(hex(8))], { epoch: 300, fingerprint: 'e'.repeat(64) }), { actor: subject, idempotencyKeyDigest: reused }));
    label = 'the subject, none due';
    answers[label] = (await enqueueMaskedIngest(forced, enqueued(w, sealedFor([person(hex(8))], { epoch: 300 }), { actor: subject }))).ok;
    form = 'a page sent alone';
    label = 'the subject, a page alone while the version is open';
    answers[label] = await enqueueMaskedIngest(forced, enqueued(w, sealedFor([person(hex(8))], { epoch: 300 }), { actor: subject, ...FORMS[form] }));
    const refused = (refusal: string) => ({ ok: false, refusal });
    const empty = (names: readonly string[]) => Object.fromEntries(names.map((name) => [name, null]));
    const expected: Record<string, unknown> = {};
    const expectedRead: Record<string, unknown> = {};
    for (const name of Object.keys(FORMS)) {
        for (const [credential, refusal] of [['a session', 'no_live_session'], ['a key', 'no_live_key']]) {
            expected[`${name}, ${credential} that stopped holding`] = refused(refusal as string);
            expectedRead[`${name}, ${credential} that stopped holding`] = empty(RAISING_TODAY[name] as readonly string[]);
        }
    }
    assert.deepEqual(answers, {
        ...expected,
        'the subject, a stale epoch': { ok: false, refusal: 'stale_epoch', currentEpoch: 300 },
        'the subject, a collision': refused('entity_collision'),
        'the subject, the key another request\'s': { ...refused('idempotency_key_reused'), jobId: reusedJob },
        'the subject, none due': true,
        'the subject, a page alone while the version is open': { ok: false, refusal: 'version_open', openVersion: VERSION_OPEN },
    });
    // The control's write of no source received into its memory's document of one page, its id the core's, minted at that receipt.
    const received = (read['the subject, none due'] as { readonly document_row?: ReadonlyArray<{ readonly document_id?: string; readonly source_doc?: string }> }).document_row?.[0];
    const minted = received?.document_id;
    assert.match(String(minted), /^doc_[a-f0-9]{32}$/);
    assert.match(String(received?.source_doc), /^mem_[0-9a-f]{32}$/);
    assert.deepEqual(read, {
        ...expectedRead,
        'the subject, none due': { epoch_ok: [{ ok: true }], guard: [{ ok: true }], mem_row: [{ admitted_order: 1 }],
            document_row: [{ document_id: minted, admitted_order: 1, source_doc: received?.source_doc, copied: false }],
            placed: [{ ord: 1, document_id: minted, admitted_order: 1, version: 1, version_order: 1, completes: true, copied: false }],
            replace_decided: [{ ord: 1, document_id: null, version: null, bound: false }] },
    }, 'what each CTE held, read on its own: nothing without a credential; the subject\'s row each, none due (the control); a raise before any read');
    assert.deepEqual(nothing, before, 'nothing written without a credential');
    // The plan forced, as the server shows it, each form: each CTE that raises read by a subplan of the main query's own, which scans it
    // alone, never beside actor; the statement as it is sent reads mem_row so alone, in `late` (which the forced run shows safe), the rest
    // through job_row, beside actor.
    const alone = (plan: Plan, names: readonly string[]) => names.filter((name) => mainSubplans(plan).some((scans) => scans.length === 1 && scans[0] === name));
    assert.deepEqual(Object.fromEntries(Object.entries(plans).map(([name, { sent, forced: f }]) => [name, [alone(f, raising[name] as string[]), alone(sent, raising[name] as string[])]])),
        Object.fromEntries(Object.keys(FORMS).map((name) => [name, [RAISING_TODAY[name], ['mem_row']]])));
    t.diagnostic(JSON.stringify(Object.fromEntries(Object.entries(plans).map(([name, { sent, forced: f }]) => [name, { forced: mainSubplans(f), sent: mainSubplans(sent) }]))));
});

// ------------------------------------------------------------------------------------------------ the erasure

async function counts(q: postgres.Sql | postgres.TransactionSql, projectId: string) {
    const count = async (table: string) => Number((await q.unsafe(`SELECT count(*)::int AS n FROM core.${table} WHERE project_id = $1`, [projectId]))[0]!.n);
    return { identities: await count('entity_identity'), values: await count('entity_values'), namespaces: await count('tier3_namespaces'), pieces: await count('family_tier3_dictionaries') };
}

/** A family written by hand in a transaction of the erasure's, in `clusterId`: an identity, its value, a namespace and a piece. */
async function familyInSql(q: postgres.TransactionSql, projectId: string, clusterId: string, id: string, ns: string) {
    await q`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, 'name', 'PERSON', ${commitmentOf(id)}) ON CONFLICT DO NOTHING`;
    await q`INSERT INTO core.entity_values (project_id, cluster_id, entity_id, ciphertext) VALUES (${projectId}, ${clusterId}, ${id}, ${Buffer.from(blobUnder(0))})`;
    await q`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${projectId}, ${ns}, 'family', ${clusterId}, ${'e'.repeat(32)}, '{}')`;
    await q`INSERT INTO core.family_tier3_dictionaries (project_id, ns, piece, piece_count, cluster_id, memory_id, ciphertext) VALUES (${projectId}, ${ns}, 1, 1, ${clusterId}, ${'e'.repeat(32)}, ${Buffer.from(blobUnder(0))})`;
}

/** Rolls a transaction back once its body has run, carrying its value out. */
async function rolledBack<T>(body: (q: postgres.TransactionSql) => Promise<T>): Promise<T> {
    let value!: T;
    await s.sql.begin(async (q) => { value = await body(q); throw new RolledBack(); }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    return value;
}

/** How many times a write's statement, run, ran each of its scans of the jobs for what waits for a version, the pages failed beside one refused last; null where its plan has none. */
async function jobsRead(input: MaskedEnqueue): Promise<readonly [waiting: number | null, failed: number | null]> {
    type Ran = { readonly 'Relation Name'?: string; readonly Alias?: string; readonly 'Actual Loops': number; readonly Plans?: readonly Ran[] };
    // By the name the statement gives a scan, which the plan numbers where another part of it has the same.
    const loops = new Map<string, number>();
    const walk = (node: Ran): void => {
        const name = String(node.Alias).replace(/_\d+$/u, '');
        if (node['Relation Name'] === 'ingest_jobs') loops.set(name, (loops.get(name) ?? 0) + node['Actual Loops']);
        for (const child of node.Plans ?? []) walk(child);
    };
    // The statement explained as it runs, its rows written; its answer, which the plan is in the place of, left by the throw.
    await assert.rejects(enqueueMaskedIngest(sending(async (text, params) => {
        const [row] = await s.db.execute(sql`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${bound(text, params)}`) as unknown as Array<{ 'QUERY PLAN': Array<{ Plan: Ran }> }>;
        walk(row!['QUERY PLAN'][0]!.Plan);
        throw new RolledBack();
    }), input));
    assert.ok(loops.size > 0, 'the control: a plan, and the jobs in it');
    return [loops.get('h') ?? null, loops.get('e') ?? null];
}

// @lesson -- the receipt is on the path of every write: what waits for a document's version is asked where one is open, and the pages failed where one
// refused is met. Red with the first asked of every page (maskedIngest.ts, doc_seen): a read of the jobs more for each one that finds its document there.
test('a write reads what waits for its document\'s version where one is open alone: of a page sent alone and of a version\'s first page, run, its scan of the jobs never runs; a memory\'s has none', WAITS, async () => {
    const w = await world();
    const of = (patch: Partial<MaskedEnqueue>) => enqueued(w, sealedFor([]), patch);
    const page = (pageNumber: number, version: { readonly id: string; readonly pages: string } | null = null) => of({ page: { sourceDoc: DOC_OPEN, pageNumber, version } });
    const memory = of({});
    for (const first of [memory, page(1)]) assert.ok((await enqueueMaskedIngest(s.db, first)).ok);
    const version = { id: VERSION_OPEN, pages: '1-3' };
    assert.deepEqual(await jobsRead(of({ memoryId: memory.memoryId })), [null, null], 'a memory written again');
    assert.deepEqual([await jobsRead(page(2)), await jobsRead(page(1, version))], [[0, 0], [0, 0]], 'no version open');
    assert.deepEqual(await jobsRead(page(2, version)), [1, 0], 'a version open, a page held for it');
    const refused = await s.sql`UPDATE core.ingest_jobs SET state = 'refused', outcome = ${s.sql.json({ reason: 'masked_before_an_erasure' })}, finished_at = ${AT}, request = NULL,
        type_map = NULL, tier3_ns = NULL, sealed = NULL WHERE project_id = ${w.projectId} AND kind = 'page' AND state = 'held' AND document_version =
        (SELECT d.received_version FROM core.documents AS d WHERE d.project_id = ${w.projectId} AND d.source_doc = ${DOC_OPEN})`;
    assert.equal(refused.count, 2, 'the control: its two pages refused');
    assert.deepEqual(await jobsRead(page(3, version)), [1, 1], 'a version open, its pages refused');
});

test('the erasure: a project\'s delete takes the four tables through their keys, and leaves another project\'s; seen red with each key dropped', WAITS, async () => {
    const w = await world();
    const v = await world();
    const erased = (q: postgres.TransactionSql) => q`DELETE FROM core.projects WHERE project_id = ${w.projectId}`;
    const arrange = async (q: postgres.TransactionSql) => {
        await familyInSql(q, w.projectId, w.clusterId, 'a'.repeat(16), 'a'.repeat(16));
        await familyInSql(q, v.projectId, v.clusterId, 'a'.repeat(16), 'a'.repeat(16));
    };
    const whole = await rolledBack(async (q) => {
        await arrange(q);
        const before = await counts(q, w.projectId);
        await erased(q);
        return { before, after: await counts(q, w.projectId), other: await counts(q, v.projectId) };
    });
    const one = { identities: 1, values: 1, namespaces: 1, pieces: 1 };
    const none = { identities: 0, values: 0, namespaces: 0, pieces: 0 };
    assert.deepEqual(whole, { before: one, after: none, other: one });
    // Seen red, each with its key dropped and the rest in force.
    const cut = async (table: string, constraint: string) => rolledBack(async (q) => {
        await q.unsafe(`ALTER TABLE core.${table} DROP CONSTRAINT ${constraint}`);
        await arrange(q);
        await erased(q);
        return counts(q, w.projectId);
    });
    assert.equal((await cut('entity_identity', 'entity_identity_project_fk')).identities, 1, 'an identity outlives its project with no key');
    assert.equal((await cut('tier3_namespaces', 'tier3_namespaces_project_fk')).namespaces, 0, 'a namespace goes with its Space too, whose project goes');
});

test('the erasure of a Space takes its values, its namespaces and their pieces, and spares the identities and the other Space\'s; seen red with its key dropped', WAITS, async () => {
    const w = await world();
    const arrange = async (q: postgres.TransactionSql) => {
        await familyInSql(q, w.projectId, w.clusterId, 'b'.repeat(16), 'b'.repeat(16));
        await familyInSql(q, w.projectId, w.other, 'b'.repeat(16), 'c'.repeat(16));
    };
    const space = (q: postgres.TransactionSql) => q`DELETE FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId}`;
    const whole = await rolledBack(async (q) => {
        await arrange(q);
        await space(q);
        return counts(q, w.projectId);
    });
    assert.deepEqual(whole, { identities: 1, values: 1, namespaces: 1, pieces: 1 }, 'the other Space\'s, and the identity, which is the project\'s');
    const cut = await rolledBack(async (q) => {
        await q`ALTER TABLE core.entity_values DROP CONSTRAINT entity_values_cluster_fk`;
        await arrange(q);
        await space(q);
        return counts(q, w.projectId);
    });
    assert.equal(cut.values, 2, 'a value outlives its Space with no key');
});

// ------------------------------------------------------------------------------------------------ the invariant, last

/**
 * Every Tier 1 and 2 tag a row of the stages' stores names with no value in its Space, in the suite's database, by its store: a passage's
 * tags, a brief's (core.documents.tags), a record's, and its participants', each a tag its texts or its rows name (the CHECKs
 * *_tags_hold_chk): what a stage stored that no registry it saved holds, which a reader would see unrevealed.
 */
const withoutValue = (q: postgres.Sql | postgres.TransactionSql) => q<Array<{ store: string; project_id: string; tag: string }>>`
    WITH named AS (
        SELECT 'passages' AS store, d.project_id, d.cluster_id, t.tag FROM core.passages p
            JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id CROSS JOIN LATERAL pg_catalog.unnest(p.tags) AS t(tag)
        UNION ALL SELECT 'documents', d.project_id, d.cluster_id, t.tag FROM core.documents d CROSS JOIN LATERAL pg_catalog.unnest(d.tags) AS t(tag)
        UNION ALL SELECT 'memories', m.project_id, m.cluster_id, t.tag FROM core.memories m CROSS JOIN LATERAL pg_catalog.unnest(m.tags) AS t(tag)
        UNION ALL SELECT 'record_participants', r.project_id, r.cluster_id, r.participant FROM core.record_participants r
    )
    SELECT DISTINCT n.store, n.project_id, n.tag FROM named n
    WHERE n.tag ~ '^\\[[A-Z]+_[0-9a-f]{16}\\]$' AND NOT EXISTS (
        SELECT 1 FROM core.entity_values v WHERE v.project_id = n.project_id AND v.cluster_id = n.cluster_id AND v.entity_id = pg_catalog.substring(n.tag, '_([0-9a-f]{16})\\]$'))
    ORDER BY 1, 2, 3`;

// The registry's invariant on what the stages store: every Tier 1 and 2 tag a stored row names has its value in the row's Space --
// saved with the page that masked it (saveRegistry), or with the derived write that named it (saveDerivedWrite) --, so that a reader
// shown the row reveals it. Read over every row of the suite's database at its end, after a version through its three stages, with
// its positive control, a value taken away seen in each store that names it. @lesson -- red with the registry's values unsaved
// (registryWrite.ts, its INSERT of a write's values made to insert none): every tag of the version's rows with no value.
test('the invariant, at the end of the suite: every Tier 1 and 2 tag a row of the stages names has its value in its Space -- a passage\'s, a brief\'s, a record\'s, a participant\'s --; a tag without one is seen', WAITS, async () => {
    const w = await stageWorld(s);
    const [her, firmOf] = [person('9c'.repeat(8)), firm('7d'.repeat(8))];
    const doubles = laterDoubles([her]);
    const written = await receive(s, w, { content: `TEST ${her} signed the lease of the depot for ${firmOf}.` });
    const three = await throughStages(s, w, written, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed', 'the control: the version through its third stage');
    const [stored] = await s.sql<Array<{ passages: number; briefs: number; records: number; participants: number }>>`SELECT
        (SELECT count(*)::int FROM core.passages WHERE project_id = ${w.projectId} AND pg_catalog.cardinality(tags) > 0) AS passages,
        (SELECT count(*)::int FROM core.documents WHERE project_id = ${w.projectId} AND brief IS NOT NULL AND pg_catalog.cardinality(tags) > 0) AS briefs,
        (SELECT count(*)::int FROM core.memories WHERE project_id = ${w.projectId} AND pg_catalog.cardinality(tags) > 0) AS records,
        (SELECT count(*)::int FROM core.record_participants WHERE project_id = ${w.projectId}) AS participants`;
    assert.ok(Object.values(stored!).every((n) => n > 0), `the suite left a row of each store that names a tag: ${JSON.stringify(stored)}`);
    assert.deepEqual([...await withoutValue(s.sql)], []);
    // The positive control: her value taken away, in a transaction rolled back, seen in every store that names her.
    const seen = await rolledBack(async (q) => {
        await q`DELETE FROM core.entity_values WHERE project_id = ${w.projectId} AND cluster_id = ${w.clusterId} AND entity_id = ${'9c'.repeat(8)}`;
        return (await withoutValue(q)).map((row) => [row.store, row.tag]);
    });
    assert.deepEqual(seen, [['documents', her], ['memories', her], ['passages', her], ['record_participants', her]], 'the same read sees a value taken away');
});

// @lesson -- red with a name a fact keeps of the registry's left unread (maskedIngest.ts, claimPart's guard and job_row's type map): a kept
// name the registry holds not, or holds of another class, written; or the job's map without it, which its first stage reads its anchors by.
test('a name a write keeps of the registry\'s is held to it in the statement: one the registry holds not, or holds of another class, refused as a collision, nothing written; one it holds, in its job\'s map beside the identities it proposes, under the registry\'s type whatever its own', WAITS, async () => {
    const w = await world();
    const known = hex(8);
    assert.equal((await enqueueMaskedIngest(s.db, enqueued(w, sealedFor([person(known)])))).ok, true);
    const before = [await identitiesOf(w), await jobsOf(w), await namespacesOf(w)];
    const keeping = (kept: SealedMaterial['kept']) => enqueued(w, { ...sealedFor([person(hex(8))]), kept });
    assert.deepEqual(await enqueueMaskedIngest(s.db, keeping([{ id: hex(8), type: 'PERSON' }])), { ok: false, refusal: 'entity_collision' }, 'one the registry holds not');
    assert.deepEqual(await enqueueMaskedIngest(s.db, keeping([{ id: known, type: 'EMAIL' }])), { ok: false, refusal: 'entity_collision' }, 'one of another class');
    assert.deepEqual([await identitiesOf(w), await jobsOf(w), await namespacesOf(w)], before, 'nothing written');
    // One its source wrote before a context gave its type (registryWrite.ts, promotion) stands under another of the names'.
    for (const type of ['PERSON', 'LOCATION'] as const) {
        const input = keeping([{ id: known, type }]);
        assert.equal((await enqueueMaskedIngest(s.db, input)).ok, true);
        const proposed = input.sealed.identities[0]!.id;
        assert.deepEqual((await jobOf(input.jobId))!.type_map, { [known]: 'PERSON', [proposed]: 'PERSON' }, 'the kept name beside the one it proposes, no other');
    }
});

// ------------------------------------------------------------------------------------------------ the replacement

/** A write's first stage, run to its commit, what makes its version the one a reader sees; its brief's job claimed and left, no stage of it run here. */
async function firstStaged(w: StageWorld, written: Pick<Received, 'documentId' | 'version'>): Promise<void> {
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 1 });
    await claimed(s, [stageJob(written, 2)]);
}

/** A write admitted through the statement, as `receive` takes it, its document and version as its answer names them. */
async function receivedOf(w: StageWorld, write: StageWrite) {
    const written = await admitted(s, w, write);
    assert.ok(written.answer.ok && written.answer.named.enqueued, JSON.stringify(written.answer));
    return { ...written, named: written.answer.named, documentId: written.answer.named.documentId!, version: written.answer.named.version! };
}

/** The replacement a document's row holds, and one a job keeps, by their columns. */
const onDocument = async (documentId: string) => ({ ...(await s.sql`SELECT replaces_document AS document, replaces_version AS version, replaces_because AS because
    FROM core.documents WHERE document_id = ${documentId}`)[0] });
const onJob = async (jobId: string) => ({ ...(await s.sql`SELECT replaces_document AS document, replaces_version AS version, replaces_because AS because
    FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0] });
const NONE = { document: null, version: null, because: null };
/** A document's change row as its binding left it: the memory it names, the changes it folded and every memory it replaced. */
const onChange = async (documentId: string) => ({ ...(await s.sql`SELECT replaces_document AS document, changes, replaced_ever AS ever
    FROM core.document_changes WHERE document_id = ${documentId}`)[0] });

/** Whether the replacement a document's row holds names a version a reader sees: the memory it names, there at the version it names. */
async function names(documentId: string): Promise<boolean> {
    const [row] = await s.sql<{ held: boolean }[]>`SELECT EXISTS (SELECT 1 FROM core.documents d JOIN core.documents r ON r.project_id = d.project_id
        AND r.document_id = d.replaces_document AND r.version = d.replaces_version WHERE d.document_id = ${documentId}) AS held`;
    return row!.held;
}

// @lesson -- red without the replaced memory's read in the write's second statement (maskedIngest.ts, replacedPart), its binding kept on
// the job (job_row) or the first stage's copy of it (stageOne.ts, compose; documentStages.ts, transitionToFirst): the write is received,
// and its job and its document name nothing; red with a version that names none leaving the one before's.
test('a memory that replaces another: bound at the version its writer reads at the write, kept on its job, copied onto its document by its first stage and not before, and cleared by its next version that names none', WAITS, async () => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: 'TEST The lease ends in May.' });
    await firstStaged(w, replaced);
    const replacing = await receivedOf(w, { content: 'TEST The lease ends in June.', replaces: { document: replaced.documentId, because: 'changed' } });
    assert.equal(replacing.named.replacement, 'bound');
    assert.deepEqual(await onJob(replacing.jobId), { document: replaced.documentId, version: 1, because: 'changed' });
    assert.deepEqual(await onDocument(replacing.documentId), NONE, 'nothing on its document before its first stage');
    await firstStaged(w, replacing);
    assert.deepEqual(await onDocument(replacing.documentId), { document: replaced.documentId, version: 1, because: 'changed' });
    assert.equal(await names(replacing.documentId), true);
    const again = await receive(s, w, { memoryId: replacing.memoryId, content: 'TEST The lease ends in June, as signed.' });
    await firstStaged(w, again);
    assert.deepEqual(await onDocument(replacing.documentId), NONE, 'its next version, naming none, clears it');
});

// @lesson -- red without each of the binding's refusals (maskedIngest.ts, replace_decided): a PDF's document, the write's own memory or a
// version moved since the caller read it is bound and the write received; red with the memory id's refusal after the replacement's.
test('a replacement refused, nothing written: of a document that is no memory, of the write\'s own memory, of a version that is not the one visible; a memory id another writer holds refused as taken first', WAITS, async () => {
    const w = await stageWorld(s);
    const page = await receive(s, w, { content: 'TEST Page one of the lease.', page: { sourceDoc: `pdf_${hex(8)}`, number: 1 } });
    await firstStaged(w, page);
    const memory = await receive(s, w, { content: 'TEST The lease ends in May.' });
    await firstStaged(w, memory);
    const key = await stageKey(s, w);
    const theirs = await receive(s, w, { content: 'TEST The app keeps the lease.', key });
    const answered = async (write: StageWrite) => {
        const { answer, jobId } = await admitted(s, w, write);
        return [answer, (await s.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${jobId}`).length];
    };
    assert.deepEqual({
        'a document': await answered({ content: 'TEST The lease, read again.', replaces: { document: page.documentId, because: 'wrong' } }),
        'itself': await answered({ memoryId: memory.memoryId, content: 'TEST The lease ends in June.', replaces: { document: memory.documentId, because: 'changed' } }),
        'a version not visible': await answered({ content: 'TEST The lease ends in June.', replaces: { document: memory.documentId, because: 'changed', version: 2 } }),
        'a memory id taken': await answered({ memoryId: theirs.memoryId, content: 'TEST The lease ends in June.', replaces: { document: memory.documentId, because: 'changed', version: 2 } }),
    }, {
        'a document': [{ ok: false, refusal: 'replaces_not_a_memory' }, 0],
        'itself': [{ ok: false, refusal: 'replaces_itself' }, 0],
        'a version not visible': [{ ok: false, refusal: 'replaces_version_moved' }, 0],
        'a memory id taken': [{ ok: false, refusal: 'memory_id_taken' }, 0],
    });
    // The control: the version visible named, bound.
    const named = await receivedOf(w, { content: 'TEST The lease ends in June.', replaces: { document: memory.documentId, because: 'changed', version: 1 } });
    assert.equal(named.named.replacement, 'bound');
});

// @lesson -- red with the replaced memory read under no rule, or in other Spaces than its gate admitted (storeReads.ts, replacedDocuments;
// maskedIngest.ts, replacedIn), or a refusal of a memory its writer may not read: another writer's memory is bound, or answered otherwise.
test('the same answer for a memory none holds and one its writer may not read -- not bound, or with a version named refused alike --; the writer\'s own memory of a Space its gate did not admit and one no first stage made visible alike; bound in a Space it admitted', WAITS, async () => {
    const w = await stageWorld(s);
    const rows = searchWorld(s);
    await rows.space(w.projectId, 'other');
    await rows.member(w.projectId, 'other', w.writer);
    const key = await stageKey(s, w);
    const hidden = await receive(s, w, { content: 'TEST The app\'s note on the lease.', key });
    await firstStaged(w, hidden);
    const elsewhere = await receive(s, { ...w, clusterId: 'other' }, { content: 'TEST The lease of the other Space ends in May.' });
    await firstStaged({ ...w, clusterId: 'other' }, elsewhere);
    const unstaged = await receive(s, w, { content: 'TEST The lease ends in July.' });
    const answered = async (document: string, version?: number) => {
        const { answer } = await admitted(s, w, { content: 'TEST The lease ends in June.', replaces: { document, because: 'wrong', ...(version === undefined ? {} : { version }) } });
        return answer.ok ? { ok: true, replacement: answer.named.replacement, state: answer.named.state } : answer;
    };
    const none = `doc_${hex(16)}`;
    const unbound = { ok: true, replacement: 'unbound', state: 'queued' };
    const moved = { ok: false, refusal: 'replaces_version_moved' };
    assert.deepEqual({
        none: [await answered(none), await answered(none, 1)],
        'another writer\'s': [await answered(hidden.documentId), await answered(hidden.documentId, 1)],
        'of another Space': [await answered(elsewhere.documentId), await answered(elsewhere.documentId, 1)],
        'of no version seen': [await answered(unstaged.documentId), await answered(unstaged.documentId, 1)],
    }, { none: [unbound, moved], 'another writer\'s': [unbound, moved], 'of another Space': [unbound, moved], 'of no version seen': [unbound, moved] });
    // The writer's own memory of another Space, where its gate admitted that Space too: bound, at the version named or none.
    const admitting = async (version?: number) => {
        const { answer } = await admitted(s, w, { content: 'TEST The lease of the other Space ends in June.', replacedIn: [w.clusterId, 'other'],
            replaces: { document: elsewhere.documentId, because: 'changed', ...(version === undefined ? {} : { version }) } });
        return answer.ok ? answer.named.replacement : answer;
    };
    assert.deepEqual([await admitting(), await admitting(1), await admitting(2)], ['bound', 'bound', moved]);
    // The control: the key's own memory, read under its reader in its own Space, bound.
    const own = await receivedOf(w, { content: 'TEST The app\'s note, changed.', key, replaces: { document: hidden.documentId, because: 'changed' },
        reader: delegatedNamespace({ kind: 'app', id: key.appId }, { spaceIds: [w.clusterId], readSpaceIds: [], readClear: 'forbidden' }) });
    assert.equal(own.named.replacement, 'bound');
});

// @lesson -- red with the version bound taken from the caller rather than from the read (maskedIngest.ts, replace_decided), or a request asked
// again decided again: a rewrite committed between the caller's read and its write is not the version bound, or the same request refused;
// red with the first stage copying another version or reason than its job keeps (documentStages.ts, readStageOneSource, transitionToFirst).
test('a rewrite committed between the caller\'s read and its write is replaced unseen where the write names no version, the version bound and why copied onto its document by its first stage, and refused where it names the one read; asked again, the first answer', WAITS, async () => {
    const w = await stageWorld(s);
    const memory = await receive(s, w, { content: 'TEST The lease ends in May.' });
    await firstStaged(w, memory);
    const asked = hex(32);
    const first = await receivedOf(w, { keyDigest: asked, content: 'TEST The lease ends in June.', replaces: { document: memory.documentId, because: 'changed', version: 1 } });
    await claimed(s, [stageJob(first, 1)]);
    const rewrite = await receive(s, w, { memoryId: memory.memoryId, content: 'TEST The lease ends in May, as signed.' });
    await firstStaged(w, rewrite);
    const unseen = await receivedOf(w, { content: 'TEST The lease ends in July.', replaces: { document: memory.documentId, because: 'wrong' } });
    assert.deepEqual([unseen.named.replacement, await onJob(unseen.jobId)], ['bound', { document: memory.documentId, version: 2, because: 'wrong' }]);
    await firstStaged(w, unseen);
    assert.deepEqual(await onDocument(unseen.documentId), { document: memory.documentId, version: 2, because: 'wrong' }, 'its job\'s, on its document');
    const named = await admitted(s, w, { content: 'TEST The lease ends in July.', replaces: { document: memory.documentId, because: 'changed', version: 1 } });
    assert.deepEqual(named.answer, { ok: false, refusal: 'replaces_version_moved' });
    // The first request asked again under its key, its version gone since: its job, bound as it was, nothing decided again.
    const again = await admitted(s, w, { keyDigest: asked, content: 'TEST The lease ends in June.', replaces: { document: memory.documentId, because: 'changed', version: 1 } });
    assert.ok(again.answer.ok && !again.answer.named.enqueued, JSON.stringify(again.answer));
    assert.deepEqual([again.answer.named.jobId, again.answer.named.replacement], [first.jobId, 'bound']);
});

// @lesson -- red with the binding kept where the write does not hold (maskedIngest.ts, job_row, o.holds): a write its document overtook, which
// writes nothing, bound the memory it named.
test('a write its document overtook binds nothing: not bound, its reason kept, so that asked again it says so', WAITS, async () => {
    const w = await stageWorld(s);
    const memory = await receive(s, w, { content: 'TEST The lease ends in May.' });
    await firstStaged(w, memory);
    const ticket = await receiptTicketOf(s.db);
    const later = await receive(s, w, { content: 'TEST The deposit is paid.' });
    await receive(s, w, { memoryId: later.memoryId, content: 'TEST The deposit is paid in full.' });
    const overtaken = await admitted(s, w, { memoryId: later.memoryId, ticket, content: 'TEST The deposit is due.', replaces: { document: memory.documentId, because: 'wrong' } });
    assert.ok(overtaken.answer.ok && overtaken.answer.named.version === 0, JSON.stringify(overtaken.answer));
    assert.deepEqual([overtaken.answer.named.replacement, await onJob(overtaken.jobId)], ['unbound', { document: null, version: null, because: 'wrong' }]);
});

// @lesson -- red with a deletion that leaves what names the memory it takes replaced (storeErasure.ts, heldWithBinders' binders and the jobs
// that bound it, bindingsTaken): the replacing document still named it, or a job, asked again `bound`, the one whose document's next version
// named none among them; red with its reason cleared with it, asked again saying nothing of a replacement. A new version of the memory keeps it.
test('a replacement ends with the replaced memory\'s deletion: its document and every job that bound it name it no more, the reason kept, so that asked again it answers unbound; the memory\'s new version, or a new memory under its id, names no version a reader sees', WAITS, async () => {
    const w = await stageWorld(s);
    const replacedBy = async (content: string) => {
        const replaced = await receive(s, w, { content });
        await firstStaged(w, replaced);
        const write = { keyDigest: hex(32), content: `${content} No longer.`, replaces: { document: replaced.documentId, because: 'changed' as const } };
        const replacing = await receivedOf(w, write);
        await firstStaged(w, replacing);
        assert.equal(await names(replacing.documentId), true, 'the control: it names a version a reader sees');
        return { replaced, replacing, write };
    };
    const askedAgain = async ({ write }: { readonly write: StageWrite }) => {
        const { answer } = await admitted(s, w, write);
        assert.ok(answer.ok && !answer.named.enqueued, JSON.stringify(answer));
        return answer.named.replacement;
    };
    const bound = { because: 'changed' };
    const versioned = await replacedBy('TEST The lease ends in May.');
    await firstStaged(w, await receive(s, w, { memoryId: versioned.replaced.memoryId, content: 'TEST The lease ends in May, as signed.' }));
    const deleted = await replacedBy('TEST The deposit is due in May.');
    // Its job alone names it: the replacing memory's next version named none.
    const moved = await replacedBy('TEST The boat is moored at the south berth.');
    await firstStaged(w, await receive(s, w, { memoryId: moved.replacing.memoryId, content: 'TEST The boat is moored at the north berth.' }));
    assert.deepEqual([await onDocument(moved.replacing.documentId), await onJob(moved.replacing.jobId)], [NONE, { document: moved.replaced.documentId, version: 1, ...bound }],
        'the control: its document names none, its first job the memory');
    const anew = await replacedBy('TEST The keys are with the porter.');
    for (const gone of [deleted, moved, anew]) assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: gone.replaced.documentId }), { erased: true });
    const again = await receive(s, w, { memoryId: anew.replaced.memoryId, content: 'TEST The keys are with the porter.' });
    await firstStaged(w, again);
    assert.notEqual(again.documentId, anew.replaced.documentId, 'a new memory under the id is a new document');
    assert.deepEqual([await names(versioned.replacing.documentId), await onDocument(versioned.replacing.documentId), await askedAgain(versioned)],
        [false, { document: versioned.replaced.documentId, version: 1, ...bound }, 'bound'], 'its new version: the binding kept, naming no version a reader sees');
    for (const gone of [deleted, moved, anew]) {
        assert.deepEqual([await onDocument(gone.replacing.documentId), await onJob(gone.replacing.jobId), await askedAgain(gone)],
            [NONE, { document: null, version: null, ...bound }, 'unbound'], 'deleted: named nowhere, its reason kept');
    }
});

// @lesson -- red with a held page's request keeping the memory a deletion took (storeErasure.ts, bindingsTaken's request), or its job its binding:
// the write's body, held for its stage, still named the memory gone; red with its stage then publishing the binding.
test('a write held for its stage when the memory it replaces is deleted: its job and its request name it no more, its reason kept, and its stage, run after, publishes no replacement', WAITS, async () => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: 'TEST The gate code is 4512.' });
    await firstStaged(w, replaced);
    const replacing = await receivedOf(w, { content: 'TEST The gate code is 7781.', replaces: { document: replaced.documentId, because: 'changed' } });
    const requestOf = async () => (await s.sql<Array<{ request: Record<string, unknown> }>>`SELECT request FROM core.ingest_jobs WHERE job_id = ${replacing.jobId}`)[0]!.request;
    assert.deepEqual((await requestOf()).replaces, { document: replaced.documentId, because: 'changed' }, 'the control: its request names it while held');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId }), { erased: true });
    assert.deepEqual([await onJob(replacing.jobId), Object.keys(await requestOf()).includes('replaces')], [{ document: null, version: null, because: 'changed' }, false]);
    await firstStaged(w, replacing);
    assert.deepEqual(await onDocument(replacing.documentId), NONE, 'its stage publishes none');
});

// @lesson -- red with a first stage that takes its pages bound or not as it read them (documentStages.ts, takePages' binding): read before the
// memory its write replaces was deleted, it commits the binding the deletion cleared from its job.
test('a first stage that read its page bound, held at its vectors while the memory its write replaces is deleted: its transition finds the binding cleared, reads again, and its version replaces none', WAITS, async (t) => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: 'TEST The ferry leaves at nine.' });
    await firstStaged(w, replaced);
    const replacing = await receivedOf(w, { content: 'TEST The ferry leaves at ten.', replaces: { document: replaced.documentId, because: 'changed' } });
    const [job] = await claimed(s, [stageJob(replacing, 1)]);
    const vectors = embedder(t);
    const embedding = vectors.hold();
    const client = watched(s.db);
    const attempt = runStageOne(firstPorts(w, client.db, vectors), job!);
    await reachedBy(embedding.reached, attempt, 'its vectors\' call, after its read');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId }), { erased: true });
    embedding.release();
    assert.deepEqual(await attempt, { kind: 'committed', written: 1 });
    assert.deepEqual(client.ended, ['rolled back', 'committed'], 'its first transition found the binding cleared, and it read again');
    assert.deepEqual(await onDocument(replacing.documentId), NONE);
});

// A write that replaces a memory, made while that memory's deletion is in flight past the lock that takes the documents bound to it: the
// deletion held where it deletes the memory's row, a trigger of the lesson's waiting there (testing/held.ts, heldAt).

/** A memory staged and its deletion held as it deletes the memory's row, its lock taken and its bindings cleared: the memory and the deletion. */
async function deletionInFlight(t: TestContext, w: StageWorld, content: string) {
    const replaced = await receive(s, w, { content });
    await firstStaged(w, replaced);
    const letGo = await heldAt(t, s.sql, 'documents', 'DELETE', `OLD.document_id = '${replaced.documentId}'`, 'BEFORE');
    const deleting = eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId });
    deleting.catch(() => {});
    await lockWaits(t, s, 1, 'the deletion held as it deletes the memory', deleting);
    return { replaced, letGo, deleting, write: { keyDigest: hex(32), content: `${content} No longer.`, replaces: { document: replaced.documentId, because: 'changed' as const } } };
}

/** The same write asked again under its key: what its answer says of the replacement. */
async function askedAgain(w: StageWorld, write: StageWrite) {
    const { answer } = await admitted(s, w, write);
    assert.ok(answer.ok && !answer.named.enqueued, JSON.stringify(answer));
    return answer.named.replacement;
}

const UNBOUND = { document: null, version: null, because: 'changed' };

// @lesson -- red without the deletion's settling once it has committed (storeErasure.ts, bindingsSettled): a write that bound the memory while its
// deletion was in flight, past its lock, keeps the binding on its job and its request, and asked again answers bound.
test('a write that replaces a memory, committed while the memory\'s deletion is in flight past its lock: once the deletion commits, its job and its request name it no more, asked again it answers unbound, and its first stage publishes none', WAITS, async (t) => {
    const w = await stageWorld(s);
    const flight = await deletionInFlight(t, w, 'TEST The pier is closed.');
    const replacing = await receivedOf(w, flight.write);
    assert.deepEqual(await onJob(replacing.jobId), { document: flight.replaced.documentId, version: 1, because: 'changed' }, 'the control: bound, the deletion in flight');
    await flight.letGo();
    assert.deepEqual(await flight.deleting, { erased: true });
    const [{ request }] = await s.sql<Array<{ request: Record<string, unknown> }>>`SELECT request FROM core.ingest_jobs WHERE job_id = ${replacing.jobId}`;
    assert.deepEqual([await onJob(replacing.jobId), Object.keys(request).includes('replaces'), await askedAgain(w, flight.write)], [UNBOUND, false, 'unbound']);
    await firstStaged(w, replacing);
    assert.deepEqual(await onDocument(replacing.documentId), NONE);
});

// @lesson -- red without the deletion's settling once it has committed (storeErasure.ts, bindingsSettled; documentChanges.ts, unlinkedChanges): a write
// and its first stage, both committed while the memory's deletion was in flight past its lock, leave the binding on the replacing document, its job or its row.
test('a write that replaces a memory and its first stage, both committed while the memory\'s deletion is in flight past its lock: once the deletion commits, neither its document nor its job names it, and its change row moved', WAITS, async (t) => {
    const w = await stageWorld(s);
    const flight = await deletionInFlight(t, w, 'TEST The kiln is hot.');
    const replacing = await receivedOf(w, flight.write);
    await firstStaged(w, replacing);
    assert.deepEqual(await onDocument(replacing.documentId), { document: flight.replaced.documentId, version: 1, because: 'changed' }, 'the control: published, the deletion in flight');
    assert.deepEqual(await onChange(replacing.documentId), { document: flight.replaced.documentId, changes: 1, ever: [flight.replaced.documentId] }, 'the control: its row names it');
    await flight.letGo();
    assert.deepEqual(await flight.deleting, { erased: true });
    assert.deepEqual([await onDocument(replacing.documentId), await onJob(replacing.jobId), await askedAgain(w, flight.write)], [NONE, UNBOUND, 'unbound']);
    assert.deepEqual(await onChange(replacing.documentId), { document: null, changes: 2, ever: [flight.replaced.documentId] }, 'its row moved by the settling, the memory kept among those it replaced');
});

// @lesson -- red with a settling that reads the bindings on its own snapshot (storeErasure.ts, bindingsSettled, the rows' binding cleared as each
// stands after its wait): a first stage that held the replacing document when the deletion committed published the binding after the settling's read.
test('a first stage in flight, its transition holding the replacing document, when the memory\'s deletion commits: the deletion\'s settling waits for it, then clears the binding it committed', WAITS, async (t) => {
    const w = await stageWorld(s);
    const flight = await deletionInFlight(t, w, 'TEST The gate code is 4512.');
    const replacing = await receivedOf(w, flight.write);
    const [job] = await claimed(s, [stageJob(replacing, 1)]);
    // The stage held as it takes its pages, its transition done: the document's row its own, the binding written.
    const { relay, db } = await relayed(t, s, { holdingText: 'INSERT INTO core.received_pages' });
    relay.hold(true);
    const held = relay.nextHeld();
    const attempt = runStageOne(firstPorts(w, db, embedder()), job!);
    await reachedBy(held, attempt, 'its pages\' statement, after its transition');
    await flight.letGo();
    await lockWaits(t, s, 1, 'the settling waits on the document the stage holds', flight.deleting);
    relay.hold(false);
    relay.release();
    assert.deepEqual(await attempt, { kind: 'committed', written: 1 }, 'the control: the stage committed the version, its transition read before the deletion committed');
    assert.deepEqual(await flight.deleting, { erased: true });
    assert.deepEqual([await onDocument(replacing.documentId), await onJob(replacing.jobId)], [NONE, UNBOUND]);
});

// @lesson -- red with a first stage that publishes, or leaves on its job, a binding to a memory gone at its transition (documentStages.ts,
// transitionToFirst, finishPages), or a write asked again that answers bound by it (ingestJobs.ts, replacementOf): the write read the memory before
// its deletion committed and committed after the deletion's settling, which never saw it.
test('a write that read the memory it replaces before its deletion committed, and committed after the deletion and its settling: asked again it answers unbound, and its first stage publishes none and leaves its job naming none', WAITS, async (t) => {
    const w = await stageWorld(s);
    const replaced = await receive(s, w, { content: 'TEST The ferry leaves at nine.' });
    await firstStaged(w, replaced);
    // The write held once its statement has read the memory and written its job, until the deletion has committed and settled.
    const letGo = await heldAt(t, s.sql, 'ingest_jobs', 'INSERT', `NEW.replaces_document = '${replaced.documentId}'`);
    const write = { keyDigest: hex(32), content: 'TEST The ferry leaves at ten.', replaces: { document: replaced.documentId, because: 'changed' as const } };
    const writing = receivedOf(w, write);
    writing.catch(() => {});
    await lockWaits(t, s, 1, 'the write held after it read the memory', writing);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: replaced.documentId }), { erased: true });
    await letGo();
    const replacing = await writing;
    assert.deepEqual([replacing.named.replacement, await onJob(replacing.jobId)], ['bound', { document: replaced.documentId, version: 1, because: 'changed' }],
        'the control: bound at its write, which read the memory there');
    assert.equal(await askedAgain(w, write), 'unbound');
    await firstStaged(w, replacing);
    assert.deepEqual([await onDocument(replacing.documentId), await onJob(replacing.jobId)], [NONE, UNBOUND]);
});

// ------------------------------------------------------------------------------------------------ the mandate

/** Whether a document's row holds the mandate, and a job's. */
const mandateOn = async (documentId: string) => (await s.sql<Array<{ administered: boolean }>>`SELECT administered FROM core.documents WHERE document_id = ${documentId}`)[0]!.administered;
const mandateOfJob = async (jobId: string) => (await s.sql<Array<{ administered: boolean }>>`SELECT administered FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0]!.administered;

// @lesson -- red without the mandate kept on the write's job (maskedIngest.ts, job_row) or copied by its first stage (stageOne.ts, compose;
// documentStages.ts, transitionToFirst): an administrator's write and another's read alike; red with a key's job told it holds one keeping
// it, or a version carrying pages of a version of none holding one.
test('each document keeps whether its writes held the project\'s mandate: an administrator\'s write and its first stage, kept; another\'s, none; a key\'s never, whatever it is told; a version that carries a page of one of none, none', WAITS, async () => {
    const w = await stageWorld(s);
    const owner = await receive(s, w, { content: 'TEST The ferry runs at noon.', subject: w.owner, administered: true });
    assert.equal(await mandateOn(owner.documentId), false, 'none before its first stage');
    await firstStaged(w, owner);
    const member = await receive(s, w, { content: 'TEST The ferry runs at one.', administered: false });
    await firstStaged(w, member);
    const key = await stageKey(s, w);
    const keyed = await receive(s, w, { content: 'TEST The ferry runs at two.', key, administered: true });
    await firstStaged(w, keyed);
    assert.deepEqual([await mandateOfJob(owner.jobId), await mandateOfJob(member.jobId), await mandateOfJob(keyed.jobId)], [true, false, false]);
    assert.deepEqual([await mandateOn(owner.documentId), await mandateOn(member.documentId), await mandateOn(keyed.documentId)], [true, false, false]);
    // A document of two pages: its first version written under no mandate, its second a page alone written under one, which carries the
    // first page; then the document whole, both pages written under it.
    const sourceDoc = `pdf_${hex(8)}`;
    const first = await receive(s, w, { content: 'TEST Page one.', subject: w.owner, page: { sourceDoc, number: 1 } });
    await firstStaged(w, first);
    const second = await receive(s, w, { content: 'TEST Page two.', subject: w.owner, administered: true, page: { sourceDoc, number: 2 } });
    const [job] = await claimed(s, [stageJob(second, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: 2 });
    await claimed(s, [stageJob(second, 2)]);
    assert.equal(await mandateOn(second.documentId), false, 'a page of a version of none carried');
    const version = hex(16);
    const whole = [1, 2].map((number) => ({ content: `TEST Page ${number}, whole.`, subject: w.owner, administered: true, page: { sourceDoc, number, version, pages: '1-2' } }));
    await receive(s, w, whole[0]!);
    const last = await receive(s, w, whole[1]!);
    const [wholeJob] = await claimed(s, [stageJob(last, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), wholeJob!), { kind: 'committed', written: 2 });
    await claimed(s, [stageJob(last, 2)]);
    assert.equal(await mandateOn(last.documentId), true, 'every page written under it');
    const mixed = hex(16);
    await receive(s, w, { content: 'TEST Page 1, mixed.', subject: w.owner, administered: true, page: { sourceDoc, number: 1, version: mixed, pages: '1-2' } });
    const lastMixed = await receive(s, w, { content: 'TEST Page 2, mixed.', subject: w.owner, page: { sourceDoc, number: 2, version: mixed, pages: '1-2' } });
    const [mixedJob] = await claimed(s, [stageJob(lastMixed, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), mixedJob!), { kind: 'committed', written: 2 });
    await claimed(s, [stageJob(lastMixed, 2)]);
    assert.equal(await mandateOn(last.documentId), false, 'a version whole one of whose pages was written under none');
    // The page of none first and the latest page under the mandate: none still, every page read, never the latest alone.
    const reversed = hex(16);
    await receive(s, w, { content: 'TEST Page 1, reversed.', subject: w.owner, page: { sourceDoc, number: 1, version: reversed, pages: '1-2' } });
    const lastReversed = await receive(s, w, { content: 'TEST Page 2, reversed.', subject: w.owner, administered: true, page: { sourceDoc, number: 2, version: reversed, pages: '1-2' } });
    const [reversedJob] = await claimed(s, [stageJob(lastReversed, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), reversedJob!), { kind: 'committed', written: 2 });
    await claimed(s, [stageJob(lastReversed, 2)]);
    assert.equal(await mandateOn(last.documentId), false, 'a version whole whose first page was written under none');
});

/** The key's lineage a document's row keeps as the one that wrote its version a reader sees. */
const writerKeyOn = async (documentId: string) => (await s.sql<Array<{ writer_key: string | null }>>`SELECT writer_key FROM core.documents WHERE document_id = ${documentId}`)[0]!.writer_key;

// @lesson -- red without the first stage's copy of the key that wrote what it takes and carries (stageOne.ts, compose, oneKey; documentStages.ts,
// transitionToFirst): a grant naming a key would find no document of its, or one another key wrote half of; red with a key's own id kept for
// its lineage (compose) or the version a reader sees read with no key (documentStages.ts, documentOf): a rotated heir's version left its
// lineage, or a page sent alone by the key that wrote the page it carries kept none.
test('each document keeps the key that wrote it, by its lineage: a key\'s write, its own; another key\'s next version, that one\'s, and its rotated heir\'s the same; a version carrying a page the same key wrote, that key; one another key wrote, none; a subject\'s, none', WAITS, async () => {
    const w = await stageWorld(s);
    const first = await stageKey(s, w);
    const keys = apiKeyWorld(s);
    const other = await keys.key({ projectId: w.projectId, appId: first.appId, heldBy: w.owner, spaceIds: [w.clusterId], operations: ['ingest'],
        createdAt: new Date(STAGE_AT.getTime() - 1_000) });
    const second = { keyId: other.keyId, appId: first.appId, proof: other.proof(STAGE_AT.getTime()) };
    const memory = await receive(s, w, { content: 'TEST The ferry runs at noon.', key: first });
    await firstStaged(w, memory);
    assert.equal(await writerKeyOn(memory.documentId), first.keyId);
    await firstStaged(w, await receive(s, w, { memoryId: memory.memoryId, content: 'TEST The ferry runs at one.', key: second }));
    assert.equal(await writerKeyOn(memory.documentId), second.keyId, 'its next version, the other key\'s');
    const heir = await keys.replace(other, 'rotation', { heldBy: w.owner, spaceIds: [w.clusterId], operations: ['ingest'], createdAt: new Date(STAGE_AT.getTime() - 500) },
        new Date(STAGE_AT.getTime() + 60_000));
    const rotated = { keyId: heir.keyId, appId: first.appId, proof: heir.proof(STAGE_AT.getTime()) };
    await firstStaged(w, await receive(s, w, { memoryId: memory.memoryId, content: 'TEST The ferry runs at half past one.', key: rotated }));
    assert.equal(await writerKeyOn(memory.documentId), second.keyId, 'its next version, the rotated heir\'s: the lineage it goes on');
    // A page sent alone, its version's first stage run: its passages, a page each, those it carries among them.
    const sentAlone = async (written: Received, passages: number) => {
        const [job] = await claimed(s, [stageJob(written, 1)]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), job!), { kind: 'committed', written: passages });
        await claimed(s, [stageJob(written, 2)]);
    };
    const sourceDoc = `pdf_${hex(8)}`;
    const page = await receive(s, w, { content: 'TEST Page one.', key: first, page: { sourceDoc, number: 1 } });
    await firstStaged(w, page);
    assert.equal(await writerKeyOn(page.documentId), first.keyId);
    await sentAlone(await receive(s, w, { content: 'TEST Page two.', key: first, page: { sourceDoc, number: 2 } }), 2);
    assert.equal(await writerKeyOn(page.documentId), first.keyId, 'a page of the first key\'s carried beside its own');
    await sentAlone(await receive(s, w, { content: 'TEST Page three.', key: second, page: { sourceDoc, number: 3 } }), 3);
    assert.equal(await writerKeyOn(page.documentId), null, 'pages of the first key\'s carried beside the second\'s');
    const subject = await receive(s, w, { content: 'TEST The ferry runs at two.' });
    await firstStaged(w, subject);
    assert.equal(await writerKeyOn(subject.documentId), null);
});

// @lesson -- red with every version said asked no brief (stageTwo.ts, `said`: a memory's alone): a document of pages or a connector's item
// declared said, which a brief summarises for its reader, loses it.
test('a document of pages declared said is briefed as any document, a connector\'s item declared said too: only a memory said is asked none', WAITS, async () => {
    const w = await stageWorld(s);
    const throughTwo = (written: Received) => throughStages(s, w, written, 3, laterDoubles([]));
    const page = await receive(s, w, { content: 'TEST Page one of the minutes, said.', source: 'said', page: { sourceDoc: `pdf_${hex(8)}`, number: 1 } });
    await throughTwo(page);
    const item = await receive(s, w, { content: 'TEST The minutes in a drive, said.', source: 'said', item: { source: 'drive', externalId: `TEST-${hex(4)}` } });
    await throughTwo(item);
    const memory = await receive(s, w, { content: 'TEST The minutes are said.', source: 'said' });
    await throughTwo(memory);
    const briefed = async (documentId: string) => (await s.sql<Array<{ doc: string; briefed: boolean; said: number }>>`
        SELECT substr(source_doc, 1, 4) AS doc, brief IS NOT NULL AS briefed, (brief_residue ->> 'said')::int AS said FROM core.documents WHERE document_id = ${documentId}`)[0];
    assert.deepEqual([await briefed(page.documentId), await briefed(item.documentId), await briefed(memory.documentId)],
        [{ doc: 'pdf_', briefed: true, said: 0 }, { doc: 'itm_', briefed: true, said: 0 }, { doc: 'mem_', briefed: false, said: 1 }]);
});
