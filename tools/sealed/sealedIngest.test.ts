// The sealed ingest, whole: a client's envelope through the core's real boundary and the masker's real server on mTLS, to the queue and the
// worker. What the client's, the core's and the masker's own suites each hold alone, this holds together: the canary with its positive
// control, the envelope's refusals on the wire, the credentials on the real route, the revocation closed at the commit with the masker's
// real reseal, the idempotency past the envelope's life, the dictionary in k pieces, a carried page's dictionary, and the counts on the
// socket. A write the route admits is a page of a version of its document, held for the version's three stages -- its passages, its
// brief, its records --, which the worker runs (the ingest by document): what the stages write is what each test reads.
//
// The world is testing/world.ts. Needs a server, as the suites of services/core/src/repositories/.

import { test, type TestContext } from 'node:test';
import { heldWaiters } from '../../services/core/src/repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import { AnchorRefused } from '../../packages/anchor/src/index.ts';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { envelopeProof, generateClientKey, ingestDocument, sealEnvelope } from '../../packages/client/src/index.ts';
import { sql as drizzleSql } from 'drizzle-orm';
import { connectDatabase } from '../../packages/db/src/index.ts';
import { CLIENT_MEMORY_ID, MAX_CONTENT_UNITS, MAX_ENTITY_ANCHORS, inReservedForm, type IngestMaskRequest, type WireWrap } from '../../packages/masker-wire/src/index.ts';
import { OriginConfigurationError } from '../../packages/seal/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { embeddingDouble } from '../../services/core/src/embedding/testing/transport.ts';
import { AFTER_THE_CALL_MS, createSealedIngestRoute } from '../../services/core/src/http/sealedIngestRoute.ts';
import { MaskerRefused } from '../../services/core/src/masker/channel.ts';
import { REQUEST_DEADLINE_MS } from '../../services/core/src/http/server.ts';
import { CONFIGURED_ORIGINS, ORIGIN, rows } from '../../services/core/src/http/testing/harness.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { STAGE_RESTARTS } from '../../services/core/src/ingest/document/stageOne.ts';
import { recordMemoryId } from '../../services/core/src/ingest/document/stageThree.ts';
import { stageAnswer } from '../../services/core/src/ingest/document/testing/stageAnswers.ts';
import { apiKeyWorld } from '../../services/core/src/repositories/testing/apiKeyWorld.ts';
import { DEFAULT_CAP_BYTES, openFamilyDictionary, openRegistryValue } from '../../services/masker/src/codec/gbc1.ts';
import { MaskerKeyUncertified } from '../../services/masker/src/custody/start.ts';
import { DAY_S, manualScheduler, storeOf, testMaterial } from '../../services/masker/src/custody/testing/material.ts';
import { rotateEpochByHand } from '../../services/masker/src/custody/testing/rotation.ts';
import { idempotencyFingerprint, idempotencyKeyDigest } from '../../services/masker/src/envelope/fingerprint.ts';
import { honestHeader, sealEnvelope as sealByHand } from '../../services/masker/src/envelope/testing/seal.ts';
import { judgeDouble } from '../../services/masker/src/judge/testing/judgeDouble.ts';
import { letters, nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import type { NerPort } from '../../services/masker/src/ner/port.ts';
import { contentTokens, MAX_MODEL_TOKENS } from '../../services/masker/src/ner/tokens.ts';
import { startMaskerServer } from '../../services/masker/src/server/server.ts';
import { chatDouble } from '../../services/masker/src/model/testing/chatDouble.ts';
import { certifiedKey, newMemoryId, PROJECT, sealedWorld, SPACE, spaceOf, SUBJECT, TARGET, type SealedAnswer, type SealedWorld } from './testing/world.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP } from '../../packages/model-client/src/testing/transport.ts';
import { reachedBy } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { payloadIssue } from '../../packages/surface/src/payloadForms.ts';

const WAITS = { timeout: 60_000 };
const [OTHER_PROJECT, OTHER_SPACE] = [projectIdOf('other'), spaceIdOf('other')];

const DOUBLE = {
    names: [{ surface: 'Zorabel Nuvvik', category: 'person' as const }, { surface: 'Vantoria Holdings', category: 'organization' as const }],
};
/** What the recognition sees: its name, its firm, its amount and its address. */
const CANARIES = ['Zorabel', 'Nuvvik', 'Vantoria', '1,234.56', 'zorabel.canary'];
/** What the recognition does not see, left in clear on purpose: the same scan finds it. */
const SENTINEL = 'quibblewick';
const CONTENT = `Met Zorabel Nuvvik at the ${SENTINEL} office. He paid $1,234.56 to Vantoria Holdings; write to zorabel.canary@example.test.`;

/** The clients' writes' jobs: each write's page, held, its version's first stage beside it (the ingest by document's receipt) not among them. */
const jobsOf = async (world: SealedWorld) => Number((await world.h.scratch.sql`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE kind = 'page'`)[0]!.n);
const identitiesOf = async (world: SealedWorld) => Number((await world.h.scratch.sql`SELECT count(*)::int AS n FROM core.entity_identity`)[0]!.n);
const lastMaskerLine = (world: SealedWorld) => JSON.parse(world.maskerLines.at(-1) as string) as Record<string, unknown>;
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
const wireOf = (wrap: { readonly purpose: number; readonly space: string | null; readonly counter: number; readonly kid: string; readonly blob: Uint8Array }): WireWrap => ({
    purpose: wrap.purpose as WireWrap['purpose'], space: wrap.space, counter: wrap.counter, kid: wrap.kid, blob: Buffer.from(wrap.blob).toString('base64url'),
});

// ------------------------------------------------------------------------------------------------ the canary

test('the canary inside the envelope never appears in the core -- rows, jobs, the core\'s lines, the masker\'s, the answer, what the models see -- and the sentinel the recognition misses fails the same scan', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const reply = await world.ingest(session, CONTENT);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    assert.deepEqual([reply.body.state, reply.body.repeated], ['queued', false]);
    const { jobId } = reply.body;
    assert.equal(reply.headers.get('location'), `/v1/projects/${PROJECT}/jobs/${jobId}`);
    // At the queue, before anything else ran.
    for (const canary of CANARIES) assert.deepEqual(await world.holding(canary), [], `queued: ${canary}`);
    const queued = await world.holding(SENTINEL);
    assert.ok(queued.includes('core.ingest_jobs'), `the positive control, at the queue: ${queued.join()}`);
    // Through the worker, to the rows: the write's page, held, is a version of its document of one page, complete at once, and its three
    // stages write its passage, its brief and its records (the ingest by document).
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.deepEqual(worker.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(worker.endings));
    for (const canary of CANARIES) {
        assert.deepEqual(await world.holding(canary), [], `written: ${canary}`);
        assert.ok(!worker.prompts.some((prompt) => prompt.toLowerCase().includes(canary.toLowerCase())), `what the models saw: ${canary}`);
    }
    assert.equal(worker.prompts.length, 3, 'the brief\'s, the schema step\'s and the records\' calls, each read the passage');
    const written = await world.holding(SENTINEL);
    assert.ok(written.includes('core.passages') && worker.prompts.some((prompt) => prompt.includes(SENTINEL)), `the positive control, past the worker: ${written.join()}`);
    // The real tags, in the passage and in what the masker bound them to: the page's write, its namespace and its dictionary's.
    const [passage] = await world.h.scratch.sql<Array<{ tags: string[]; tier3_ns: string }>>`SELECT tags, tier3_ns FROM core.passages`;
    assert.ok(passage!.tags.some((tag) => /^\[PERSON_[0-9a-f]{16}\]$/.test(tag)), JSON.stringify(passage!.tags));
    const [ns] = await world.h.scratch.sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces WHERE job_id = ${jobId ?? ''}`;
    assert.equal(passage!.tier3_ns, ns!.ns, 'the passage names its page\'s write');
    const [records] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.memories`;
    assert.equal(records!.n, 1, 'its one record');
    // The receipt: the 202's Location is the job's state's route, and it says what came of it: the page, ended by its first stage.
    const receipt = await world.h.request('GET', reply.headers.get('location')!, { headers: { authorization: `Bearer ${session.bearer}` } });
    assert.equal(receipt.status, 200, JSON.stringify(receipt.body));
    assert.equal((receipt.body as { state: string }).state, 'succeeded');
});

// ------------------------------------------------------------------------------------------------ the counts

test('the round trips on the socket of a page of a writer\'s document: a version\'s first page admitted, a later page, and a page sent alone that closes the open version, each 2 statements and 4 round trips, the receipt\'s rows written or read in the second (the ingest by document\'s receipt)', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    const relay = world.h.relay!;
    const version = 'f'.repeat(32);
    const page = (n: number, whole = true) => ({ sourceDoc: 'pdf_00000000000000ab', pageNumber: String(n), docType: 'pdf', ...(whole ? { pages: '1-3', version } : { closes: version }) });
    const cases = [
        [page(1), /insert into "core"\."documents"[\s\S]*INSERT INTO core\.document_receipts/],
        [page(2), /FROM core\.document_receipts r, doc_seen s/],
        [page(3, false), /doc_seen AS \(\s*SELECT [^)]*FROM \(select [^)]*from "core"\."documents"/],
    ] as const;
    for (const [provenance, does] of cases) {
        const before = relay.counts();
        world.h.log.clear();
        const sent = await world.ingest(session, CONTENT, { provenance });
        assert.equal(sent.status, 202, JSON.stringify(sent.body));
        const after = relay.counts();
        assert.deepEqual({ connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips, statements: statements(world).length },
            { connections: 0, roundTrips: 4, statements: 2 }, statements(world).join('\n---\n'));
        assert.match(statements(world)[1]!, does, `page ${provenance.pageNumber}: the receipt's rows in the second statement`);
    }
    const orders = await world.h.scratch.sql<Array<{ document_version: number; receipt_ticket: string }>>`SELECT j.document_version, j.receipt_ticket::text FROM core.ingest_jobs j
        JOIN core.documents d ON d.project_id = j.project_id AND d.document_id = j.document_id WHERE d.source_doc = 'pdf_00000000000000ab' AND j.kind = 'page' ORDER BY j.enqueued_at`;
    assert.deepEqual(orders.map((row) => row.document_version), [1, 1, 2],
        'the version\'s two pages its number, 1; the page sent alone a version of its own, 2, the open version closed by it');
    assert.ok(orders.every((row, i) => i === 0 || Number(row.receipt_ticket) > Number(orders[i - 1]!.receipt_ticket)), `each page its own receipt\'s ticket, in their order: ${JSON.stringify(orders)}`);
});

test('the round trips on the socket: the first time 2 statements, 4 round trips and one call to the masker; the retry 1 statement, 2 round trips and one fingerprint\'s call, no NER', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    // A first request opens the connections the pool keeps; the one after is counted on them.
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    const relay = world.h.relay!;
    const before = relay.counts();
    world.h.log.clear();
    const calls = { ...world.calls };
    const key = randomUUID();
    const memoryId = newMemoryId();
    const first = await world.ingest(session, CONTENT, { memoryId, idempotencyKey: key });
    assert.equal(first.status, 202, JSON.stringify(first.body));
    const after = relay.counts();
    assert.deepEqual({ connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips, statements: statements(world).length, mask: world.calls.mask - calls.mask, fingerprint: world.calls.fingerprint - calls.fingerprint },
        { connections: 0, roundTrips: 4, statements: 2, mask: 1, fingerprint: 0 }, statements(world).join('\n---\n'));
    // The session's key is read in the statement there is anyway: the first holds the session, the keys and the facts, no statement more.
    assert.match(statements(world)[0]!, /"client_key_jwk"/);
    assert.match(statements(world)[1]!, /INSERT INTO core\.ingest_jobs/);
    // The retry, past the envelope's life: resealed, under the same key.
    world.h.clock.advance(61_000);
    const nerCalls = world.ner.calls.length;
    const beforeRetry = relay.counts();
    world.h.log.clear();
    const callsBefore = { ...world.calls };
    const retry = await world.ingest(session, CONTENT, { memoryId, idempotencyKey: key });
    assert.equal(retry.status, 202, JSON.stringify(retry.body));
    assert.deepEqual(retry.body, { ...first.body, state: 'queued', repeated: true }, 'the first time\'s job, document and version');
    const afterRetry = relay.counts();
    assert.deepEqual({ connections: afterRetry.connections - beforeRetry.connections, roundTrips: afterRetry.roundTrips - beforeRetry.roundTrips, statements: statements(world).length, mask: world.calls.mask - callsBefore.mask, fingerprint: world.calls.fingerprint - callsBefore.fingerprint, ner: world.ner.calls.length - nerCalls },
        { connections: 0, roundTrips: 2, statements: 1, mask: 0, fingerprint: 1, ner: 0 });
});

// The speaker's zone through the real route and the masker: a statement said's, carried into its version's receipt at its bounds and on
// both sides of UTC, at the cost of a write with none, 2 statements, 4 round trips and one call; past them, a fraction or no number answered
// 400 zone_invalid by the masker's own code, nothing written. @lesson -- red with the masker carrying no zone into the request (ingestMask.ts,
// `request`): the receipt's zone none; red with the core answering the masker's refusal as any payload's (refusals.ts): envelope_invalid.
test('@lesson a sealed statement said\'s zone is its receipt\'s, at a write\'s cost; one past its bounds, a fraction or no number 400 zone_invalid, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    // A first request opens the connections the pool keeps; the ones after are counted on them.
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    const relay = world.h.relay!;
    for (const zone of [540, -480, 840, -720]) {
        const before = relay.counts();
        world.h.log.clear();
        const calls = { ...world.calls };
        const written = await world.ingest(session, CONTENT, { zone, source: 'said' });
        assert.equal(written.status, 202, JSON.stringify(written.body));
        const after = relay.counts();
        assert.deepEqual({ connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips, statements: statements(world).length, mask: world.calls.mask - calls.mask },
            { connections: 0, roundTrips: 4, statements: 2, mask: 1 }, `${zone}: ${statements(world).join('\n---\n')}`);
        const [kept] = await world.h.scratch.sql<Array<{ receipt: number | null }>>`SELECT r.zone AS receipt FROM core.ingest_jobs j
            JOIN core.document_receipts r ON r.project_id = j.project_id AND r.document_id = j.document_id AND r.version = j.document_version
            WHERE j.memory_id = ${written.memoryId} AND j.kind = 'page'`;
        assert.deepEqual(kept, { receipt: zone }, String(zone));
    }
    const jobs = await jobsOf(world);
    for (const zone of [841, -721, 540.5, '540', null]) {
        const refused = await world.ingest(session, CONTENT, { zone });
        assert.deepEqual([refused.status, refused.body.code, (refused.outcome as { refusal?: string }).refusal], [400, 'zone_invalid', 'zone_invalid'], JSON.stringify(zone));
    }
    assert.equal(await jobsOf(world), jobs, 'nothing written');
});

/** A pass of the worker's, its claim and the next instant due after it (ingestJobs.ts): two statements a wake, four round trips. */
const CLAIM = /^with "turn" as \(WITH RECURSIVE after_it\(project_id, n\)/;
const NEXT_DUE = /^\(select "available_at", false as "lease" from "core"\."ingest_jobs"/;
const isPass = (text: string) => CLAIM.test(text) || NEXT_DUE.test(text);
/** A registry's CTEs, a statement of a stage's (registryWrite.ts): the identities, the guard, the values and the dictionary. */
const REGISTRY = /^with "identities" as \([\s\S]*"type_guard" as \(/;

/** The worker's pass after a version's last stage, on the server's log before the counts are read: after the last COMMIT, the next instant due. */
async function lastPass(t: TestContext, world: SealedWorld): Promise<void> {
    for (;;) {
        const logged = statements(world);
        const committed = logged.lastIndexOf('commit');
        if (committed >= 0 && logged.slice(committed + 1).some((text) => NEXT_DUE.test(text))) return;
        if (t.signal.aborted) throw new Error(`${logged.length} statements`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/**
 * A write's path counted on the server's log and the relay, warm by a write before it: the route's statements, then each stage's from its
 * source's read to its COMMIT, then the worker's passes apart, one a wake (the route's notification; the first two stages' ends and the
 * notifications of the stages after them; the third's end), each two statements and four round trips.
 */
async function pathCounted(t: TestContext, world: SealedWorld, worker: Awaited<ReturnType<SealedWorld['worker']>>, pool: ReturnType<typeof connectDatabase>,
    write: () => Promise<{ readonly status: number }>) {
    const relay = world.h.relay!;
    // The worker's pool opened whole before the count: a connection it opened while counting would add its login's round trips.
    await Promise.all(Array.from({ length: 4 }, () => pool.db.execute(drizzleSql`SELECT pg_catalog.pg_sleep(0.05)`)));
    const ended = worker.endings.length;
    const before = relay.counts();
    world.h.log.clear();
    assert.equal((await write()).status, 202);
    await worker.ended(ended + 3);
    assert.deepEqual(worker.endings.slice(ended).map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(worker.endings));
    await lastPass(t, world);
    const after = relay.counts();
    const sent = statements(world);
    const passes = sent.filter(isPass);
    const own = sent.filter((text) => !isPass(text));
    const stages: string[][] = [];
    for (let at = 2; at < own.length;) {
        const end = own.indexOf('commit', at) + 1;
        if (end === 0) throw new Error(`a stage with no COMMIT: ${own.slice(at).join('\n---\n')}`);
        stages.push(own.slice(at, end));
        at = end;
    }
    return { sent, own, route: own.slice(0, 2), stages, passes, roundTrips: after.roundTrips - before.roundTrips, connections: after.connections - before.connections };
}

test('a write on the real path, on the server\'s log and on the relay: the route\'s 2 statements and 4 round trips, its version\'s three stages 41 and 74 -- the passages 16 in 29, the brief 12 in 21, the records 13 in 24 --, a registry\'s CTEs a statement of each stage, the memory id\'s row the route\'s alone; and the worker\'s passes, two statements and four round trips each', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const database = connectDatabase(world.h.relay!.url, { max: 4 });
    t.after(() => database.close());
    const worker = await world.worker(t, { database });
    // Warm: a write of its own first, so that the pool's connections are open for what is counted.
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    await worker.ended(3);
    await lastPass(t, world);
    const path = await pathCounted(t, world, worker, database, () => world.ingest(session, CONTENT));
    const where = path.sent.map((text) => text.trim().slice(0, 70)).join('\n');
    // Stage 1: its read; BEGIN; the transition; the page it takes locked; the facts; the records' namespaces read, the forms' and the
    // passages' deletes; the passages' INSERT; its units' statement; the page's registry; the page's end; the next stage's job and its
    // notification; its end; COMMIT. Stages 2 and 3: its read; BEGIN; the transition; the vetoes since its masking; the facts; its derived write's
    // namespace and registry; the brief and its unit, or the records, their vectors, their units and the passages' attribution; at stage 2 the next
    // job and its notification; its end; COMMIT. BEGIN, COMMIT and a notification one round trip each, every statement with parameters two.
    assert.deepEqual([path.route.length, ...path.stages.map((stage) => stage.length)], [2, 16, 12, 13], where);
    assert.deepEqual(path.stages.map((stage) => stage.filter((text) => REGISTRY.test(text)).length), [1, 1, 1], 'a registry a stage, a statement of its own');
    assert.equal(path.sent.filter((text) => /core\.memory_ids/.test(text)).length, 1, 'the memory id\'s row, the route\'s second statement\'s: no stage reads it');
    assert.ok(path.passes.length % 2 === 0 && path.passes.length >= 8, `the worker's passes, a claim and the next instant due each: ${path.passes.length}`);
    assert.equal(path.connections, 0, 'no connection opened while counting, whose login would add its round trips');
    assert.equal(path.roundTrips - 2 * path.passes.length, 4 + 29 + 21 + 24, 'the route\'s 4, the stages\' 29, 21 and 24');
});

// @lesson -- red with a memory said asked its brief (stageTwo.ts, `said`; brief.ts, generateBrief): its second stage asks the model and the
// masker for a summary of its own words, which no reader of a statement reads, and writes it.
test('a memory said on the real path, by its kind: its brief asked of no model and no masker, its residue saying so -- the brief 9 in 15, where a document\'s is 12 in 21 --; its passages and its records as a document\'s; the model asked twice, the masker\'s derived write once', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const database = connectDatabase(world.h.relay!.url, { max: 4 });
    t.after(() => database.close());
    const worker = await world.worker(t, { database });
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    await worker.ended(3);
    await lastPass(t, world);
    const [prompts, derived] = [worker.prompts.length, world.calls.derived];
    const path = await pathCounted(t, world, worker, database, () => world.ingest(session, CONTENT, { source: 'said' }));
    const where = path.sent.map((text) => text.trim().slice(0, 70)).join('\n');
    assert.deepEqual([path.route.length, ...path.stages.map((stage) => stage.length)], [2, 16, 9, 13], where);
    assert.deepEqual([worker.prompts.length - prompts, world.calls.derived - derived], [2, 1], 'the schema step\'s and the records\' calls, the records\' derived write');
    assert.equal(path.roundTrips - 2 * path.passes.length, 4 + 29 + 15 + 24, 'the route\'s 4, the stages\' 29, 15 and 24');
    const [row] = await world.h.scratch.sql<Array<{ brief: unknown; residue: { said: number } }>>`
        SELECT brief, brief_residue AS residue FROM core.documents WHERE source = 'said' ORDER BY version_at DESC LIMIT 1`;
    assert.deepEqual([row?.brief, row?.residue.said], [null, 1]);
});

test('a memory written again under its id, on the same two counters: its next version replaces the one before whole at its first stage, two statements more there -- the namespaces its rows named locked, then those no row names any more retired --, 18 in 33; the brief\'s and the records\' stages as a first version\'s, the replaced writes\' namespaces gone with their dictionaries', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const database = connectDatabase(world.h.relay!.url, { max: 4 });
    t.after(() => database.close());
    const worker = await world.worker(t, { database });
    const memoryId = newMemoryId();
    assert.equal((await world.ingest(session, CONTENT, { memoryId })).status, 202);
    await worker.ended(3);
    // A memory of its own first, so that the pool is warm for what is counted.
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    await worker.ended(6);
    await lastPass(t, world);
    const sql = world.h.scratch.sql;
    const namespacesOf = async () => (await sql<Array<{ ns: string }>>`SELECT n.ns FROM core.tier3_namespaces n
        WHERE n.ns IN (SELECT tier3_ns FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.source_doc = ${`mem_${memoryId}`})
           OR n.ns IN (SELECT brief_ns FROM core.documents WHERE source_doc = ${`mem_${memoryId}`})
           OR n.ns IN (SELECT tier3_ns FROM core.memories m JOIN core.documents d USING (project_id, document_id) WHERE d.source_doc = ${`mem_${memoryId}`})
        ORDER BY n.ns`).map((r) => r.ns);
    const first = await namespacesOf();
    assert.equal(first.length, 3, 'the first version\'s writes: its page\'s, its brief\'s and its records\'');
    const path = await pathCounted(t, world, worker, database, () => world.ingest(session, CONTENT, { memoryId }));
    const where = path.sent.map((text) => text.trim().slice(0, 70)).join('\n');
    assert.deepEqual([path.route.length, ...path.stages.map((stage) => stage.length)], [2, 18, 12, 13], where);
    const [replacing] = path.stages;
    assert.equal(replacing!.filter((text) => /"tier3_namespaces"/.test(text) && /for update/i.test(text)).length, 1, 'the namespaces\' lock');
    assert.equal(replacing!.filter((text) => /delete from "core"\."tier3_namespaces"/i.test(text)).length, 1, 'their retirement');
    assert.equal(path.sent.filter((text) => /core\.memory_ids/.test(text)).length, 1, 'the memory id\'s row, the route\'s alone');
    assert.equal(path.connections, 0, 'no connection opened while counting, whose login would add its round trips');
    assert.equal(path.roundTrips - 2 * path.passes.length, 4 + 33 + 21 + 24, 'the route\'s 4, the stages\' 33, 21 and 24');
    const second = await namespacesOf();
    assert.equal(second.length, 3, 'the new version\'s three writes');
    assert.deepEqual(second.filter((ns) => first.includes(ns)), [], 'no namespace of the version replaced lives on');
    const [{ n }] = await sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.family_tier3_dictionaries WHERE ns = ANY(${sql.array(first)})`;
    assert.equal(n, 0, 'nor a piece of their dictionaries');
});

// ------------------------------------------------------------------------------------------------ the idempotency past the envelope's life

test('the idempotency after the expiry: resealed past 60 s, the first time\'s job; another content 422; the Tier 3 value alone different 422; and a dump of the key\'s digest and F confirms no guess, with K_idem it does', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const key = randomUUID();
    const memoryId = newMemoryId();
    const first = await world.ingest(session, CONTENT, { memoryId, idempotencyKey: key });
    assert.equal(first.status, 202, JSON.stringify(first.body));
    world.h.clock.advance(61_000);
    const ner = world.ner.calls.length;
    const resealed = await world.ingest(session, CONTENT, { memoryId, idempotencyKey: key });
    assert.deepEqual(resealed.body, { ...first.body, state: 'queued', repeated: true });
    const another = await world.ingest(session, `${CONTENT} And more.`, { memoryId, idempotencyKey: key });
    assert.equal(another.status, 422, JSON.stringify(another.body));
    assert.equal(another.body.code, 'idempotency_key_reused');
    const tier3Alone = await world.ingest(session, CONTENT.replace('$1,234.56', '$9,234.56'), { memoryId, idempotencyKey: key });
    assert.equal(tier3Alone.status, 422, 'the masked text alike, F not');
    assert.equal(world.ner.calls.length, ner, 'no NER on a retry');
    assert.equal(await jobsOf(world), 1);
    // The dump: the job's row holds the key's digest and F.
    const [row] = await world.h.scratch.sql<Array<{ idempotency_key_digest: string; request_fingerprint: string }>>`SELECT idempotency_key_digest, request_fingerprint FROM core.ingest_jobs WHERE kind = 'page'`;
    assert.equal(row!.idempotency_key_digest, idempotencyKeyDigest(key));
    const payload = { memoryId, content: CONTENT };
    const input = { idempotencyKey: key, workspace: PROJECT, space: SPACE, operation: 'ingest' as const, payload };
    // No key but the masker's confirms a guess: not the digest for one, nor an all-zero key, nor a key of another workspace's root.
    assert.notEqual(idempotencyFingerprint(new Uint8Array(32), input), row!.request_fingerprint);
    assert.notEqual(idempotencyFingerprint(Buffer.from(row!.idempotency_key_digest, 'hex'), input), row!.request_fingerprint);
    const rootWrap = (await world.h.scratch.sql<Array<{ counter: number; key_id: string; ciphertext: Buffer }>>`SELECT counter, key_id, ciphertext FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND purpose = 1`)[0]!;
    const keys = world.masker.custody.openRoot(PROJECT, { purpose: 1, space: null, counter: rootWrap.counter, kid: rootWrap.key_id, blob: new Uint8Array(rootWrap.ciphertext) });
    // The control: with K_idem, the true content is confirmed, and a wrong guess is not.
    assert.equal(idempotencyFingerprint(keys.idem, input), row!.request_fingerprint);
    assert.notEqual(idempotencyFingerprint(keys.idem, { ...input, payload: { memoryId, content: 'a guess' } }), row!.request_fingerprint);
});

// ------------------------------------------------------------------------------------------------ the envelope's refusals

test('the envelope\'s refusals on the wire: expired, not yet valid, the wrong operation, the consent absent or other than masked, each answered before anything is written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const memoryId = newMemoryId();
    const payload = { memoryId, content: CONTENT };
    const now = Math.floor(world.h.clock.now() / 1000);
    const cases: Array<[string, string, number, string, string?]> = [];
    const sealedWith = (over: Parameters<SealedWorld['seal']>[2]) => world.seal(session.bearer, payload, over);
    const attempt = async (what: string, envelope: string, idempotencyKey: string, status: number, code: string, refusal?: string) => {
        const reply = await world.post({ bearer: session.bearer, envelope, idempotencyKey, key: session.key });
        assert.equal(reply.status, status, `${what}: ${JSON.stringify(reply.body)}`);
        assert.equal(reply.body.code, code, what);
        if (refusal !== undefined) assert.equal((reply.outcome as { refusal?: string }).refusal, refusal, what);
        cases.push([what, envelope, status, code, refusal]);
    };
    const key = () => randomUUID();
    let k = key();
    await attempt('expired', await sealedWith({ idempotencyKey: k, iat: now - 120 }), k, 400, 'envelope_expired', 'envelope_expired');
    k = key();
    await attempt('not yet valid', await sealedWith({ idempotencyKey: k, iat: now + 120 }), k, 400, 'envelope_not_yet_valid', 'envelope_not_yet_valid');
    k = key();
    await attempt('its life past 60 s', await sealedWith({ idempotencyKey: k, ttlSeconds: 120 }), k, 400, 'envelope_expired', 'envelope_ttl_invalid');
    k = key();
    await attempt('another operation, the core\'s quick refusal', await sealedWith({ idempotencyKey: k, operation: 'search' }), k, 400, 'envelope_header_mismatch');
    k = key();
    await attempt('another workspace', await sealedWith({ idempotencyKey: k, workspace: OTHER_PROJECT }), k, 400, 'envelope_header_mismatch');
    k = key();
    await attempt('another Space', await sealedWith({ idempotencyKey: k, spaces: [OTHER_SPACE] }), k, 400, 'envelope_header_mismatch');
    k = key();
    await attempt('two Spaces', await sealedWith({ idempotencyKey: k, spaces: [SPACE, OTHER_SPACE] }), k, 400, 'envelope_header_mismatch');
    k = key();
    await attempt('another credential', await sealedWith({ idempotencyKey: k, bearer: 'gbs_another' }), k, 400, 'session_mismatch');
    await attempt('another key', await sealedWith({ idempotencyKey: key() }), key(), 400, 'idempotency_key_mismatch');
    k = key();
    await attempt('the consent clear', await sealedWith({ idempotencyKey: k, consent: { mode: 'clear' } }), k, 400, 'envelope_invalid', 'consent_not_given');
    const sid = (await world.h.scratch.sql<Array<{ token_hash: string }>>`SELECT token_hash FROM core.authentication_sessions WHERE subject = ${SUBJECT} LIMIT 1`)[0]!.token_hash;
    const byHand = (idk: string, over: Readonly<Record<string, unknown>>) => sealByHand({ to: world.ingress, header: { ...honestHeader({ ws: PROJECT, sp: [SPACE], sid, idk, now }), ...over }, payload });
    k = key();
    await attempt('the consent absent', byHand(k, { consent: undefined }), k, 400, 'envelope_invalid', 'consent_missing');
    k = key();
    await attempt('the consent of no form', byHand(k, { consent: { mode: 'other' } }), k, 400, 'envelope_invalid', 'consent_invalid');
    k = key();
    await attempt('a model beside the consent\'s mode', byHand(k, { consent: { mode: 'masked', model: 'tessa-coppervale' } }), k, 400, 'envelope_invalid', 'consent_invalid');
    k = key();
    await attempt('no key in the envelope', byHand(k, { idk: undefined }), k, 400, 'envelope_invalid', 'idempotency_key_missing');
    k = key();
    // A publication of the client's making among them: the core builds the one a family carries, from what it admitted, and no client hands one.
    await attempt('a payload with another member', await world.seal(session.bearer, { ...payload, spacePublication: { version: 1, audience: 'space' } }, { idempotencyKey: k }), k, 400, 'envelope_invalid', 'payload_invalid');
    k = key();
    const another = (await generateClientKey()).publicJwk;
    // Sealed to a key the core serves no certificate of: refused by the core's reader before any statement, the masker not asked.
    const unserved = await sealEnvelope({ ingressKey: { kid: 'A'.repeat(43), jwk: another }, workspace: PROJECT, spaces: [SPACE], bearer: session.bearer, operation: 'ingest', consent: { mode: 'masked' }, idempotencyKey: k, iat: now, payload: JSON.stringify(payload) });
    world.h.log.clear();
    const fingerprints = world.calls.fingerprint + world.calls.mask;
    await attempt('sealed to no key of the masker\'s', unserved, k, 400, 'ingress_key_rotated', 'ingress_key_unknown');
    assert.deepEqual([statements(world).length, world.calls.fingerprint + world.calls.mask - fingerprints], [0, 0], 'no statement, no call');
    k = key();
    const opened = (await sealedWith({ idempotencyKey: k })).split('.');
    opened[3] = Buffer.from(Buffer.from(opened[3]!, 'base64url').map((byte) => byte ^ 1)).toString('base64url');
    await attempt('a ciphertext touched', opened.join('.'), k, 400, 'envelope_invalid', 'envelope_unopenable');
    await attempt('no envelope at all', 'not an envelope', key(), 400, 'envelope_invalid', 'envelope_malformed');
    assert.deepEqual([await jobsOf(world), await identitiesOf(world)], [0, 0], 'nothing written by any of them');
    // The control, in the same world: the honest one is accepted.
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
});

test('what says the core mixed things up is 500 and an alarm in the outcome, nothing written: the envelope of one workspace with another\'s wrap, the context saying either, an epoch of another counter, a retired wrap, a wrong proof', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const { custody } = world.masker;
    const otherRoot = wireOf(custody.mintWorkspaceRoot('prj_other'));
    const otherEpoch = wireOf(custody.mintSpaceEpochKey('prj_other', SPACE));
    const alarm = async (what: string, rewrite: (request: IngestMaskRequest) => IngestMaskRequest, refusal: string) => {
        world.hooks.beforeMask = rewrite;
        const reply = await world.ingest(session, CONTENT);
        world.hooks.beforeMask = undefined;
        assert.equal(reply.status, 500, `${what}: ${JSON.stringify(reply.body)}`);
        assert.equal(reply.body.code, 'internal', what);
        assert.deepEqual(reply.outcome, { maskerRefusal: refusal }, what);
        // The alarm is on the core's own line, with its code: a mix-up's detectors say nothing if it is read off the masker's alone.
        assert.deepEqual((world.h.lines.at(-1) as { severity?: string; outcome?: unknown }).outcome, { maskerRefusal: refusal }, what);
    };
    // The envelope of A with the wrap of B, the context saying A: the masker builds the associated data from the envelope's workspace.
    await alarm('the wrap of another workspace', (r) => ({ ...r, roots: [otherRoot] }), 'wrap_unopenable');
    // The same, the context saying B: the comparison with the envelope.
    await alarm('the context of another workspace', (r) => ({ ...r, roots: [otherRoot], epochKeys: [otherEpoch], context: { ...r.context, workspace: 'prj_other' } }), 'scope_mismatch');
    await alarm('an epoch\'s wrap of another workspace', (r) => ({ ...r, epochKeys: [otherEpoch] }), 'wrap_unopenable');
    await alarm('a wrap of another counter than the current', (r) => ({ ...r, context: { ...r.context, currentEpoch: r.context.currentEpoch + 1 } }), 'epoch_not_current');
    const { retired } = rotateEpochByHand(world.material.wrapKeys[0]!, world.epochWrap());
    await alarm('a wrap retired, to write with', (r) => ({ ...r, epochKeys: [wireOf(retired)] }), 'epoch_retired');
    await alarm('a proof the core did not verify well', (r) => ({ ...r, proof: `${r.proof.split('..')[0]}..${Buffer.alloc(64, 7).toString('base64url')}` }), 'client_proof_invalid');
    assert.deepEqual([await jobsOf(world), await identitiesOf(world)], [0, 0]);
    assert.equal((await world.ingest(session, CONTENT)).status, 202, 'the control');
});

test('the key without its anchor: a client seals to no key its anchor does not vouch for, and a masker with no certificate of it does not start', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const nowS = Math.floor(world.h.clock.now() / 1000);
    const stranger = testMaterial(mintTestAnchor(), { terms: (key) => (key.state === 'in_service' ? { nbf: nowS - DAY_S, exp: nowS + 90 * DAY_S } : null) });
    assert.throws(() => certifiedKey(world.anchor, stranger.document.certificates, 'ingress-p256', nowS), (error: unknown) => error instanceof AnchorRefused && error.code === 'anchor_root_unknown');
    assert.equal(certifiedKey(world.anchor, world.material.document.certificates, 'ingress-p256', nowS).kid, world.ingress.kid, 'the control: its own certificate');
    await assert.rejects(startMaskerServer({
        store: storeOf(stranger.text), anchor: world.anchor.spec, clock: world.h.clock.now, scheduler: manualScheduler(), ner: nerDouble(), judge: judgeDouble(), chat: chatDouble(), port: 0,
        tls: { key: '', cert: '', ca: '' }, sink: { write: () => {} },
    }), (error: unknown) => error instanceof MaskerKeyUncertified);
});

// ------------------------------------------------------------------------------------------------ the credentials, on the real route

test('the credentials: the stolen bearer with the thief\'s signature or none, a captured proof with another envelope, an edge\'s credential, each refused with no statement more', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const thief = await generateClientKey();
    const payload = { memoryId: newMemoryId(), content: CONTENT };
    const k = randomUUID();
    const envelope = await world.seal(session.bearer, payload, { idempotencyKey: k });
    const refuse = async (what: string, reply: Awaited<ReturnType<SealedWorld['post']>>, status: number, code: string, reason?: string) => {
        assert.equal(reply.status, status, `${what}: ${JSON.stringify(reply.body)}`);
        assert.equal(reply.body.code, code, what);
        if (reason !== undefined) assert.equal((reply.outcome as { reason?: string }).reason, reason, what);
    };
    world.h.log.clear();
    await refuse('no proof', await world.post({ bearer: session.bearer, envelope, idempotencyKey: k }), 401, 'client_proof_missing', 'client_proof_missing');
    assert.deepEqual(statements(world), [], 'decided from the request alone');
    world.h.log.clear();
    await refuse('the thief\'s signature', await world.post({ bearer: session.bearer, envelope, idempotencyKey: k, key: thief }), 401, 'unauthorized', 'client_proof_invalid');
    assert.equal(statements(world).length, 1, 'the one statement that reads the keys');
    const captured = await envelopeProof(session.key, await world.seal(session.bearer, payload, { idempotencyKey: k }), { origin: ORIGIN, target: TARGET });
    await refuse('a captured proof with another envelope', await world.post({ bearer: session.bearer, envelope, idempotencyKey: k, proof: captured }), 401, 'unauthorized', 'client_proof_invalid');
    await refuse('a proof of no form', await world.post({ bearer: session.bearer, envelope, idempotencyKey: k, proof: 'x.y.z' }), 401, 'client_proof_invalid', 'client_proof_invalid');
    world.h.log.clear();
    await refuse('an edge\'s credential', await world.post({ bearer: `gbe_${'A'.repeat(43)}`, envelope, idempotencyKey: k, key: thief }), 401, 'unbound_credential_edge_only', 'edge_credential');
    assert.deepEqual(statements(world), [], 'by its prefix, before the body');
    await refuse('no bearer', await world.post({ bearer: null, envelope, idempotencyKey: k, key: thief }), 401, 'unauthorized', 'no_bearer');
    const noSession = `gbs_${'A'.repeat(43)}`;
    await refuse('a bearer of the shape that names no session', await world.post({ bearer: noSession, envelope: await world.seal(noSession, payload, { idempotencyKey: k }), idempotencyKey: k, key: session.key }), 401, 'unauthorized', 'no_live_session');
    await refuse('an envelope of another credential', await world.post({ bearer: noSession, envelope, idempotencyKey: k, key: session.key }), 400, 'session_mismatch');
    // A session that is unbound, by its row: the edge's, a session's child, whatever its bearer's shape.
    const bearerUnbound = `gbs_${'B'.repeat(43)}`;
    const { bearerSecretHash } = await import('../../services/core/src/bearer/bearerSecret.ts');
    const [{ session_id: mother }] = await world.h.scratch.sql<{ session_id: string }[]>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(session.bearer)}`;
    await world.h.scratch.sql`INSERT INTO core.authentication_sessions (subject, token_hash, created_at, expires_at, profile, session_use, audience, parent_session_id) VALUES (${SUBJECT}, ${bearerSecretHash(bearerUnbound)}, ${new Date(world.h.clock.now())}, ${new Date(world.h.clock.now() + 900_000)}, 'unbound', 'data', 'edge-rest', ${mother})`;
    const unboundEnvelope = await world.seal(bearerUnbound, payload, { idempotencyKey: k });
    await refuse('a session of the unbound profile', await world.post({ bearer: bearerUnbound, envelope: unboundEnvelope, idempotencyKey: k, key: thief }), 401, 'unbound_credential_edge_only', 'edge_credential');
    assert.deepEqual([world.calls.mask, await jobsOf(world)], [0, 0], 'no call to the masker, no job');
    // The honest envelope with its proof: accepted, in the same world.
    assert.equal((await world.post({ bearer: session.bearer, envelope, idempotencyKey: k, key: session.key })).status, 202);
});

test('an administrator\'s session on the sealed ingest, a route of the data plane: 403 data_session_required once its proof holds, at the one statement that reads the session with its use, nothing written and the masker not called; another key\'s proof the uniform 401 first; the data plane\'s session the control', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const admin = await world.h.signIn(SUBJECT, { use: 'admin' });
    const payload = { memoryId: newMemoryId(), content: CONTENT };
    const k = randomUUID();
    const envelope = await world.seal(admin.bearer, payload, { idempotencyKey: k });
    world.h.log.clear();
    const refused = await world.post({ bearer: admin.bearer, envelope, idempotencyKey: k, key: admin.key });
    assert.deepEqual([refused.status, refused.body.code], [403, 'data_session_required'], JSON.stringify(refused.body));
    assert.equal(statements(world).length, 1, 'the one statement that reads the session with its use');
    const stolen = await world.post({ bearer: admin.bearer, envelope, idempotencyKey: k, key: await generateClientKey() });
    assert.deepEqual([stolen.status, stolen.body.code], [401, 'unauthorized'], 'its use told to its proven holder alone');
    assert.deepEqual([world.calls.mask, world.calls.fingerprint, await jobsOf(world)], [0, 0, 0], 'no call to the masker, no job');
    const session = await world.signIn();
    assert.equal((await world.ingest(session, CONTENT)).status, 202, 'the data plane\'s session');
});

test('the envelope\'s htu, on the real route: direct accepted even with Host and X-Forwarded-* of another origin; a listed alias accepted; another origin, every non-canonical form and a query in htu or in the target stale', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const ingestWith = async (origin: string, target: string, signedTarget: string, headers: Record<string, string> = {}) => {
        const k = randomUUID();
        const envelope = await world.seal(session.bearer, { memoryId: newMemoryId(), content: CONTENT }, { idempotencyKey: k });
        const proof = await envelopeProof(session.key, envelope, { origin, target: signedTarget });
        return world.post({ bearer: session.bearer, envelope, idempotencyKey: k, proof, target, headers });
    };
    const direct = await ingestWith(ORIGIN, TARGET, TARGET, { 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'http', host: 'evil.example' });
    assert.equal(direct.status, 202, JSON.stringify(direct.body));
    assert.equal((await ingestWith(CONFIGURED_ORIGINS[1]!, TARGET, TARGET)).status, 202, 'a listed alias');
    for (const origin of ['https://evil.example', 'http://api.suite.example', 'https://API.suite.example', 'https://api.suite.example:443', 'https://api.suite.example.']) {
        // The client refuses to write a non-canonical origin (packages/seal/src/htu.ts): the proof by hand, what another client would send.
        const k = randomUUID();
        const envelope = await world.seal(session.bearer, { memoryId: newMemoryId(), content: CONTENT }, { idempotencyKey: k });
        const reply = await world.post({ bearer: session.bearer, envelope, idempotencyKey: k, proof: await handWrittenProof(session.key, envelope, `${origin}${TARGET}`) });
        assert.equal(reply.status, 401, `${origin}: ${JSON.stringify(reply.body)}`);
        assert.equal(reply.body.code, 'client_proof_stale', origin);
    }
    // A query that names a parameter never reaches the route; one that names none is the route's, in the target or in htu alike.
    const queryInTarget = await ingestWith(ORIGIN, `${TARGET}?`, TARGET);
    assert.equal(queryInTarget.body.code, 'client_proof_stale', JSON.stringify(queryInTarget.body));
    const k = randomUUID();
    const envelope = await world.seal(session.bearer, { memoryId: newMemoryId(), content: CONTENT }, { idempotencyKey: k });
    const queryInHtu = await world.post({ bearer: session.bearer, envelope, idempotencyKey: k, proof: await handWrittenProof(session.key, envelope, `${ORIGIN}${TARGET}?a=1`) });
    assert.equal(queryInHtu.body.code, 'client_proof_stale');
    const named = await ingestWith(ORIGIN, `${TARGET}?a=1`, `${TARGET}?a=1`);
    assert.equal(named.status, 400);
    assert.equal(named.body.code, 'invalid_request');
});

/** An envelope's proof with an `htu` as written, signed by the key: what a client that does not canonicalize would send. */
async function handWrittenProof(key: Awaited<ReturnType<typeof generateClientKey>>, envelope: string, htu: string): Promise<string> {
    const { canonicalJson } = await import('../../packages/anchor/src/canonicalJson.ts');
    const protectedSegment = Buffer.from(canonicalJson({ alg: 'ES256', typ: 'gbenv-proof+jws', kid: key.thumbprint, htu })).toString('base64url');
    const input = `${protectedSegment}.${Buffer.from(envelope).toString('base64url')}`;
    const signature = await globalThis.crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, Buffer.from(input));
    return `${protectedSegment}..${Buffer.from(signature).toString('base64url')}`;
}

test('a rotated session on the real route: an envelope of the old key sealed before the rotation is accepted within the 65 s, none sealed after it, none past them; the new key\'s always', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const next = await generateClientKey();
    const sealedBefore = async () => {
        const k = randomUUID();
        return { k, envelope: await world.seal(session.bearer, { memoryId: newMemoryId(), content: CONTENT }, { idempotencyKey: k }) };
    };
    const within = await sealedBefore();
    const past = await sealedBefore();
    world.h.clock.advance(1_000);
    const body = await world.h.rotationBody(session.bearer, next);
    const rotated = await world.h.request('POST', '/v1/sessions/current/rotations', { headers: { authorization: `Bearer ${session.bearer}` }, body, proof: false });
    assert.equal(rotated.status, 204, JSON.stringify(rotated.body));
    assert.equal((await world.post({ bearer: session.bearer, envelope: within.envelope, idempotencyKey: within.k, key: session.key })).status, 202, 'sealed before, within the overlap');
    // Within the 5 s every other window allows: an honest client whose clock runs ahead, an envelope in flight. Nobody stopped by less: the old key writes any `iat`.
    world.h.clock.advance(5_000);
    const atTheEdge = await sealedBefore();
    assert.equal((await world.post({ bearer: session.bearer, envelope: atTheEdge.envelope, idempotencyKey: atTheEdge.k, key: session.key })).status, 202, 'sealed 5 s after the rotation by its clock');
    world.h.clock.advance(1_000);
    const after = await sealedBefore();
    const refused = await world.post({ bearer: session.bearer, envelope: after.envelope, idempotencyKey: after.k, key: session.key });
    assert.equal(refused.body.code, 'unauthorized', 'sealed after the rotation, past the tolerance, by the old key');
    world.h.clock.advance(66_000);
    // Its life is past too by now: a session's key is refused first, what is past the overlap.
    const late = await world.post({ bearer: session.bearer, envelope: past.envelope, idempotencyKey: past.k, key: session.key });
    assert.equal(late.body.code, 'unauthorized', 'past the 65 s');
    const fresh = await sealedBefore();
    assert.equal((await world.post({ bearer: session.bearer, envelope: fresh.envelope, idempotencyKey: fresh.k, key: next })).status, 202, 'the new key');
});

// ------------------------------------------------------------------------------------------------ the revocation, closed at the commit

test('a rotation between the route\'s two statements: 409 stale_epoch with the current epoch, past a byte, no job; the client reseals with the same key, and the job is under the new epoch', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE, epochs: 300 });
    const session = await world.signIn();
    const key = randomUUID();
    const memoryId = newMemoryId();
    world.hooks.afterMask = async () => { await world.rotate(); };
    const raced = await world.ingest(session, CONTENT, { memoryId, idempotencyKey: key });
    assert.equal(raced.status, 409, JSON.stringify(raced.body));
    assert.equal(raced.body.code, 'stale_epoch');
    assert.equal(raced.body.currentEpoch, 301);
    assert.deepEqual([await jobsOf(world), await identitiesOf(world)], [0, 0], 'no job and no identity');
    world.hooks.afterMask = undefined;
    const again = await world.ingest(session, CONTENT, { memoryId, idempotencyKey: key });
    assert.equal(again.status, 202, JSON.stringify(again.body));
    const [job] = await world.h.scratch.sql<Array<{ sealed: { epoch: number } }>>`SELECT sealed FROM core.ingest_jobs WHERE kind = 'page'`;
    assert.equal(job!.sealed.epoch, 301);
});

/** The Space's epoch key of a wrap, and the family's context: what the masker opens a stored blob with. */
function openerOf(world: SealedWorld, purpose: 2 | 4, counter: number, blob: Uint8Array, kid: string) {
    return world.masker.custody.openEpochKey(PROJECT, SPACE, { purpose, space: SPACE, counter, kid, blob }, 'decrypt');
}

test('after the enqueueing: the first stage\'s commit refuses, epoch.reseal in the real masker, the stage writes under the new epoch, which the old key does not open, its passage\'s vector asked once; rotated again while each reseal is on its way, the stage\'s restarts bounded, then its attempt\'s failure, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const first = world.epochWrap();
    const reply = await world.ingest(session, CONTENT);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    await world.rotate();
    const embeddings = embeddingDouble();
    const worker = await world.worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    await worker.ended(3);
    assert.deepEqual(worker.endings.map((e) => [e.state, e.outcome]), [['succeeded', { written: 1 }], ['succeeded', { written: 1 }], ['succeeded', { written: 1 }]], JSON.stringify(worker.endings));
    assert.equal(world.calls.reseal, 1);
    assert.equal(embeddings.requests.filter((r) => r.caller.startsWith('PassageEmbedding_')).length, 1, 'no vector asked again: tags, text and vectors do not depend on the epoch');
    // What is stored is under the new epoch, every piece of every write -- the page's, the brief's, the records' --; the new key opens the
    // page's, the old does not. Every piece of it, in its order: the forms, then the values.
    const all = await world.h.scratch.sql<Array<{ ciphertext: Buffer }>>`SELECT ciphertext FROM core.family_tier3_dictionaries`;
    assert.ok(all.length >= 4, `${all.length} pieces`);
    for (const row of all) assert.equal(new DataView(new Uint8Array(row.ciphertext).buffer).getUint32(1), 1, 'the header\'s epoch');
    const pieces = await world.h.scratch.sql<Array<{ ns: string; piece: number; piece_count: number; memory_id: string; ciphertext: Buffer }>>`
        SELECT ns, piece, piece_count, memory_id, ciphertext FROM core.family_tier3_dictionaries WHERE ns = (SELECT tier3_ns FROM core.passages) ORDER BY piece`;
    const piece = pieces[0];
    const blobs = pieces.map((row) => new Uint8Array(row.ciphertext));
    const context = { workspace: PROJECT, space: SPACE, family: piece!.memory_id, namespace: piece!.ns };
    const current = world.epochWrap();
    const newKey = openerOf(world, 2, current.counter, current.blob, current.kid);
    const opened = openFamilyDictionary(newKey, context, blobs);
    assert.ok(opened.forms.some((form) => form.form?.includes('Zorabel') === true), 'the form to show, opened');
    const [retired] = await world.h.scratch.sql<Array<{ ciphertext: Buffer; key_id: string }>>`SELECT ciphertext, key_id FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND scope = ${SPACE} AND counter = ${first.counter} AND purpose = 4`;
    const oldKey = openerOf(world, 4, first.counter, new Uint8Array(retired!.ciphertext), retired!.key_id);
    assert.throws(() => openFamilyDictionary(oldKey, context, blobs), 'the old key does not open it');
    const values = await world.h.scratch.sql<Array<{ entity_id: string; ciphertext: Buffer }>>`SELECT entity_id, ciphertext FROM core.entity_values`;
    assert.ok(values.length > 0);
    for (const value of values) {
        openRegistryValue(newKey, { workspace: PROJECT, space: SPACE, entity: value.entity_id }, new Uint8Array(value.ciphertext));
        assert.throws(() => openRegistryValue(oldKey, { workspace: PROJECT, space: SPACE, entity: value.entity_id }, new Uint8Array(value.ciphertext)));
    }
    // A world rotating again while each reseal is on its way: a reseal at each of the stage's restarts, STAGE_RESTARTS of them, then the
    // attempt's failure, which the queue tries again -- the stages' rule (services/core/src/worker/sealedJob.test.ts holds it) --, nothing
    // written and the page held for the next attempt.
    const again = await sealedWorld(t, { double: DOUBLE });
    const other = await again.signIn();
    const job = await again.ingest(other, CONTENT);
    assert.equal(job.status, 202);
    await again.rotate();
    again.hooks.afterReseal = async () => { await again.rotate(); };
    const moving = await again.worker(t);
    await moving.ended(1);
    assert.deepEqual(moving.endings.map((e) => [e.state, e.outcome]), [['retried', { failure: 'StageKeptMoving' }]], JSON.stringify(moving.endings));
    assert.equal(again.calls.reseal, STAGE_RESTARTS, 'a reseal at each restart, and no more');
    assert.equal(Number((await again.h.scratch.sql`SELECT count(*)::int AS n FROM core.passages`)[0]!.n), 0);
    assert.deepEqual((await again.h.scratch.sql<Array<{ state: string }>>`SELECT state FROM core.ingest_jobs WHERE job_id = ${job.body.jobId ?? ''}`).map((r) => r.state), ['held']);
});

// ------------------------------------------------------------------------------------------------ the dictionary

/** A content of `n` distinct amounts, each a Tier 3 value of the dictionary. */
const amounts = (n: number) => Array.from({ length: n }, (_, i) => `Paid $${(i + 1).toLocaleString('en-US')}.${String(i % 100).padStart(2, '0')} today.`).join(' ');

/** Distinct amounts, one a line, as many as the content's bounds hold, each a slot of its family's cap in the dictionary: more than one piece
 * holds. With no thousands' separators an amount is a few of the model's tokens; as many as its tokens hold, found by halves. */
function amountsWithin(): { readonly n: number; readonly text: string } {
    const amount = (i: number) => `$${1_000_000_000_000 + i}.${String(i % 90 + 10)}`;
    const lines = Array.from({ length: Math.floor((MAX_CONTENT_UNITS + 1) / (amount(0).length + 1)) }, (_, i) => amount(i));
    let low = 0;
    let high = lines.length;
    while (low < high) {
        const mid = (low + high + 1) >> 1;
        if (contentTokens(lines.slice(0, mid).join('\n')) <= MAX_MODEL_TOKENS) low = mid;
        else high = mid - 1;
    }
    return { n: low, text: lines.slice(0, low).join('\n') };
}

test('the dictionary in k pieces: past one piece two, each opened with its number and its count, a piece taken away refused and never read wrong; a content past the content\'s bound refused by it, before the model and the job', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const within = amountsWithin();
    assert.ok(within.text.length <= MAX_CONTENT_UNITS && contentTokens(within.text) <= MAX_MODEL_TOKENS);
    const many = await world.ingest(session, within.text);
    assert.equal(many.status, 202, JSON.stringify(many.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.deepEqual(worker.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(worker.endings));
    // The page's write's dictionary, its passages' namespace: a brief's or a section's records' derived write has one of its own.
    const pieces = await world.h.scratch.sql<Array<{ ns: string; piece: number; piece_count: number; memory_id: string; ciphertext: Buffer }>>`
        SELECT ns, piece, piece_count, memory_id, ciphertext FROM core.family_tier3_dictionaries WHERE ns IN (SELECT tier3_ns FROM core.passages) ORDER BY piece`;
    assert.ok(pieces.length >= 2, `${pieces.length} piece(s)`);
    for (const piece of pieces) assert.ok(piece.ciphertext.length <= DEFAULT_CAP_BYTES, `a piece of ${piece.ciphertext.length} bytes`);
    assert.deepEqual(pieces.map((piece) => [piece.piece, piece.piece_count]), pieces.map((_, i) => [i + 1, pieces.length]));
    const wrap = world.epochWrap();
    const key = openerOf(world, 2, wrap.counter, wrap.blob, wrap.kid);
    const context = { workspace: PROJECT, space: SPACE, family: pieces[0]!.memory_id, namespace: pieces[0]!.ns };
    const blobs = pieces.map((piece) => new Uint8Array(piece.ciphertext));
    const whole = openFamilyDictionary(key, context, blobs);
    assert.equal(whole.tier3.length, within.n);
    // A piece taken away, or two in another order: refused, never a dictionary that reads otherwise.
    assert.throws(() => openFamilyDictionary(key, context, blobs.slice(1)), 'a piece taken away');
    assert.throws(() => openFamilyDictionary(key, context, [...blobs].reverse()), 'in another order');
    // Past the content's bound, a text meets it first, 413, before the model and any job; within it, every page's dictionary fits its most
    // pieces (the lesson of the wire's bound, below).
    const jobs = await jobsOf(world);
    const asked = world.ner.calls.length;
    const past = await world.ingest(session, amounts(40_000));
    assert.deepEqual([past.status, past.body.code, past.outcome], [413, 'content_too_long', { refusal: 'content_too_long' }], JSON.stringify(past.body));
    assert.equal(world.ner.calls.length, asked, 'the model never asked');
    assert.equal(await jobsOf(world), jobs);
});

/** A write's job as its client reads it, through the job's route the 202's Location names: its state and its outcome. */
async function receiptOf(world: SealedWorld, session: { readonly bearer: string }, reply: SealedAnswer) {
    const read = await world.h.request('GET', reply.headers.get('location')!, { headers: { authorization: `Bearer ${session.bearer}` } });
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const { state, outcome } = read.body as { state: string; outcome?: unknown };
    return { state, outcome };
}

// @lesson -- red with the count left on the page's own job (services/core/src/ingest/document/stageOne.ts, its sum over the pages it
// takes): the first stage's outcome and its job_attempt_ended line say `{ written: 1 }`, and no line of the core's holds the count.
test('a value past 1,024 bytes is redacted and counted, in the job\'s outcome its client reads and on its first stage\'s line, its text nowhere', WAITS, async (t) => {
    const long = `Zorabel ${'Nuvvik'.repeat(200)}`;
    const world = await sealedWorld(t, { double: { names: [{ surface: long, category: 'person' }] } });
    const session = await world.signIn();
    const reply = await world.ingest(session, `Met ${long} yesterday, and Vantoria later.`);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    const worker = await world.worker(t);
    await worker.ended(3);
    assert.deepEqual(worker.endings.map((e) => e.state), ['succeeded', 'succeeded', 'succeeded'], JSON.stringify(worker.endings));
    // The page's job, ended by its version's first stage, which counts what its masker redacted off the page's own seal.
    assert.deepEqual(await receiptOf(world, session, reply), { state: 'succeeded', outcome: { written: 1, redactedLarge: 1 } });
    // And the first stage's attempt, the line the write's ingest is told on: the sum of what the masker redacted of the pages it took.
    const firstStage = worker.endings[0]!;
    assert.deepEqual(firstStage.outcome, { written: 1, redactedLarge: 1 }, 'the first stage\'s outcome');
    // Its job's row, the end the queue keeps of the attempt, counts it too (documentStages.ts, runStage). @lesson -- red with the row's
    // success written without it: { written: 1 } on the row, the line still counting.
    const [row] = await world.h.scratch.sql<Array<{ outcome: unknown }>>`SELECT outcome FROM core.ingest_jobs WHERE job_id = ${firstStage.jobId}`;
    assert.deepEqual(row?.outcome, { written: 1, redactedLarge: 1 }, 'the first stage\'s job, as its row keeps it');
    assert.deepEqual((world.h.lines.find((l) => l.message === 'job_attempt_ended' && l.jobId === firstStage.jobId) as { outcome?: unknown } | undefined)?.outcome,
        { written: 1, redactedLarge: 1 }, 'its line');
    assert.deepEqual(await world.holding('NuvvikNuvvik'), []);
});

test('a page sent again, on the real path and the stages, replaces its document\'s version whole, and the page it does not bring keeps its passage, which names its own write\'s dictionary, open with the real codec; the new page\'s write has its own, and the replaced page\'s is retired', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const sourceDoc = 'pdf_00000000000000c7';
    const page = (n: number) => ({ sourceDoc, pageNumber: String(n), docType: 'pdf' });
    // Two pages sent alone, each a version of its own: the second's set the first's with its page added.
    assert.equal((await world.ingest(session, 'Met Zorabel Nuvvik, who paid $7.25.', { provenance: page(1) })).status, 202);
    assert.equal((await world.ingest(session, 'Vantoria Holdings paid $8.50.', { provenance: page(2) })).status, 202);
    const worker = await world.worker(t);
    await worker.settled();
    const passagesOf = async () => world.h.scratch.sql<Array<{ page: number; version: number; tier3_ns: string }>>`
        SELECT p.page, p.version, p.tier3_ns FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.source_doc = ${sourceDoc} ORDER BY p.ordinal`;
    const before = await passagesOf();
    assert.deepEqual(before.map((p) => [p.page, p.version]), [[1, 2], [2, 2]], JSON.stringify(worker.endings));
    // Page two sent again: a third version, page one carried as the version a reader sees has it, page two the new write's.
    world.h.clock.advance(1);
    assert.equal((await world.ingest(session, 'Met Zorabel Nuvvik again, who paid $9.75.', { provenance: page(2) })).status, 202);
    await worker.settled();
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    const after = await passagesOf();
    assert.deepEqual(after.map((p) => [p.page, p.version]), [[1, 3], [2, 3]]);
    const [kept, renewed] = [after[0]!, after[1]!];
    assert.notEqual(kept.tier3_ns, renewed.tier3_ns, 'two writes, two namespaces');
    assert.equal(kept.tier3_ns, before[0]!.tier3_ns, 'the carried page names its own write');
    const wrap = world.epochWrap();
    const key = openerOf(world, 2, wrap.counter, wrap.blob, wrap.kid);
    const dictionaryOf = async (ns: string) => {
        const pieces = await world.h.scratch.sql<Array<{ memory_id: string; ciphertext: Buffer }>>`SELECT memory_id, ciphertext FROM core.family_tier3_dictionaries WHERE project_id = ${PROJECT} AND ns = ${ns} ORDER BY piece`;
        return openFamilyDictionary(key, { workspace: PROJECT, space: SPACE, family: pieces[0]!.memory_id, namespace: ns }, pieces.map((piece) => new Uint8Array(piece.ciphertext)));
    };
    assert.deepEqual((await dictionaryOf(kept.tier3_ns)).tier3.map((value) => value.value), ['$7.25'], 'its own write\'s value, alive');
    assert.deepEqual((await dictionaryOf(renewed.tier3_ns)).tier3.map((value) => value.value), ['$9.75']);
    // The page replaced: its write's namespace retired with its dictionary, no row naming it.
    const replaced = before[1]!.tier3_ns;
    assert.deepEqual([(await world.h.scratch.sql`SELECT 1 FROM core.tier3_namespaces WHERE ns = ${replaced}`).length,
        (await world.h.scratch.sql`SELECT 1 FROM core.family_tier3_dictionaries WHERE ns = ${replaced}`).length], [0, 0]);
});

/**
 * No client names an id the core mints, the memory id's two forms apart, through the client and the boundary, on the stages: a memory
 * written, its record under an id of the reserved form the core mints (stageThree.ts, recordMemoryId), then written again under its id.
 * What each guard refuses is a test of its own, so that two guards that cover each other each show.
 */
async function sevenWorld(t: TestContext) {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const sql = world.h.scratch.sql;
    const M = newMemoryId();
    assert.equal((await world.ingest(session, 'Met Zorabel Nuvvik, who paid $7.25.', { memoryId: M })).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [{ document_id: documentId }] = await sql<Array<{ document_id: string }>>`SELECT document_id FROM core.documents WHERE source_doc = ${`mem_${M}`}`;
    const records = async () => (await sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memories ORDER BY memory_id`).map((r) => r.memory_id);
    assert.deepEqual(await records(), [recordMemoryId(documentId, 1, 0)], 'the version\'s record, under the id the core minted');
    assert.equal((await world.ingest(session, 'Met Zorabel Nuvvik again, who paid $9.75.', { memoryId: M })).status, 202);
    await worker.ended(6);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings));
    assert.deepEqual(await records(), [recordMemoryId(documentId, 2, 0)], 'the next version\'s record, the one before replaced with its version');
    const held = async () => ({
        rows: await records(), passages: Number((await sql`SELECT count(*)::int AS n FROM core.passages`)[0]!.n),
        jobs: Number((await sql`SELECT count(*)::int AS n FROM core.ingest_jobs`)[0]!.n), identities: await identitiesOf(world),
        bound: (await sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memory_ids ORDER BY memory_id`).map((r) => r.memory_id),
        namespaces: (await sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces ORDER BY ns`).map((r) => r.ns),
    });
    /** A page through the client, on the real transport to the world's listener, or with a send that sends nothing. */
    const throughClient = (memoryId: string, transport: 'real' | 'none') => {
        let sends = 0;
        const run = ingestDocument({
            origin: ORIGIN, projectId: PROJECT, spaceId: SPACE, bearer: session.bearer, clientKey: session.key, ingressKey: world.ingress, sourceDoc: 'pdf_00000000000000f7',
            pages: [{ content: 'Met Zorabel Nuvvik, under an id the core mints.', memoryId }], wait: async () => undefined, now: world.h.clock.now,
            send: async (request) => {
                sends += 1;
                if (transport === 'none') throw new Error('TEST: nothing is sent');
                const response = await fetch(`${world.server.url}${request.target}`, { method: request.method, headers: request.headers, body: request.body });
                const text = await response.text();
                return { status: response.status, headers: response.headers, body: text === '' ? {} : JSON.parse(text) as unknown };
            },
        });
        return run.then(() => ({ sent: sends, refused: null as unknown }), (error: unknown) => ({ sent: sends, refused: error }));
    };
    const targets: ReadonlyArray<readonly [string, string]> = [
        [recordMemoryId(documentId, 2, 0), 'a record\'s id, a row'], [recordMemoryId(documentId, 1, 0), 'a record\'s id of the version before, its row replaced'],
        [recordMemoryId(documentId, 2, 1), 'a record\'s id past its version\'s records'], [`8${'0'.repeat(31)}`, 'the reserved form\'s first id'],
    ];
    return { world, session, held, throughClient, targets };
}

test('an id the core mints, the client\'s guard: a caller\'s memory id of the reserved form -- a derived id, a kept id, the form\'s first -- refused by the client, a TypeError, nothing sent', WAITS, async (t) => {
    const { throughClient, targets } = await sevenWorld(t);
    for (const [memoryId, what] of targets) {
        const { sent, refused } = await throughClient(memoryId, 'none');
        assert.ok(refused instanceof TypeError && /first digit 0 to 7/.test(refused.message), `${what}: the client refuses it: ${String(refused)}`);
        assert.equal(sent, 0, `${what}: nothing sent`);
    }
});

test('an id the core mints, the route\'s guard: the same ids sealed by hand, as no client of ours sends them, refused by the masker before the model, 400 memory_id_reserved, nothing of them written anywhere; the client\'s form\'s last id admitted', WAITS, async (t) => {
    const { world, session, held, targets } = await sevenWorld(t);
    for (const [memoryId, what] of targets) {
        const before = await held();
        const asked = world.ner.calls.length;
        const raw = await world.ingest(session, 'Met Zorabel Nuvvik, under an id the core mints.', { memoryId });
        assert.deepEqual([raw.status, raw.body.code, raw.outcome], [400, 'memory_id_reserved', { refusal: 'memory_id_reserved' }], `${what}: ${JSON.stringify(raw.body)}`);
        assert.equal(lastMaskerLine(world).refusal, 'memory_id_reserved', `${what}: the masker's refusal`);
        assert.equal(world.ner.calls.length, asked, `${what}: refused before the model read a word`);
        assert.deepEqual(await held(), before, `${what}: nothing of it written`);
    }
    const own = await world.ingest(session, 'Met Zorabel Nuvvik once more.', { memoryId: `7${'f'.repeat(31)}` });
    assert.equal(own.status, 202, JSON.stringify(own.body));
    assert.match(own.memoryId, CLIENT_MEMORY_ID);
});

/** What a refused write may not move: the jobs, the ids bound, the identities, the namespaces and the rows. */
async function heldOf(world: SealedWorld) {
    const sql = world.h.scratch.sql;
    return {
        jobs: (await sql<Array<{ job_id: string }>>`SELECT job_id FROM core.ingest_jobs ORDER BY job_id`).map((r) => r.job_id),
        bound: (await sql<Array<{ memory_id: string }>>`SELECT memory_id FROM core.memory_ids ORDER BY memory_id`).map((r) => r.memory_id),
        identities: await identitiesOf(world),
        namespaces: (await sql<Array<{ ns: string }>>`SELECT ns FROM core.tier3_namespaces ORDER BY ns`).map((r) => r.ns),
        rows: Number((await sql`SELECT count(*)::int AS n FROM core.memories`)[0]!.n),
    };
}

test('what the request alone decides comes before its key, on the sealed route: under a key that names a job, another request whose memory id is of the reserved form is refused by the masker on the fingerprint\'s call, 400 memory_id_reserved, nothing written; one of a client\'s form by its key, 422; the same request asked again, the first time\'s job', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const key = randomUUID();
    const M = newMemoryId();
    const first = await world.ingest(session, CONTENT, { memoryId: M, idempotencyKey: key });
    assert.equal(first.status, 202, JSON.stringify(first.body));
    const again = await world.ingest(session, CONTENT, { memoryId: M, idempotencyKey: key });
    assert.deepEqual([again.status, again.body.repeated, again.body.jobId], [202, true, first.body.jobId], JSON.stringify(again.body));
    const before = await heldOf(world);
    const fingerprints = world.calls.fingerprint;
    const reserved = await world.ingest(session, CONTENT, { memoryId: inReservedForm(M), idempotencyKey: key });
    assert.deepEqual([reserved.status, reserved.body.code, reserved.outcome], [400, 'memory_id_reserved', { refusal: 'memory_id_reserved' }], JSON.stringify(reserved.body));
    assert.equal(world.calls.fingerprint, fingerprints + 1, 'refused on the fingerprint\'s call, the key having named its job');
    assert.equal(lastMaskerLine(world).refusal, 'memory_id_reserved');
    assert.deepEqual(await heldOf(world), before, 'nothing of it written');
    const another = await world.ingest(session, `${CONTENT} And more.`, { memoryId: M, idempotencyKey: key });
    assert.deepEqual([another.status, another.body.code], [422, 'idempotency_key_reused'], JSON.stringify(another.body));
});

test('the core\'s reader behind the masker, on the sealed route: a masker\'s answer whose memory id is of the reserved form is the client\'s to correct, passed on 400 memory_id_reserved, never the 500 of an answer the contract does not take, nothing of it written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, CONTENT)).status, 202, 'the control: an honest write');
    const before = await heldOf(world);
    // A masker that would let a reserved id through: its answer rewritten between the masker and the route.
    world.hooks.onMasked = async (answer) => { (answer.request as { memoryId: string }).memoryId = `8${'0'.repeat(31)}`; };
    const reply = await world.ingest(session, CONTENT);
    world.hooks.onMasked = undefined;
    assert.deepEqual([reply.status, reply.body.code, reply.outcome], [400, 'memory_id_reserved', { refusal: 'memory_id_reserved' }], JSON.stringify(reply.body));
    assert.deepEqual(await heldOf(world), before, 'nothing of it written');
});

test('an id the core mints, the two guards together: through the client on the real transport, whichever refuses the id, the client or the route, nothing of it is written', WAITS, async (t) => {
    const { held, throughClient, targets } = await sevenWorld(t);
    for (const [memoryId, what] of targets) {
        const before = await held();
        const { refused } = await throughClient(memoryId, 'real');
        const by = refused instanceof TypeError ? 'the client' : (refused as { code?: unknown } | null)?.code === 'memory_id_reserved' ? 'the route' : String(refused);
        assert.ok(by === 'the client' || by === 'the route', `${what}: refused by one guard or the other: ${by}`);
        assert.deepEqual(await held(), before, `${what}: nothing of it written`);
    }
});

// ------------------------------------------------------------------------------------------------ what the route hands the masker

test('the known identities: a name the registry knows is handed with its saved type, which its tag keeps, at the first statement\'s cost and no statement more; the model reads each write once', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    const asked = (from: number) => world.ner.calls.slice(from).map((call) => call.kind);
    assert.deepEqual(asked(0), ['detect'], 'the first time, one call that reads the text');
    let carried: IngestMaskRequest['knownIdentities'] = [];
    world.hooks.beforeMask = (request) => { carried = request.knownIdentities; return request; };
    const from = world.ner.calls.length;
    const relay = world.h.relay!.counts();
    assert.equal((await world.ingest(session, 'Zorabel Nuvvik called Vantoria Holdings again.')).status, 202);
    assert.deepEqual(asked(from), ['detect'], 'and again, nothing asked of a known name');
    assert.deepEqual(carried.map((known) => known.type).sort(), ['ORGANIZATION', 'PERSON'], 'names, with their saved types');
    assert.equal(world.h.relay!.counts().roundTrips - relay.roundTrips, 4, 'no round trip more');
    // A correction of the saved type is what the next proposal says, its tag the type saved.
    await world.h.scratch.sql`UPDATE core.entity_identity SET entity_type = 'ORGANIZATION', type_version = 2 WHERE project_id = ${PROJECT} AND entity_type = 'PERSON'`;
    const reply = await world.ingest(session, 'Zorabel Nuvvik called.');
    assert.equal(reply.status, 202);
    const [job] = await world.h.scratch.sql<Array<{ request: { source: { content: string } } }>>`SELECT request FROM core.ingest_jobs WHERE job_id = ${reply.body.jobId as string}`;
    assert.match(job!.request.source.content, /\[ORGANIZATION_[0-9a-f]{16}\]/);
});

test('every root in service, one per kid: the masker opens the one it holds, whatever the row\'s order, and the stamp names the root\'s generation', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const own = (await world.h.scratch.sql<Array<{ counter: number; key_id: string }>>`SELECT counter, key_id FROM core.enclave_wraps WHERE project_id = ${PROJECT} AND purpose = 1`)[0]!;
    // A second root in service under a kid this masker does not hold, as during a rotation of K_wrap: ordered first by the statement.
    const stranger = '0'.repeat(43);
    await world.h.scratch.sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext) VALUES (${PROJECT}, 1, NULL, '', ${own.counter}, ${stranger}, ${Buffer.alloc(60, 3)})`;
    let carried: IngestMaskRequest['roots'] = [];
    world.hooks.beforeMask = (request) => { carried = request.roots; return request; };
    const reply = await world.ingest(session, CONTENT);
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    assert.deepEqual(carried.map((root) => root.kid).sort(), [stranger, own.key_id].sort(), 'every root in service');
    const [namespace] = await world.h.scratch.sql<Array<{ masked_by: string }>>`SELECT masked_by FROM core.tier3_namespaces`;
    assert.equal((JSON.parse(namespace!.masked_by) as { rootGeneration: number }).rootGeneration, own.counter, 'the root\'s generation in the stamp');
});

test('what the client sent and the contract holds is the client\'s to correct, never a 500: half a page, a text no row can hold, more identities than a row takes', WAITS, async (t) => {
    // Half a page is the masker's refusal, as the core's contract reads it, before any detector: never a page the model reads and the core
    // then refuses.
    // Full names a reader takes for persons, the real model too: 26 first names by 24 surnames, 624 distinct. The real model finds some 96% of a
    // list's names (520 make 500 identities on it, within 512), so the list is past 512 on it as on the double.
    const FIRST = ['Abigail', 'Bartholomew', 'Cecilia', 'Desmond', 'Eloise', 'Fitzgerald', 'Genevieve', 'Horatio', 'Imogen', 'Jasper', 'Katarina', 'Leopold', 'Marisol', 'Nathaniel', 'Ophelia', 'Percival', 'Rosalind', 'Sebastian', 'Theodora', 'Ulysses', 'Valentina', 'Wilhelmina', 'Xavier', 'Yolanda', 'Zachariah', 'Beatrix'];
    const LAST = ['Abernathy', 'Blackwood', 'Carrington', 'Davenport', 'Ellsworth', 'Fairbanks', 'Grantham', 'Hollister', 'Iverson', 'Jefferies', 'Kingsley', 'Lockhart', 'Montague', 'Northcott', 'Oakley', 'Pemberton', 'Quimby', 'Rutherford', 'Sinclair', 'Thornbury', 'Underwood', 'Vandermeer', 'Whitmore', 'Yardley'];
    const many = FIRST.flatMap((first) => LAST.map((last) => `${first} ${last}`));
    assert.equal(new Set(many).size, 624);
    const world = await sealedWorld(t, { double: { names: many.map((surface) => ({ surface, category: 'person' as const })) } });
    const session = await world.signIn();
    const named = world.ner.calls.length;
    const half = await world.ingest(session, 'Met someone.', { provenance: { sourceDoc: 'pdf_0123456789abcdef' } });
    assert.deepEqual([half.status, half.body.code, half.outcome], [400, 'envelope_invalid', { refusal: 'payload_invalid', place: '/provenance/sourceDoc' }], JSON.stringify([half.body, half.outcome]));
    assert.equal(world.ner.calls.length, named, 'refused before the model read the page');
    const nul = await world.ingest(session, 'Met some\u0000one.');
    assert.equal(nul.status, 400, JSON.stringify([nul.body, nul.outcome]));
    assert.equal(nul.body.code, 'unstorable_text');
    const crowded = await world.ingest(session, many.join(', '));
    assert.equal(crowded.status, 413, JSON.stringify(crowded.body));
    assert.deepEqual([crowded.body.code, crowded.body.issues], ['content_too_long', [{ path: '/content', code: 'too_many_identities' }]]);
    assert.deepEqual(crowded.outcome, { refusal: 'too_many_identities' });
    assert.equal(world.calls.mask, 3);
    assert.equal(lastMaskerLine(world).refusal, 'too_many_identities', 'refused by the masker, before it sealed a value');
    assert.equal(await jobsOf(world), 0);
});

test('@lesson the provenance inside the envelope: a connector\'s text is refused and leaves nothing anywhere, any shape; a page reaches its document\'s columns and its passage\'s, and the same scan finds it', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const canary = 'Zorabelcanary';
    // A member it does not take is said by its place, and one of a page's by its name.
    const unknown = { path: '/provenance', code: 'unrecognized_keys', position: 0 } as const;
    for (const [provenance, place] of [
        [{ source: 'drive', externalId: `${canary}-id` }, unknown], [{ source: canary, externalId: 'x' }, unknown], [{ source: 'drive', externalId: 'x', container: `${canary} folder` }, unknown],
        [{ source: 'drive', externalId: 'x', sourceUrl: `https://example.test/${canary}` }, unknown], [{ source: 'drive', externalId: 'x', titleBlob: `${canary}'s contract` }, unknown],
        ...['sourceDoc', 'pageNumber', 'docType'].map((member) => [{ [member]: canary }, { path: `/provenance/${member}`, code: 'payload_invalid' }] as const),
        [{ any: canary }, unknown], [{ nested: { sourceDoc: canary } }, unknown], [{ number: 1e999 }, unknown],
    ] as const) {
        const reply = await world.ingest(session, 'Met someone.', { provenance });
        assert.deepEqual([reply.status, reply.body.code, reply.body.issues, reply.outcome], [400, 'envelope_invalid', [payloadIssue('ingest', place)], { refusal: 'payload_invalid', place: place.path }], JSON.stringify(provenance));
    }
    assert.deepEqual([await world.holding(canary), await jobsOf(world)], [[], 0]);
    assert.equal(world.ner.calls.length, 0, 'no model paid for what is refused');
    const page = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '2', docType: 'pdf' };
    const honest = await world.ingest(session, 'Met someone.', { provenance: page });
    assert.equal(honest.status, 202, JSON.stringify(honest.body));
    assert.ok((await world.holding(page.sourceDoc)).includes('core.ingest_jobs'), 'the positive control: the scan that found nothing above finds what does travel');
    const worker = await world.worker(t);
    await worker.ended(3);
    // The page of its writer's document by the client's id: the document's row names it, its passage the page's number.
    const [row] = await world.h.scratch.sql<Array<{ source_doc: string; page: number }>>`SELECT d.source_doc, p.page FROM core.passages p JOIN core.documents d USING (project_id, document_id)`;
    assert.deepEqual([row!.source_doc, row!.page], [page.sourceDoc, 2]);
});

// @lesson -- red without the payload's replaces (services/masker/src/envelope/payload.ts), the masked body's (packages/masker-wire,
// maskedIngestBody) or the replacement on the first statement's job (sealedIngestFacts.ts, carriedParts): the masker refuses the payload, the
// core binds nothing, or the request asked again is answered with no word of it; red with the masker taking a replacement of no form
// (payload.ts, isReplaces): it masks what no core reads.
test('@lesson a memory that replaces another on the sealed route: bound in its 2 statements and 4 round trips, which its 202 says, and asked again the first statement\'s job says it, no second statement; a memory none holds not bound; one of no form, or beside a page\'s provenance, the masker\'s 400, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const worker = await world.worker(t);
    const replaced = await world.ingest(session, 'TEST The lease ends in May.');
    assert.equal(replaced.status, 202, JSON.stringify(replaced.body));
    await worker.ended(3);
    const document = (replaced.body as { readonly documentId: string }).documentId;
    const key = randomUUID();
    const relay = world.h.relay!;
    const before = relay.counts();
    world.h.log.clear();
    const first = await world.ingest(session, 'TEST The lease ends in June.', { idempotencyKey: key, replaces: { document, because: 'changed' } });
    assert.deepEqual([first.status, first.body.replacement], [202, 'bound'], JSON.stringify(first.body));
    const after = relay.counts();
    assert.deepEqual({ statements: statements(world).length, roundTrips: after.roundTrips - before.roundTrips }, { statements: 2, roundTrips: 4 },
        'as a write that names none: the memory replaced read in its second statement');
    world.h.log.clear();
    const again = await world.ingest(session, 'TEST The lease ends in June.', { idempotencyKey: key, memoryId: first.memoryId, replaces: { document, because: 'changed' } });
    assert.deepEqual(again.body, { ...first.body, state: again.body.state, repeated: true });
    assert.equal(statements(world).length, 1, 'the first statement alone');
    const none = await world.ingest(session, 'TEST The deposit is paid.', { replaces: { document: `doc_${'0'.repeat(32)}`, because: 'wrong' } });
    assert.deepEqual([none.status, none.body.replacement], [202, 'unbound']);
    const jobs = await jobsOf(world);
    const unformed = await world.ingest(session, 'TEST The lease ends in July.', { replaces: { document: `mem_${'a'.repeat(32)}`, because: 'changed' }, replacesHeader: null });
    assert.deepEqual([unformed.status, unformed.body.code, unformed.outcome], [400, 'envelope_invalid', { refusal: 'payload_invalid', place: '/replaces' }], 'a memory\'s id for its document');
    const page = { sourceDoc: 'pdf_0123456789abcdef', pageNumber: '1', docType: 'pdf' };
    const beside = await world.ingest(session, 'TEST Page one of the lease.', { provenance: page, replaces: { document, because: 'changed' } });
    assert.deepEqual([beside.status, beside.body.code, beside.outcome], [400, 'envelope_invalid', { refusal: 'payload_invalid', place: '/replaces' }]);
    assert.equal(await jobsOf(world), jobs, 'nothing written');
});

/** A 202's or a refusal's words, the ids of its job and its document aside: what tells a memory apart from another to its writer. */
const wordsOf = (answer: SealedAnswer) => ({ status: answer.status, body: { ...answer.body, jobId: undefined, documentId: undefined, version: undefined }, outcome: answer.outcome === undefined
    ? undefined : { ...answer.outcome, jobId: undefined, documentId: undefined } });

// @lesson -- red with the replaced memory read in the write's Space alone, or in every Space of the project (sealedIngestRoute.ts and
// readerView.ts, replacedSpaces; maskedIngest.ts, replacedIn): a memory its writer reads in another Space not bound, or one of a Space it may
// not read bound or told apart; red with its Space's candidate read on a write that names no memory (sealedIngestFacts.ts): a write paid for it.
test('@lesson a memory its writer reads in another Space is bound, at its version or none named, a version moved refused; one of a Space it may not read answered as one none holds, by its code, its words and its statements', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const member = await world.signIn();
    const stranger = await world.signIn('stranger');
    const other = await spaceOf(world, 'other', [SUBJECT]);
    const third = await spaceOf(world, 'third', ['stranger']);
    const worker = await world.worker(t);
    const readable = await world.ingest(member, 'TEST The depot of the other Space opens at nine.', { space: other });
    const unreadable = await world.ingest(stranger, 'TEST The depot of the third Space opens at nine.', { space: third, publishToSpace: true });
    assert.deepEqual([readable.status, unreadable.status], [202, 202], JSON.stringify([readable.body, unreadable.body]));
    await worker.ended(6);
    const documentOf = (answer: SealedAnswer) => (answer.body as { readonly documentId: string }).documentId;
    const relay = world.h.relay!;
    const write = async (document: string, version?: number) => {
        world.h.log.clear();
        const before = relay.counts();
        const answer = await world.ingest(member, 'TEST The depot now opens at ten.', { replaces: { document, because: 'changed', ...(version === undefined ? {} : { version }) } });
        return { answer, statements: statements(world), roundTrips: relay.counts().roundTrips - before.roundTrips };
    };
    const bound = await write(documentOf(readable));
    assert.deepEqual([bound.answer.status, bound.answer.body.replacement, bound.statements.length, bound.roundTrips], [202, 'bound', 2, 4], JSON.stringify(bound.answer.body));
    assert.deepEqual([(await write(documentOf(readable), 1)).answer.body.replacement, (await write(documentOf(readable), 2)).answer.body.code], ['bound', 'replaces_version_moved']);
    const none = `doc_${'0'.repeat(32)}`;
    const [hidden, absent] = [await write(documentOf(unreadable)), await write(none)];
    assert.deepEqual(wordsOf(hidden.answer), wordsOf(absent.answer), 'one of a Space it may not read, as one none holds');
    assert.equal(hidden.answer.body.replacement, 'unbound');
    assert.deepEqual([hidden.statements.length, hidden.roundTrips, hidden.statements[1]], [absent.statements.length, absent.roundTrips, absent.statements[1]], 'the same statements');
    const [hiddenAt, absentAt] = [await write(documentOf(unreadable), 1), await write(none, 1)];
    assert.deepEqual([wordsOf(hiddenAt.answer), hiddenAt.answer.body.code], [wordsOf(absentAt.answer), 'replaces_version_moved'], 'a version named of either, refused alike');
    // The control: the same memory, its writer a member of its Space too, bound.
    await rows(world.h).member(PROJECT, third, SUBJECT);
    assert.equal((await write(documentOf(unreadable))).answer.body.replacement, 'bound');
    // A write that names none reads no candidate: its first statement as it is.
    world.h.log.clear();
    assert.equal((await world.ingest(member, 'TEST The depot closes at six.')).status, 202);
    assert.ok(!/"core"\."documents"/.test(statements(world)[0] ?? ''), 'no document read before the masking');
});

// @lesson -- red with the sealed route's first statement answering a write's replacement by its job's binding alone (sealedIngestFacts.ts, carriedParts'
// `replaced`, under a session and under a key; ingestJobs.ts, replacedThere): asked again, a write whose bound memory is gone, the deletion's settling
// never having reached its job, answered bound.
test('@lesson a write asked again on the sealed route, under a session and under a key, whose bound memory is gone with no settling that reached its job: unbound, from its job', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const member = await world.signIn();
    const worker = await world.worker(t);
    const memory = await world.ingest(member, 'TEST The depot opens at nine.', { publishToSpace: true });
    assert.equal(memory.status, 202, JSON.stringify(memory.body));
    await worker.ended(3);
    const document = (memory.body as { readonly documentId: string }).documentId;
    const key = await world.issueKey({ spaceIds: [SPACE], readSpaceIds: [SPACE], operations: ['ingest', 'search'] });
    const asked = [];
    for (const asker of [member, key]) {
        const request = { memoryId: newMemoryId(), idempotencyKey: randomUUID(), replaces: { document, because: 'changed' as const } };
        const first = await world.ingest(asker, 'TEST The depot now opens at ten.', request);
        assert.deepEqual([first.status, first.body.replacement], [202, 'bound'], JSON.stringify(first.body));
        asked.push({ asker, request });
    }
    // Their stages run, the memory then gone as a write that escaped its deletion's settling meets it: its row taken, its jobs' binding left.
    await worker.settled();
    await world.h.scratch.sql`DELETE FROM core.documents WHERE document_id = ${document}`;
    for (const { asker, request } of asked) {
        const again = await world.ingest(asker, 'TEST The depot now opens at ten.', request);
        assert.deepEqual([again.status, again.body.replacement], [202, 'unbound'], JSON.stringify(again.body));
    }
});

// @lesson -- red with a key's request gate given no read cone (kernel-authorization, keyCallerOf): a memory published in its read cone not
// bound; red with its end user's gate given the read cone (keyCallerOf, sealedIngestRoute.ts) or the gate unread (readerView.ts): her write,
// or a key's past its cones, told apart from one none holds by its statements, which her reader's rule (memoryRead.ts) keeps unbound; red
// with a key's candidate read on a write that names none (sealedIngestFacts.ts, readSealedIngestFactsUnderApiKey): its write paid for it.
test('@lesson a key reads a memory it replaces in its cones alone: one published in a Space of its read cone bound; one of a Space its cones do not reach as one none holds; a request in its end user\'s name in its write cone alone', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const member = await world.signIn();
    const other = await spaceOf(world, 'other', [SUBJECT]);
    const worker = await world.worker(t);
    const published = await world.ingest(member, 'TEST The depot of the other Space opens at nine.', { space: other, publishToSpace: true });
    assert.equal(published.status, 202, JSON.stringify(published.body));
    await worker.ended(3);
    const document = (published.body as { readonly documentId: string }).documentId;
    const reaching = await world.issueKey({ spaceIds: [SPACE], readSpaceIds: [other], operations: ['ingest', 'search'] });
    const short = await world.issueKey({ spaceIds: [SPACE], readSpaceIds: [], operations: ['ingest', 'search'] });
    const endUser = await world.endUser();
    const write = (asker: { readonly bearer: string; readonly key: Awaited<ReturnType<SealedWorld['signIn']>>['key'] }, replaced: string, as?: string) =>
        world.ingest(asker, 'TEST The depot now opens at ten.', { replaces: { document: replaced, because: 'changed' }, ...(as === undefined ? {} : { endUser: as }) });
    const none = `doc_${'0'.repeat(32)}`;
    assert.equal((await write(reaching, document)).body.replacement, 'bound', 'its read cone reaches the Space');
    // Answered as one none holds by its words and its time: the same statements, in the same words, and the same round trips.
    const relay = world.h.relay!;
    const told = async (...asked: Parameters<typeof write>) => {
        world.h.log.clear();
        const before = relay.counts().roundTrips;
        const answer = await write(...asked);
        return { words: wordsOf(answer), statements: statements(world), roundTrips: relay.counts().roundTrips - before };
    };
    assert.deepEqual(await told(short, document), await told(short, none), 'its cones reach it not: as one none holds');
    assert.deepEqual(await told(reaching, document, endUser), await told(reaching, none, endUser), 'in her name, its write cone alone');
    // A key's write that names none reads no candidate: its first statement as it is, no document read before the masking.
    world.h.log.clear();
    assert.equal((await world.ingest(reaching, 'TEST The depot closes at six.')).status, 202);
    assert.ok(!/"core"\."documents"/.test(statements(world)[0] ?? ''), 'a key\'s write naming none: no document read before the masking');
});

// @lesson -- red without the header's grammar held before any statement, or the masked replacement held to it (sealedIngestRoute.ts): a name
// of no form reaches a statement, or a write is received whose candidate was read for another memory than it replaces, or for none.
test('@lesson GB-Replaces names the memory the payload replaces: of no form, 400 before any statement; another than the payload\'s, one beside a payload that names none, or none beside a payload that names one, 400 replaces_mismatch, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const member = await world.signIn();
    const replaces = { document: `doc_${'1'.repeat(32)}`, because: 'changed' };
    world.h.log.clear();
    const unformed = await world.ingest(member, 'TEST The depot opens at ten.', { replaces, replacesHeader: `mem_${'1'.repeat(32)}` });
    assert.deepEqual([unformed.status, unformed.body.issues, statements(world).length], [400, [{ in: 'header', name: 'gb-replaces', code: 'malformed_replaces' }], 0]);
    const jobs = await jobsOf(world);
    const mismatch = { status: 400, issues: [{ in: 'header', name: 'gb-replaces', code: 'replaces_mismatch' }] };
    for (const [why, over] of [['another', { replaces, replacesHeader: `doc_${'2'.repeat(32)}` }], ['none in the payload', { replacesHeader: replaces.document }],
        ['none in the header', { replaces, replacesHeader: null }]] as const) {
        const answer = await world.ingest(member, 'TEST The depot opens at ten.', over);
        assert.deepEqual({ status: answer.status, issues: answer.body.issues }, mismatch, why);
    }
    assert.equal(await jobsOf(world), jobs, 'nothing written');
    // The control: the payload's own, as the SDKs send it.
    assert.deepEqual([(await world.ingest(member, 'TEST The depot opens at ten.', { replaces })).body.replacement], ['unbound']);
});

// @lesson -- red with a key's gate deciding a search's whatever its operations, or refusing one that may chat (readerView.ts, replacedSpaces): a
// key given neither bound a memory a member published in its cone, or told it from none, and one that may chat bound none; red with the
// self check read off the replaced row (maskedIngest.ts, replace_decided): a key that reads nothing named its own memory unbound; red with a
// key's first statement reading either column of its job's binding as none (sealedIngestFacts.ts, readSealedIngestFactsUnderApiKey): a
// write asked again under its key said another word than its first 202.
test('@lesson a key not given search reads nothing: a memory a member published in its read cone not bound, as one none holds, and with its version named the same 409; a key given search or chat binds it; its own memory named refused whatever it reads; either key\'s write asked again under its key answers its first 202', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const member = await world.signIn();
    const worker = await world.worker(t);
    const published = await world.ingest(member, 'TEST The lease ends in May.', { publishToSpace: true });
    assert.equal(published.status, 202, JSON.stringify(published.body));
    await worker.ended(3);
    const document = (published.body as { readonly documentId: string }).documentId;
    const answered = (reply: SealedAnswer) => [reply.status, reply.body.replacement ?? reply.body.code];
    const answersOf = async (key: Parameters<SealedWorld['ingest']>[0], named: string) => [
        answered(await world.ingest(key, 'TEST The lease ends in June.', { replaces: { document: named, because: 'wrong' } })),
        answered(await world.ingest(key, 'TEST The lease ends in June.', { replaces: { document: named, because: 'wrong', version: 1 } })),
    ];
    const ingestOnly = await world.issueKey({ operations: ['ingest'], readSpaceIds: [SPACE] });
    const none = [[202, 'unbound'], [409, 'replaces_version_moved']];
    assert.deepEqual([await answersOf(ingestOnly, document), await answersOf(ingestOnly, `doc_${'0'.repeat(32)}`)], [none, none]);
    const searching = await world.issueKey({ operations: ['ingest', 'search'], readSpaceIds: [SPACE] });
    assert.deepEqual(await answersOf(searching, document), [[202, 'bound'], [202, 'bound']], 'the control: a key that reads there binds it');
    const chatting = await world.issueKey({ operations: ['ingest', 'chat'], readSpaceIds: [SPACE] });
    assert.deepEqual(await answersOf(chatting, document), [[202, 'bound'], [202, 'bound']], 'a key that may chat reads there too');
    // Its own memory, written again under its id: refused, the check reading nothing.
    const own = await world.ingest(ingestOnly, 'TEST The key\'s own note.');
    const ownDocument = (own.body as { readonly documentId: string }).documentId;
    const itself = (version?: number) => world.ingest(ingestOnly, 'TEST The key\'s own note, again.', { memoryId: own.memoryId,
        replaces: { document: ownDocument, because: 'wrong', ...(version === undefined ? {} : { version }) } });
    assert.deepEqual([answered(await itself()), answered(await itself(1))], [[422, 'replaces_itself'], [422, 'replaces_itself']]);
    // A key's write asked again under its key: the 202 its first statement's job gives, as the first said it.
    const askedAgain = async (key: Parameters<SealedWorld['ingest']>[0], replaces: { readonly document: string; readonly because: string }) => {
        const first = await world.ingest(key, 'TEST The lease ends in July.', { replaces });
        const again = await world.ingest(key, 'TEST The lease ends in July.', { idempotencyKey: first.idempotencyKey, memoryId: first.memoryId, replaces });
        assert.deepEqual(again.body, { ...first.body, state: again.body.state, repeated: true }, replaces.because);
        return again.body.replacement;
    };
    assert.deepEqual([await askedAgain(ingestOnly, { document, because: 'wrong' }), await askedAgain(searching, { document, because: 'changed' })], ['unbound', 'bound']);
});

// @lesson -- red without the sealed route handing the door its first statement's mandate (sealedIngestRoute.ts, administersProject): the
// project's owner's write and a member's read alike, or a key's held one; red with an administrator's grant read as none, or one revoked
// read as live.
test('@lesson the sealed route keeps whether its writer held the project\'s mandate on its first statement\'s facts: the owner\'s write, kept; an administrator\'s by a live grant, kept; one whose grant was revoked, a member\'s and a key\'s, none', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const mandate = async (reply: SealedAnswer) => {
        assert.equal(reply.status, 202, JSON.stringify(reply.body));
        return (await world.h.scratch.sql<Array<{ administered: boolean }>>`SELECT administered FROM core.ingest_jobs WHERE job_id = ${String(reply.body.jobId)}`)[0]!.administered;
    };
    const keys = apiKeyWorld(world.h.scratch);
    await keys.admin(PROJECT, 'administrator', 'owner');
    await keys.admin(PROJECT, 'revoked-administrator', 'owner');
    await rows(world.h).member(PROJECT, SPACE, 'revoked-administrator');
    await world.h.scratch.sql`UPDATE core.project_admins SET revoked_at = now(), revoked_by = 'owner' WHERE project_id = ${PROJECT} AND subject = 'revoked-administrator'`;
    const owner = await world.signIn('owner');
    const administrator = await world.signIn('administrator');
    const revoked = await world.signIn('revoked-administrator');
    const member = await world.signIn();
    const key = await world.issueKey();
    assert.deepEqual([await mandate(await world.ingest(owner, 'TEST The owner\'s note.')), await mandate(await world.ingest(administrator, 'TEST The administrator\'s note.')),
        await mandate(await world.ingest(revoked, 'TEST The revoked administrator\'s note.')), await mandate(await world.ingest(member, 'TEST The member\'s note.')),
        await mandate(await world.ingest(key, 'TEST The key\'s note.'))], [true, true, false, false, false]);
});

test('an envelope of another phase is the client\'s 400 at the envelope\'s reader, before any statement or call, never the core\'s alarm', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const sid = createHash('sha256').update(session.bearer).digest('hex');
    world.h.log.clear();
    for (const phase of ['person_choice', 'CREATE', 'x', 'rehydrate']) {
        const k = randomUUID();
        const envelope = sealByHand({ to: world.ingress, header: { ...honestHeader({ ws: PROJECT, sp: [SPACE], sid, idk: k, now: Math.floor(world.h.clock.now() / 1000) }), ph: phase }, payload: { memoryId: newMemoryId(), content: CONTENT } });
        const reply = await world.post({ bearer: session.bearer, envelope, idempotencyKey: k, key: session.key });
        assert.deepEqual([reply.status, reply.body.code, reply.outcome], [400, 'envelope_invalid', { refusal: 'envelope_malformed' }], phase);
    }
    assert.deepEqual([world.calls.mask, statements(world).length], [0, 0]);
});

test('@lesson a GB-End-User on a session is the client\'s 400, its issue end_user_of_a_key, and the line keeps that reason, no field of it refused', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, 'A plain review sentence.')).status, 202, 'the control: the same ingest with no GB-End-User');
    const idempotencyKey = randomUUID();
    const envelope = await world.seal(session.bearer, { memoryId: newMemoryId(), content: 'A plain review sentence.' }, { idempotencyKey });
    const endUser = 'ReviewEndUserCanary';
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: TARGET, endUser });
    // world.post holds the central logger to no field refused: a refusal its table does not list is written "unlisted" and counted one.
    const reply = await world.post({ bearer: session.bearer, envelope, proof, idempotencyKey, headers: { 'gb-end-user': endUser } });
    assert.deepEqual([reply.status, reply.body.code, reply.outcome], [400, 'invalid_request', { refusal: 'end_user_of_a_key' }], JSON.stringify(reply.body));
    assert.equal((reply.body as { issues?: Array<{ code?: string }> }).issues?.[0]?.code, 'end_user_of_a_key');
    const line = world.h.lines.findLast((l) => l.operation === 'ingestMemory') as { outcome?: { refusal?: string } } | undefined;
    assert.equal(line?.outcome?.refusal, 'end_user_of_a_key', JSON.stringify(line));
    assert.deepEqual(await world.holding(endUser), [], 'the header\'s value nowhere');
    assert.equal(world.calls.mask, 1, 'the control\'s call alone');
});

test('what the masker is told of the credential is what the core authenticated: the digest of the bearer, not the envelope\'s word for it', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    let told: string | undefined;
    world.hooks.beforeMask = (request) => { told = request.context.sid; return request; };
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    assert.equal(told, createHash('sha256').update(session.bearer).digest('hex'));
});

test('a protected header past its bound is refused before it is parsed, no statement and no call, on a route of no JSON budget; the honest one passes', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const head = Buffer.from(`${'['.repeat(100_000)}${']'.repeat(100_000)}`, 'utf8').toString('base64url');
    const envelope = `${head}..${Buffer.alloc(12).toString('base64url')}.AA.${Buffer.alloc(16).toString('base64url')}`;
    world.h.log.clear();
    const k = randomUUID();
    const reply = await world.post({ bearer: session.bearer, envelope, idempotencyKey: k, key: session.key });
    assert.deepEqual([reply.status, reply.body.code, reply.outcome], [400, 'envelope_invalid', { refusal: 'envelope_malformed' }]);
    assert.deepEqual([world.calls.mask, statements(world).length], [0, 0]);
    assert.equal((await world.ingest(session, CONTENT)).status, 202, 'the control');
});

test('no proof at all is refused with the body unread, as no bearer and no key are', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const { hostname, port } = new URL(world.server.url);
    const head = (lines: readonly string[]) => [`POST ${TARGET} HTTP/1.1`, `Host: ${hostname}`, 'Content-Type: application/jose', 'Content-Length: 5000000', ...lines, 'Connection: close', '', ''].join('\r\n');
    const answerOf = (text: string) => new Promise<string>((resolve, reject) => {
        const socket = connect(Number(port), hostname, () => socket.write(text));
        let heard = '';
        socket.on('data', (chunk) => { heard += chunk.toString('latin1'); });
        socket.on('end', () => resolve(heard));
        socket.on('error', reject);
    });
    const heard = await answerOf(head([`Authorization: Bearer ${session.bearer}`, `Idempotency-Key: ${randomUUID()}`]));
    assert.match(heard, /^HTTP\/1\.1 401 /);
    assert.match(heard, /client_proof_missing/);
});

test('the route holds its origins to the canonical form when it is built, never at a request', () => {
    for (const origins of [['https://API.example:443/'], ['http://api.example'], []]) {
        assert.throws(() => createSealedIngestRoute({ database: {} as never, reader: {} as never, masker: {} as never, origins, ingress: new Set() }), OriginConfigurationError, JSON.stringify(origins));
    }
});

test('a session revoked between the route\'s two statements writes nothing: 401, no job, no identity, no namespace; the control is every other test\'s 202', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    world.hooks.afterMask = async () => { await world.h.signIn(SUBJECT, { closeCompromise: true }); };
    const reply = await world.ingest(session, CONTENT);
    assert.deepEqual([reply.status, reply.outcome], [401, { reason: 'no_live_session' }], JSON.stringify(reply.body));
    assert.deepEqual([await jobsOf(world), await identitiesOf(world), Number((await world.h.scratch.sql`SELECT count(*)::int AS n FROM core.tier3_namespaces`)[0]!.n)], [0, 0, 0]);
});

// @lesson -- red with a stale epoch's 409 raised before the second statement holds its session again: a client whose session closes
// while the masker masks is sent to seal again, where it must authenticate again.
test('a session closed while the masker masks, the Space\'s epoch moved in the same window: 401, the credential first, nothing written; the epoch moved alone, 409 stale_epoch (the control)', WAITS, async (t) => {
    const answers: unknown[] = [];
    for (const closed of [false, true]) {
        const world = await sealedWorld(t, { double: DOUBLE });
        const session = await world.signIn();
        world.hooks.afterMask = async () => {
            if (closed) await world.h.signIn(SUBJECT, { closeCompromise: true });
            await world.h.scratch.sql`UPDATE core.clusters SET current_epoch = current_epoch + 1 WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE}`;
        };
        const reply = await world.ingest(session, CONTENT);
        answers.push([reply.status, reply.body.code, await jobsOf(world), await identitiesOf(world)]);
    }
    assert.deepEqual(answers, [[409, 'stale_epoch', 0, 0], [401, 'unauthorized', 0, 0]]);
});

test('on the wire: a collision is 409 entity_collision, no id in the answer, nothing of the request written; a namespace another owner holds is 503 with Retry-After, and the same key passes with a new one', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, 'Met Zorabel Nuvvik.')).status, 202);
    const [before] = await world.h.scratch.sql<Array<{ commitment: string }>>`SELECT commitment FROM core.entity_identity`;
    await world.h.scratch.sql`UPDATE core.entity_identity SET commitment = entity_id || ${'0'.repeat(48)}`;
    const counts = async () => world.h.scratch.sql`SELECT (SELECT count(*)::int FROM core.tier3_namespaces) AS n, (SELECT count(*)::int FROM core.ingest_jobs) AS j, (SELECT count(*)::int FROM core.entity_identity) AS i`;
    const [held] = await counts();
    const collided = await world.ingest(session, 'Met Zorabel Nuvvik and Vantoria Holdings.');
    assert.deepEqual([collided.status, collided.body.code, (collided.body as { action?: string }).action], [409, 'entity_collision', 'fix_request'], JSON.stringify(collided.body));
    assert.ok(!/[a-f0-9]{16}/.test(JSON.stringify(collided.body)), 'no id in the answer');
    assert.deepEqual((await counts())[0], held);
    await world.h.scratch.sql`UPDATE core.entity_identity SET commitment = ${before!.commitment}`;
    // A namespace another owner holds, forced between the two statements.
    const key = randomUUID();
    const memoryId = newMemoryId();
    world.hooks.onMasked = async (answer) => {
        await world.h.scratch.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by) VALUES (${PROJECT}, ${answer.namespace}, 'family', ${SPACE}, ${'e'.repeat(32)}, '{}')`;
        world.hooks.onMasked = undefined;
    };
    const jobs = await jobsOf(world);
    const taken = await world.ingest(session, CONTENT, { memoryId, idempotencyKey: key });
    assert.deepEqual([taken.status, taken.body.code, taken.headers.get('retry-after') !== null, taken.outcome], [503, 'unavailable', true, { refusal: 'tier3_namespace_taken' }], JSON.stringify(taken.body));
    assert.equal(await jobsOf(world), jobs);
    const retried = await world.ingest(session, CONTENT, { memoryId, idempotencyKey: key });
    assert.equal(retried.status, 202, JSON.stringify(retried.body));
    assert.equal(await jobsOf(world), jobs + 1);
});

test('@lesson a document whose masked form is past the wire\'s bound is a refusal that lasts, 413, never a 503 to try again for ever: the content\'s bound refuses it before a detector or the model reads a word, N+1 units; N a 202 (answer_too_large is the masker\'s guard behind it), a name standing at every word of N units among them, its dictionary within its most pieces', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [{ surface: 'Zora', category: 'person' }] } });
    const session = await world.signIn();
    // At the bound: the name 3,000 times, a slot, an occurrence and a pair's place each; then words.
    const at = `${'Zora '.repeat(3_000)}${'word '.repeat(MAX_CONTENT_UNITS / 5 - 3_000)}`;
    assert.equal(at.length, MAX_CONTENT_UNITS);
    const accepted = await world.ingest(session, at);
    assert.equal(accepted.status, 202, JSON.stringify([accepted.body, accepted.outcome]));
    // The name at every word of the bound, 4,000 times: its dictionary within its most pieces, a 202.
    const named = await world.ingest(session, 'Zora '.repeat(MAX_CONTENT_UNITS / 5));
    assert.equal(named.status, 202, JSON.stringify([named.body, named.outcome]));
    const asked = world.ner.calls.length;
    assert.ok(asked > 0, 'the model read the content at the bound');
    for (const past of [`${at}x`, 'Zora '.repeat(1_400_000)]) {
        const reply = await world.ingest(session, past);
        assert.deepEqual([reply.status, reply.body.code, reply.outcome], [413, 'content_too_long', { refusal: 'content_too_long' }], JSON.stringify(reply.body));
        assert.equal(reply.headers.get('retry-after'), null);
        assert.equal(lastMaskerLine(world).refusal, 'content_too_long');
    }
    assert.equal(world.ner.calls.length, asked, 'zero calls of the model at the refusals, counted');
    assert.equal(await jobsOf(world), 2, 'the jobs of the contents at the bound alone');
});

// @lesson -- red with the most pieces of a dictionary fixed apart from a page's bounds (services/masker/src/codec/gbc1.ts, MAX_PIECES), or
// the core's checks on them (services/core/src/ingest/contract.ts, the store's CHECK), the densest page the content's units let in refused;
// or a dictionary the masker cannot seal answered by another cause than its own (services/core/src/masker/refusals.ts).
test('@lesson the densest page the content\'s units let in, a name on every line, is a 202 through the real path, its dictionary of many pieces written by the worker whole; a line more is content_too_long before the model; a dictionary the masker cannot seal is content_too_long naming dictionary_too_large', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [{ surface: 'Li', category: 'person' }] } });
    const session = await world.signIn();
    const lines = Array.from({ length: Math.floor((MAX_CONTENT_UNITS + 1) / 3) }, () => 'Li');
    assert.equal(lines.length, 6_667);
    const densest = await world.ingest(session, lines.join('\n'));
    assert.equal(densest.status, 202, JSON.stringify([densest.body, densest.outcome]));
    const worker = await world.worker(t);
    assert.ok((await worker.settled()).every((ending) => ending.state === 'succeeded'), 'the jobs succeeded');
    const pieces = await world.h.scratch.sql<Array<{ ns: string; piece: number; piece_count: number; memory_id: string; ciphertext: Buffer }>>`
        SELECT ns, piece, piece_count, memory_id, ciphertext FROM core.family_tier3_dictionaries WHERE ns IN (SELECT tier3_ns FROM core.passages) ORDER BY piece`;
    assert.ok(pieces.length > 16, `${pieces.length} pieces`);
    const wrap = world.epochWrap();
    const key = openerOf(world, 2, wrap.counter, wrap.blob, wrap.kid);
    const whole = openFamilyDictionary(key, { workspace: PROJECT, space: SPACE, family: pieces[0]!.memory_id, namespace: pieces[0]!.ns }, pieces.map((piece) => new Uint8Array(piece.ciphertext)));
    assert.equal(whole.occurrences?.length, 6_667, 'each line\'s name in its place');
    const asked = world.ner.calls.length;
    const past = await world.ingest(session, [...lines, 'Li'].join('\n'));
    assert.deepEqual([past.status, past.body.code, past.body.action, past.body.retryable, past.outcome], [413, 'content_too_long', 'fix_request', false, { refusal: 'content_too_long' }], JSON.stringify(past.body));
    assert.equal(world.ner.calls.length, asked, 'the model never asked');
    // A dictionary the masker cannot seal, which no page within its content's bounds reaches: its cause named, the page's content past them.
    world.hooks.afterMask = async () => { throw new MaskerRefused('dictionary_too_large'); };
    const unsealed = await world.ingest(session, 'Li met Li.');
    world.hooks.afterMask = undefined;
    assert.deepEqual([unsealed.status, unsealed.body.code, unsealed.body.issues, unsealed.outcome], [413, 'content_too_long', [{ path: '/content', code: 'dictionary_too_large' }], { refusal: 'dictionary_too_large' }], JSON.stringify(unsealed.body));
});

test('@lesson a content past the model\'s tokens within the units\' bound is read through the route, a 202 and its job, the model reading it in its windows; one unit past the units\' bound a refusal that lasts, 413 content_too_long, never a 503 to try again for ever, before the model with zero calls of it', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [] } });
    const session = await world.signIn();
    // Words of one token, "1", and a full stop, two: exactly the bound, and one token past it.
    const at = `${'1 '.repeat(MAX_MODEL_TOKENS - 2)}.`;
    const pastText = `${'1 '.repeat(MAX_MODEL_TOKENS - 1)}.`;
    assert.deepEqual([contentTokens(at), contentTokens(pastText), pastText.length <= MAX_CONTENT_UNITS], [MAX_MODEL_TOKENS, MAX_MODEL_TOKENS + 1, true]);
    const accepted = await world.ingest(session, at);
    assert.equal(accepted.status, 202, JSON.stringify([accepted.body, accepted.outcome]));
    const asked = world.ner.calls.length;
    assert.ok(asked > 0, 'the model read the content at the bound');
    const past = await world.ingest(session, pastText);
    assert.equal(past.status, 202, JSON.stringify([past.body, past.outcome]));
    assert.equal(lastMaskerLine(world).refusal, undefined);
    assert.ok(world.ner.calls.length > asked, 'the model read the page in its windows');
    const read = world.ner.calls.length;
    const long = `${'1 '.repeat(MAX_CONTENT_UNITS / 2)}.`;
    assert.equal(long.length, MAX_CONTENT_UNITS + 1);
    const refused = await world.ingest(session, long);
    assert.deepEqual([refused.status, refused.body.code, refused.outcome], [413, 'content_too_long', { refusal: 'content_too_long' }], JSON.stringify(refused.body));
    assert.equal(refused.headers.get('retry-after'), null);
    assert.equal(lastMaskerLine(world).refusal, 'content_too_long');
    assert.equal(world.ner.calls.length, read, 'zero calls of the model at the refusal, counted');
    assert.equal(await jobsOf(world), 2, 'the jobs of the two contents within the units');
});

test('a text a pattern cannot read to its end is a refusal that lasts, 413, never a 503 to try again for ever: the content\'s bound refuses it before a pattern reads it (content_too_complex is the masker\'s guard behind it)', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [] } });
    const session = await world.signIn();
    const reply = await world.ingest(session, '1 '.repeat(3_900_000));
    assert.deepEqual([reply.status, reply.body.code, reply.outcome], [413, 'content_too_long', { refusal: 'content_too_long' }], JSON.stringify(reply.body));
    assert.equal(reply.headers.get('retry-after'), null);
    assert.equal(await jobsOf(world), 0);
    assert.equal(lastMaskerLine(world).refusal, 'content_too_long');
    assert.deepEqual(world.ner.calls, [], 'the model never asked');
    assert.equal((await world.ingest(session, '1 '.repeat(1_000))).status, 202, 'the control: the same shape within it');
});

test('an answer of the masker\'s the contract does not take, and that no client sent, is the core\'s alarm: 500, its word on the line, and nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    world.hooks.onMasked = async (answer) => {
        (answer.anchors as string[]).push('no anchor at all');
        world.hooks.onMasked = undefined;
    };
    const reply = await world.ingest(session, CONTENT);
    assert.deepEqual([reply.status, reply.outcome], [500, { maskerAnswer: 'refused_by_the_contract' }], JSON.stringify(reply.body));
    assert.equal(await jobsOf(world), 0);
    assert.equal((await world.ingest(session, CONTENT)).status, 202, 'the control: the same text, as the masker answered it');
});

test('a rotation of K_wrap under way: the reseal carries every wrap of each epoch, and the masker opens the one it holds, as the route\'s first statement does', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    await world.rotate();
    const current = world.epochWrap();
    // A replica of the new kid wrote a wrap of this epoch beside the old one's, newer: the masker here holds the old kid alone.
    await world.h.scratch.sql`INSERT INTO core.enclave_wraps (project_id, purpose, cluster_id, scope, counter, key_id, ciphertext, created_at)
        VALUES (${PROJECT}, 2, ${SPACE}, ${SPACE}, ${current.counter}, ${'0'.repeat(43)}, ${Buffer.alloc(60)}, now() + interval '1 hour')`;
    assert.equal((await world.ingest(session, 'Met Vantoria Holdings again.')).status, 202, 'the masking path, in the same state');
    const worker = await world.worker(t);
    // Each write a version of its document, its three stages, the first of each resealing its page's ciphertexts where they are of an epoch left.
    const endings = await worker.settled();
    assert.deepEqual(endings.map((ending) => ending.state), Array.from({ length: 6 }, () => 'succeeded'), JSON.stringify(endings));
    assert.ok(world.calls.reseal >= 1, 'through the reseal');
});

test('a version of no record counts what its page\'s masker redacted, in its page\'s job, which its client reads, and in its first stage\'s: its records\' stage writes none and holds nothing of the count', WAITS, async (t) => {
    const long = `Zorabel ${'Nuvvik'.repeat(200)}`;
    const world = await sealedWorld(t, { double: { names: [{ surface: long, category: 'person' }] } });
    const session = await world.signIn();
    const reply = await world.ingest(session, `Met ${long} yesterday.`);
    assert.equal(reply.status, 202);
    // The records' calls answered with none: the version's brief, and no record.
    const none = providerDouble((sent: { caller: string }) => (sent.caller.startsWith(RECORDS_CALLER) ? { text: '{"records":[],"passages":[]}' } : stageAnswer(sent.caller)));
    const worker = await world.worker(t, { models: { transport: none, lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    await worker.ended(3);
    assert.deepEqual(worker.endings.map((e) => [e.state, e.outcome]), [['succeeded', { written: 1, redactedLarge: 1 }], ['succeeded', { written: 1 }], ['succeeded', { written: 0 }]]);
    assert.equal(Number((await world.h.scratch.sql`SELECT count(*)::int AS n FROM core.memories`)[0]!.n), 0, 'no record');
    const [job] = await world.h.scratch.sql<Array<{ outcome: unknown }>>`SELECT outcome FROM core.ingest_jobs WHERE job_id = ${reply.body.jobId ?? ''}`;
    assert.deepEqual(job!.outcome, { written: 1, redactedLarge: 1 });
    assert.deepEqual(await receiptOf(world, session, reply), { state: 'succeeded', outcome: { written: 1, redactedLarge: 1 } });
});

test('what stays in clear by the masking\'s own rules is counted on the call\'s line: a piece of a loser no gate passes', WAITS, async (t) => {
    // A reading that loses keeps what no winner covers of it, a value's piece as a name's (services/masker/src/pipeline/readings.ts): a
    // name read over an IBAN the rule reads keeps the name, masked. What stays in clear is a piece no gate passes: "42", what the IBAN
    // leaves of the organization the model read over both, holds no letter.
    const world = await sealedWorld(t, { double: { names: [{ surface: '42 GB82 WEST 1234 5698 7654 32', category: 'organization' }] } });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, 'Pay 42 GB82 WEST 1234 5698 7654 32 today.')).status, 202);
    assert.equal(lastMaskerLine(world).residue, 1);
    // The control: the name it lies beside is kept, masked, and nothing is left.
    const kept = await sealedWorld(t, { double: { names: [{ surface: 'Zorabel Nuvvik GB82 WEST 1234 5698 7654 32', category: 'person' }] } });
    const signed = await kept.signIn();
    assert.equal((await kept.ingest(signed, 'Pay Zorabel Nuvvik GB82 WEST 1234 5698 7654 32 today.')).status, 202);
    assert.equal(lastMaskerLine(kept).residue, 0);
});

test('a name whose canonical is empty stays in clear, and is counted on the call\'s line', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [{ surface: '\u2019s', category: 'person' }, { surface: 'Zorabel Nuvvik', category: 'person' }] } });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, 'To: \u2019s and Zorabel Nuvvik.')).status, 202);
    assert.equal(lastMaskerLine(world).emptyCanonical, 1);
    assert.equal((await world.ingest(session, 'To: Zorabel Nuvvik.')).status, 202);
    assert.equal(lastMaskerLine(world).emptyCanonical, 0, 'the control');
});

// ------------------------------------------------------------------------------------------------ the masker down, and the trace

// ------------------------------------------------------------------------------------------------ what an honest client meets: a 202, a refusal that lasts, or a 503 that passes

/** A condition a live world's turns make true, waited on with a bound and no clock. */
async function until(condition: () => boolean, what: string): Promise<void> {
    for (let i = 0; i < 20_000; i++) {
        if (condition()) return;
        await new Promise((resolve) => setImmediate(resolve));
    }
    throw new Error(`never: ${what}`);
}

test('@lesson the identities a row takes, at their edge through the route: 512 a 202, 513 a 413 content_too_long naming too_many_identities as its cause, with no job, never the core\'s 500', WAITS, async (t) => {
    const names = (n: number) => Array.from({ length: n }, (_, i) => `Adam Qzx${letters(i)}`);
    const world = await sealedWorld(t, { double: { names: names(MAX_ENTITY_ANCHORS + 1).map((surface) => ({ surface, category: 'person' as const })) } });
    const session = await world.signIn();
    const edge = await world.ingest(session, names(MAX_ENTITY_ANCHORS).map((name) => `${name} signed.`).join(' '));
    assert.equal(edge.status, 202, JSON.stringify([edge.body, edge.outcome]));
    const jobs = await jobsOf(world);
    const past = await world.ingest(session, names(MAX_ENTITY_ANCHORS + 1).map((name) => `${name} signed.`).join(' '));
    assert.deepEqual([past.status, past.body.code, past.body.issues, past.outcome], [413, 'content_too_long', [{ path: '/content', code: 'too_many_identities' }], { refusal: 'too_many_identities' }], JSON.stringify(past.body));
    assert.equal(lastMaskerLine(world).refusal, 'too_many_identities');
    assert.equal(await jobsOf(world), jobs);
});

test('@lesson one budget, the core\'s: the masker is given the request\'s time left less what the route keeps after the call, and works on it no longer; its end is the deadline\'s 503, told apart from the masker down; with no time left, no call', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { ...DOUBLE, fail: 'hang' } });
    const session = await world.signIn();
    try {
        // No time spent on the boundary's clock: the request's deadline less the route's own work.
        const pending = world.ingest(session, CONTENT);
        await reachedBy(world.maskerTimer.whenArmed(1), pending, 'the masker\'s timer armed');
        assert.deepEqual(world.maskerTimer.armed(), [REQUEST_DEADLINE_MS - AFTER_THE_CALL_MS], 'the masker armed at the budget the route gave');
        assert.deepEqual(world.budgets, [REQUEST_DEADLINE_MS - AFTER_THE_CALL_MS]);
        world.maskerTimer.fireNewest();
        const late = await pending;
        assert.deepEqual([late.status, late.body.code, late.outcome, late.headers.get('retry-after')], [503, 'deadline_exceeded', { refusal: 'deadline_passed' }, '5'], JSON.stringify(late.body));
        assert.equal(lastMaskerLine(world).refusal, 'deadline_passed');
        // Time spent before the call, on the boundary's clock, is the budget's less.
        world.hooks.beforeFacts = () => { world.hooks.beforeFacts = undefined; world.h.clock.advance(7_000); };
        const spent = world.ingest(session, CONTENT);
        await reachedBy(world.maskerTimer.whenArmed(1), spent, 'the masker\'s timer armed');
        assert.deepEqual(world.maskerTimer.armed(), [REQUEST_DEADLINE_MS - AFTER_THE_CALL_MS - 7_000]);
        world.maskerTimer.fireNewest();
        assert.equal((await spent).body.code, 'deadline_exceeded');
        // None left to give: the call is not made, and the answer is the deadline's.
        const calls = world.calls.mask;
        world.hooks.beforeFacts = () => { world.hooks.beforeFacts = undefined; world.h.clock.advance(REQUEST_DEADLINE_MS - AFTER_THE_CALL_MS); };
        const none = await world.ingest(session, CONTENT);
        assert.deepEqual([none.status, none.body.code, none.outcome], [503, 'deadline_exceeded', { refusal: 'deadline_passed' }], JSON.stringify(none.body));
        assert.equal(world.calls.mask, calls, 'no call to the masker');
        assert.equal(await jobsOf(world), 0);
    } finally {
        endEveryCall(world);
    }
});

// @lesson -- red with the masker's page call carrying no full budget, or one less the time spent before the call (sealedIngestRoute.ts,
// FULL_BUDGET_HEADER): the masker weighs a page's own work against a budget its request's time before the call shortened, and refuses for
// good a page a call whose request spent none reads.
test('@lesson beside a page\'s budget the route names the one it gives a call whose request spent none of its time before it: the request\'s deadline less what the route keeps after the call, the same where time was spent before the call', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { ...DOUBLE, fail: 'hang' } });
    const session = await world.signIn();
    try {
        const full = REQUEST_DEADLINE_MS - AFTER_THE_CALL_MS;
        const pending = world.ingest(session, CONTENT);
        await reachedBy(world.maskerTimer.whenArmed(1), pending, 'the masker\'s timer armed');
        world.maskerTimer.fireNewest();
        await pending;
        world.hooks.beforeFacts = () => { world.hooks.beforeFacts = undefined; world.h.clock.advance(7_000); };
        const spent = world.ingest(session, CONTENT);
        await reachedBy(world.maskerTimer.whenArmed(1), spent, 'the masker\'s timer armed');
        world.maskerTimer.fireNewest();
        await spent;
        assert.deepEqual([world.budgets, world.fullBudgets], [[full, full - 7_000], [full, full]]);
    } finally {
        endEveryCall(world);
    }
});

test('@lesson the core\'s own deadline, its timer fired while the masker works: the boundary\'s 503 deadline_exceeded, and the masker\'s work told; nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { ...DOUBLE, fail: 'hang' } });
    const session = await world.signIn();
    const pending = world.ingest(session, CONTENT);
    try {
        await reachedBy(world.maskerTimer.whenArmed(1), pending, 'the masker\'s timer armed');
        await until(() => world.ner.calls.length === 1, 'the model is asked');
        // The deadline alone, its grace not fired: the route ends within it, its work told by the request's signal.
        world.h.timer.fireAll();
        const reply = await pending;
        assert.deepEqual([reply.status, reply.body.code, reply.outcome], [503, 'deadline_exceeded', { deadline: 'passed' }], JSON.stringify(reply.body));
        await until(() => world.maskerTimer.armed().length === 0, 'the masker\'s call ended, its client gone');
        assert.equal(await jobsOf(world), 0);
    } finally {
        endEveryCall(world);
    }
});

/** Polls the server until `holds` says yes of its rows: a wait on the server's word, ended with its test. */
async function onTheServer(t: TestContext, holds: () => Promise<boolean>): Promise<void> {
    for (;;) {
        if (await holds()) return;
        t.signal.throwIfAborted();
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

// Red where the sealed route passes its enqueue no time of its request (forRequest's `timeLeft`): the statement then commits after the answer.
test('@lesson a sealed write whose enqueue waits on the server at its deadline, its cancel lost as a pooler drops it: the row let go after the answer, nothing written -- the enqueue carries the time the route had left, and refuses itself past it', WAITS, async (t) => {
    // A pooler between: the server never sees its client gone.
    const world = await sealedWorld(t, { statements: { clientConnectionCheckIntervalMs: null } });
    const session = await world.signIn();
    const LEFT = 300;
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    t.signal.addEventListener('abort', () => release(), { once: true });
    let holder: Promise<unknown> = Promise.resolve();
    // Masked, the Space's row taken before the enqueue, and the request's time spent but LEFT on the boundary's clock.
    world.hooks.afterMask = async () => {
        world.hooks.afterMask = undefined;
        let taken!: () => void;
        const rowTaken = new Promise<void>((resolve) => { taken = resolve; });
        holder = world.h.scratch.sql.begin(async (tx) => {
            await tx`SELECT 1 FROM core.clusters WHERE project_id = ${PROJECT} AND cluster_id = ${SPACE} FOR UPDATE`;
            taken();
            await released;
        });
        await reachedBy(rowTaken, holder, 'the Space\'s row taken');
        world.h.clock.advance(REQUEST_DEADLINE_MS - LEFT);
    };
    const pending = world.ingest(session, CONTENT);
    const waiting = async (past: number) => (await heldWaiters(world.h.scratch.sql, world.h.scratch.name)).some((w) => w.waitedMs > past);
    try {
        await reachedBy(onTheServer(t, () => waiting(0)), pending, 'its enqueue waiting on the Space\'s row');
        world.h.relay!.hold(true);
        // The deadline, which a server fires once the request's time has passed: fired once the server's clock says it has.
        await reachedBy(onTheServer(t, () => waiting(LEFT)), pending, 'its enqueue waiting past the time it had left');
        world.h.timer.fireAll();
        const reply = await pending;
        assert.deepEqual([reply.status, reply.body.code, reply.outcome], [503, 'deadline_exceeded', { deadline: 'passed', settled: 'unknown' }], JSON.stringify(reply.body));
        release();
        await holder;
        await onTheServer(t, async () => (await world.h.scratch.sql`SELECT 1 FROM pg_stat_activity WHERE datname = ${world.h.scratch.name}
            AND state = 'active' AND pid <> pg_backend_pid()`).length === 0);
        assert.equal(await jobsOf(world), 0, 'nothing written after the request\'s end');
    } finally {
        release();
        world.h.relay!.release();
        world.h.relay!.hold(false);
    }
});

test('@lesson the model\'s own timeout through the route: the deadline\'s 503, ner_timeout, a retry that passes and never the masker\'s absence', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { ...DOUBLE, fail: 'timeout' } });
    const session = await world.signIn();
    const reply = await world.ingest(session, CONTENT);
    assert.deepEqual([reply.status, reply.body.code, reply.outcome, reply.headers.get('retry-after')], [503, 'deadline_exceeded', { refusal: 'ner_timeout' }, '5'], JSON.stringify(reply.body));
    assert.equal(await jobsOf(world), 0);
});

/** What the call that holds the model's turn says: the port below answers no text holding it until its call's signal aborts. */
const HELD = 'TEST holds the model\'s turn';
const HOLDING = `Met Zorabel Nuvvik, who ${HELD}.`;

/** The NER as DOUBLE answers it, but a call of a text that holds HELD, which hangs until its signal aborts: the held call, while the others pass. */
function holdingPort(): NerPort {
    const answers = nerDouble(DOUBLE);
    const hangs = nerDouble({ ...DOUBLE, fail: 'hang' });
    return {
        identity: answers.identity, maxChars: answers.maxChars,
        detect: (texts, signal) => (texts.some((text) => text.includes(HELD)) ? hangs : answers).detect(texts, signal),
    };
}

/** The masker's line of a call its turns refused masker_busy, once one is written. */
const busyLine = (world: SealedWorld) => world.maskerLines.map((text) => JSON.parse(text) as Record<string, unknown>)
    .find((line) => line.call === 'ingest_mask' && line.refusal === 'masker_busy');

/** Every call the masker still works on ended at its budget: what a lesson that went red leaves armed, so that its world closes. */
function endEveryCall(world: SealedWorld): void {
    while (world.maskerTimer.armed().length > 0) world.maskerTimer.fireNewest();
}

test('@lesson the masker\'s queue full, through the route: a call that finds the model\'s turn held and no place to wait is refused by the turns, masker_busy, the model never asked for it, the 503 with Retry-After; the held call ends at its budget, and the same request asked again passes, one job; the core\'s channel reads the masker\'s places off its answers, a refusal\'s too, none before the first', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: holdingPort(), turns: { atOnce: 1, waiting: 0 } });
    const session = await world.signIn();
    try {
        assert.equal(world.channel.places(), null, 'none declared before the masker answered');
        const holding = world.ingest(session, HOLDING);
        await reachedBy(world.maskerTimer.whenArmed(1), holding, 'the masker\'s timer armed');
        await until(() => world.ner.calls.length === 1, 'the first holds the model\'s turn');
        const held = world.maskerTimer.armed();
        // At the moment the busy call is refused, the held call still holding: by the turns, its budget disarmed, the model asked for the
        // held call alone.
        let busy: Awaited<ReturnType<SealedWorld['ingest']>> | undefined;
        const asked = world.ingest(session, CONTENT).then((answer) => { busy = answer; return answer; });
        await reachedBy(world.maskerTimer.whenArmed(2), asked, 'the masker\'s timer armed');
        await until(() => busyLine(world) !== undefined || busy !== undefined, 'the busy call refused while the held one holds the turn');
        assert.equal(busyLine(world)?.refusal, 'masker_busy', `refused by the turns: ${JSON.stringify(busy)}`);
        assert.deepEqual(world.maskerTimer.armed(), held, 'the busy call ended at the turns: the held call\'s budget alone armed');
        assert.deepEqual(world.ner.calls.map((call) => call.texts.some((text) => text.includes(HELD))), [true], 'the model never asked for it');
        const refused = await asked;
        assert.deepEqual([refused.status, refused.body.code, refused.outcome, refused.headers.get('retry-after')], [503, 'masker_unavailable', { refusal: 'masker_busy' }, '5'], JSON.stringify(refused.body));
        assert.equal(world.channel.places(), 1, 'its places, one at once and none waiting, read off its refusal');
        world.maskerTimer.fireNewest();
        assert.equal((await holding).body.code, 'deadline_exceeded');
        assert.equal(await jobsOf(world), 0, 'nothing written by the held call nor the busy one');
        // The retry: the same request, asked again once the held call has ended.
        let retried: Awaited<ReturnType<SealedWorld['ingest']>> | undefined;
        const again = world.ingest(session, CONTENT, { memoryId: refused.memoryId, idempotencyKey: refused.idempotencyKey }).then((answer) => { retried = answer; return answer; });
        await reachedBy(world.maskerTimer.whenArmed(1), again, 'the masker\'s timer armed');
        await until(() => world.ner.calls.length === 2 || retried !== undefined, 'the retry reaches the model, or is answered');
        const passed = await again;
        assert.deepEqual([passed.status, passed.body.state, passed.body.repeated], [202, 'queued', false], JSON.stringify([passed.body, passed.outcome]));
        assert.equal(world.ner.calls.length, 2, 'the model asked for the retry');
        assert.equal(await jobsOf(world), 1, 'one job');
    } finally {
        endEveryCall(world);
    }
});

test('@lesson the model\'s turn comes back at the held call\'s budget: a call after it, which no busy refusal came before, reaches the model and is admitted, one job', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: holdingPort(), turns: { atOnce: 1, waiting: 0 } });
    const session = await world.signIn();
    try {
        const holding = world.ingest(session, HOLDING);
        await reachedBy(world.maskerTimer.whenArmed(1), holding, 'the masker\'s timer armed');
        await until(() => world.ner.calls.length === 1, 'the first holds the model\'s turn');
        world.maskerTimer.fireNewest();
        assert.equal((await holding).body.code, 'deadline_exceeded');
        assert.equal(await jobsOf(world), 0, 'nothing written by the held call');
        let answered: Awaited<ReturnType<SealedWorld['ingest']>> | undefined;
        const next = world.ingest(session, CONTENT).then((answer) => { answered = answer; return answer; });
        await reachedBy(world.maskerTimer.whenArmed(1), next, 'the masker\'s timer armed');
        await until(() => world.ner.calls.length === 2 || answered !== undefined, 'the call after the held one reaches the model, or is answered');
        assert.equal(world.ner.calls.length, 2, `the call after the held one reached the model: ${JSON.stringify(answered)}`);
        const admitted = await next;
        assert.deepEqual([admitted.status, admitted.body.state, admitted.body.repeated], [202, 'queued', false], JSON.stringify([admitted.body, admitted.outcome]));
        assert.equal(await jobsOf(world), 1, 'one job');
    } finally {
        endEveryCall(world);
    }
});

test('with the masker down, or its NER, the ingest stops: 503 masker_unavailable, no fallback, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { ...DOUBLE, fail: 'unavailable' } });
    const session = await world.signIn();
    const ner = await world.ingest(session, CONTENT);
    assert.equal(ner.status, 503, JSON.stringify(ner.body));
    assert.equal(ner.body.code, 'masker_unavailable');
    assert.equal(ner.headers.get('retry-after'), '5');
    assert.equal((ner.outcome as { refusal?: string }).refusal, 'ner_unavailable');
    await world.masker.close();
    const down = await world.ingest(session, CONTENT);
    assert.equal(down.status, 503, JSON.stringify(down.body));
    assert.equal(down.body.code, 'masker_unavailable');
    assert.equal(await jobsOf(world), 0);
});

test('the core\'s trace id travels on the channel: the masker\'s line of a request carries the core\'s, and neither holds a word of content', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const session = await world.signIn();
    const reply = await world.ingest(session, CONTENT);
    assert.equal(reply.status, 202);
    const coreLine = world.h.lines.find((line) => line.operation === 'ingestMemory') as Record<string, unknown>;
    const maskerLine = world.maskerLines.map((text) => JSON.parse(text) as Record<string, unknown>).find((line) => line.call === 'ingest_mask') as Record<string, unknown>;
    assert.ok(coreLine !== undefined && maskerLine !== undefined, JSON.stringify(world.h.lines));
    const trace = 'logging.googleapis.com/trace';
    assert.match(String(coreLine[trace]), /^[0-9a-f]{32}$/);
    assert.equal(maskerLine[trace], coreLine[trace]);
    for (const canary of [...CANARIES, SENTINEL]) assert.ok(!JSON.stringify([coreLine, maskerLine]).toLowerCase().includes(canary.toLowerCase()), canary);
});
