// The child of a test of what a failed statement leaves in the process (services/core/src/repositories/failedStatementHeap.test.ts),
// run with --expose-gc in a process of its own, so that its collections and its measures are its own and the driver's caches start
// empty, as a core process's do. It runs on the database its parent made, argv[3], the project's incarnation argv[4]; its mode,
// argv[2]: `cut`, a version's first stage committed as the worker commits one, its connection closed under its passages' INSERT's Bind
// by a relay, as the server closes a connection whose message passes its bound (PQ_LARGE_MESSAGE_LIMIT); `refused`, the same stage, its
// first passage's text argv[5], refused by a CHECK the parent added (23514), the session alive; `statement`, a statement outside a
// transaction, one parameter as large as the stage's texts, cut by the same relay. Each step makes its inputs and drops them; a JSON
// line reports each measure -- the heap and the memory outside it after full collections, each step's end, whether the collector took
// its inputs -- and a control of a known size it keeps, which the measures must see. It needs DATABASE_URL, as the suites do.

import { createHash, randomBytes } from 'node:crypto';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../../../../packages/db/src/index.ts';
import { sealedFamilyOf, stageJobOf } from '../../ingest/contract.ts';
import { sourceFingerprint } from '../../ingest/document/fingerprint.ts';
import { EMBEDDING_DIMENSIONS } from '../../schema/columns.ts';
import { readStageOneSource, runStage, stagedJob } from '../documentStages.ts';
import { claimIngestJobsCounting } from '../ingestJobs.ts';
import { TEST_CHANGE_OWNERS } from './changeOwners.ts';
import { errorChain } from '../postgresError.ts';
import { enqueueIngestJob, firstStageOf } from './maskedJob.ts';
import { maintenanceUrl } from './scratchDatabase.ts';
import { EMBEDDING_SPACE_STAMP } from '../../embedding/space.ts';

const [mode, database, incarnation, refusedText] = process.argv.slice(2);
if (mode !== 'cut' && mode !== 'refused' && mode !== 'statement') throw new Error(`no such mode: ${mode}`);
const collect = (globalThis as { gc?: () => void }).gc;
if (typeof collect !== 'function') throw new Error('the child runs with --expose-gc');
const say = (event: string, data: Record<string, unknown> = {}) => process.stdout.write(`${JSON.stringify({ event, ...data })}\n`);

/**
 * The stage's passages: ROWS of them, all but the first a text of TEXT_BYTES, the most a passage holds (passages_text_chk): about 16 MB
 * in all, beside a vector each, in two INSERTs of the stage's batches (documentStages.ts, PASSAGE_BATCH), the first past the relay's
 * bound. The bulk of a stage's statements is its texts: a passage carries no ciphertext, and a page's registry is held to its own cap.
 */
const ROWS = 800;
const TEXT_BYTES = 20_000;
/** The relay's bound on a Bind: past every other message of the run, the page's body among them, below the passages' first batch. */
const CUT_BYTES = 8 * 1_048_576;
/** The control the measures must see: memory of these sizes kept, on the heap and outside it. */
const HEAP_CONTROL_BYTES = 4 * 1_048_576;
const EXTERNAL_CONTROL_BYTES = 2 * 1_048_576;

const AT = new Date(Date.UTC(2026, 9, 22, 12, 0, 0));
const LEASE_END = new Date(AT.getTime() + 720_000);
/** The project, its Space and its owner, as the parent wrote them (failedStatementHeap.test.ts, WORLD). */
const OWNER = 'owner-heap';
const SCOPE = { projectId: 'prj_heap', clusterId: 'default' };

/** Full collections, the event loop turned between them, so that what a collection lets go is gone when it is read. */
async function settled(): Promise<void> {
    for (let turn = 0; turn < 4; turn++) {
        collect!();
        await new Promise((resolve) => setImmediate(resolve));
    }
}

async function measure(label: string): Promise<void> {
    await settled();
    const { heapUsed, external } = process.memoryUsage();
    say('memory', { label, heapUsed, external });
}

/** A failure as the worker keeps it (ingestWorker.ts, failureOf): its name and the first code of its chain. */
function failureOf(failure: unknown): { failure: string; code: string | null } {
    const coded = [...errorChain(failure)].find((e) => typeof e.code === 'string');
    return { failure: failure instanceof Error ? failure.name : typeof failure, code: coded === undefined ? null : String(coded.code) };
}

/**
 * A relay in front of the server that reads the frontend's stream message by message -- the startup packet, then each
 * message's type and length word -- and, while armed, closes both sides at a Bind longer than CUT_BYTES, before reading
 * it, as the server closes a connection whose message passes its bound. Every other byte passes as it came.
 */
async function cuttingRelay(target: URL) {
    let armed = false;
    let cuts = 0;
    const sockets = new Set<Socket>();
    const server = createServer((client) => {
        const upstream = connect(Number(target.port || 5432), target.hostname.replace(/^\[|\]$/g, ''));
        sockets.add(client).add(upstream);
        const end = () => { client.destroy(); upstream.destroy(); };
        upstream.on('data', (chunk: Buffer) => client.write(chunk));
        client.on('close', end).on('error', end);
        upstream.on('close', end).on('error', end);
        let startup = true;
        let header = Buffer.alloc(0);
        let remaining = 0;
        client.on('data', (chunk: Buffer) => {
            for (let at = 0; at < chunk.length;) {
                if (remaining > 0) {
                    const take = Math.min(remaining, chunk.length - at);
                    upstream.write(chunk.subarray(at, at + take));
                    remaining -= take;
                    at += take;
                    continue;
                }
                const need = startup ? 4 : 5;
                const take = Math.min(need - header.length, chunk.length - at);
                header = Buffer.concat([header, chunk.subarray(at, at + take)]);
                at += take;
                if (header.length < need) return;
                const length = startup ? header.readInt32BE(0) : header.readInt32BE(1);
                if (armed && !startup && header[0] === 0x42 && length > CUT_BYTES) {
                    cuts++;
                    end();
                    return;
                }
                upstream.write(header);
                remaining = (startup ? length : 1 + length) - need;
                header = Buffer.alloc(0);
                startup = false;
            }
        });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = new URL(target.toString());
    url.hostname = '127.0.0.1';
    url.port = String((server.address() as AddressInfo).port);
    return {
        url: url.toString(),
        arm: (on: boolean) => { armed = on; },
        cuts: () => cuts,
        close: () => new Promise<void>((resolve) => {
            for (const socket of sockets) socket.destroy();
            server.close(() => resolve());
        }),
    };
}

/**
 * ROWS passages of the version's one page, each with a unit vector of its own, the first one's text `first`, and every other's a text
 * of TEXT_BYTES of its own, as distinct as a document's texts are.
 */
function passagesOf(first: string) {
    const unit = (k: number) => Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === k % EMBEDDING_DIMENSIONS ? 1 : 0));
    return Array.from({ length: ROWS }, (_, k) => ({
        ordinal: k + 1, page: 1, isTable: false, text: k === 0 ? first : randomBytes(TEXT_BYTES / 2).toString('hex'), embedding: unit(k),
    }));
}

const target = new URL(maintenanceUrl());
target.pathname = `/${database}`;
const relay = await cuttingRelay(target);
// The queue's statements on a client of their own; the stage's transaction and the statement through the relay, on one connection:
// the stage written and the failure meet on it, as a worker's commits meet on its pool's connections.
const queue = connectDatabase(target.toString(), { max: 1 });
const client = connectDatabase(relay.url, { max: 1 });
let jobs = 0;

/**
 * A version's first stage committed as the worker commits one: a write of no source enqueued with a body of its own, its version's first
 * stage claimed and its source read, and its passages written in the stage's one transaction (documentStages.ts, runStage), the job's end
 * its fence. The step's inputs are watched, not kept.
 */
async function stage(first: string, watched: Array<WeakRef<object>>): Promise<Record<string, unknown>> {
    const n = ++jobs;
    const memoryId = randomBytes(16).toString('hex');
    const pageJobId = `job_${memoryId}`;
    await enqueueIngestJob(queue.db, {
        jobId: pageJobId, projectId: SCOPE.projectId, clusterId: SCOPE.clusterId, memoryId, subject: OWNER, projectIncarnationId: incarnation,
        request: { source: { type: 'text', content: 'x', memoryId, entityAnchors: [] } },
        idempotencyKeyDigest: createHash('sha256').update(`key ${n}`).digest('hex'),
        requestFingerprint: createHash('sha256').update(`request ${n}`).digest('hex'),
    }, AT);
    const stageId = await firstStageOf(queue.db, pageJobId);
    const job = (await claimIngestJobsCounting(queue.db, AT, 10, LEASE_END)).jobs.find((claimed) => claimed.jobId === stageId);
    if (job === undefined || job.kind !== 'stage') throw new Error('the claim took no first stage of the write the child enqueued');
    const source = await readStageOneSource(queue.db, job);
    const page = source?.held[0];
    if (source === null || page === undefined || source.held.length !== 1) throw new Error('the stage\'s source holds no page, where the child wrote one');
    // The source's answer is the last message its connection read, which the driver keeps until the next (postgres 3.4.9,
    // src/connection.js, data): read past it, so that the measures hold the steps alone.
    await queue.db.execute(sql`SELECT 1 AS read_past`);
    const rows = passagesOf(first);
    watched.push(new WeakRef(job), new WeakRef(source), new WeakRef(rows));
    const fingerprint = sourceFingerprint(rows);
    const { mark } = source.document;
    try {
        const committed = await runStage(client.forRequest(new AbortController().signal), stagedJob(job, TEST_CHANGE_OWNERS), () => AT, mark, async (tx) => {
            const moved = await tx.transitionToFirst(mark, fingerprint, false, source.document, { ...page.writing, zone: null }, page.replaces, page.administered, page.writer.kind === 'api_key' ? page.writer.actorId : null);
            if (moved === null) return null;
            await tx.gate([page.sealed.epoch]);
            await tx.replaceVersion(moved.briefNs);
            await tx.insertPassages(rows.map((p) => ({
                projectId: job.projectId, documentId: job.documentId, version: job.version, ordinal: p.ordinal, page: p.page, text: p.text, isTable: p.isTable,
                tier3Ns: page.tier3Ns, tags: [], erasureKeys: [], pieceKeys: [], valueSubjects: null, vector: p.embedding, embeddingModel: EMBEDDING_SPACE_STAMP,
            })));
            await tx.saveRegistry(page.memoryId, sealedFamilyOf(page.sealed, page.tier3Ns, page.typeMap));
            await tx.finishPages({ taken: [{ jobId: page.jobId, written: rows.length }], superseded: [], anotherList: [], erased: [], refused: [] }, null);
            await tx.enqueueNext(stageJobOf(job.documentId, job.version, 2));
            return { written: rows.length };
        });
        return committed.kind === 'committed' ? { written: committed.value.written } : { unwritten: committed.kind };
    } catch (failure) {
        return failureOf(failure);
    }
}

/** A statement outside a transaction, one parameter of ROWS texts' bytes, watched and not kept. */
async function statement(watched: Array<WeakRef<object>>): Promise<Record<string, unknown>> {
    const parameter = randomBytes(ROWS * TEXT_BYTES);
    watched.push(new WeakRef(parameter));
    try {
        await client.forRequest(new AbortController().signal).execute(sql`SELECT octet_length(${parameter}::bytea) AS n`);
        return { written: 0 };
    } catch (failure) {
        return failureOf(failure);
    }
}

/** Whether the collector took each input a step watched. */
async function taken(watched: Array<WeakRef<object>>): Promise<boolean[]> {
    await settled();
    return watched.map((ref) => ref.deref() === undefined);
}

try {
    await client.db.execute(sql`SELECT 1 AS opened`);
    await queue.db.execute(sql`SELECT 1 AS opened`);
    await measure('baseline');
    const writtenInputs: Array<WeakRef<object>> = [];
    say('written', await stage('Passage 0', writtenInputs));
    await measure('written');
    const failedInputs: Array<WeakRef<object>> = [];
    relay.arm(mode !== 'refused');
    const failed = mode === 'statement' ? await statement(failedInputs) : await stage(mode === 'refused' ? refusedText : 'Passage 0', failedInputs);
    relay.arm(false);
    say('failed', { ...failed, cuts: relay.cuts() });
    await measure('failed');
    say('taken', { written: await taken(writtenInputs), failed: await taken(failedInputs) });
    // The control: memory of known sizes kept, on the heap and outside it, and watched -- the measures and the watch must
    // see what this process does keep.
    const control = { heap: new Array<number>(HEAP_CONTROL_BYTES / 8).fill(0.5), external: Buffer.alloc(EXTERNAL_CONTROL_BYTES, 1) };
    const controlWatched = [new WeakRef(control)];
    await measure('control');
    say('control', { heapBytes: HEAP_CONTROL_BYTES, externalBytes: EXTERNAL_CONTROL_BYTES, taken: await taken(controlWatched), kept: control.heap.length + control.external.length > 0 });
} finally {
    await client.close();
    await queue.close();
    await relay.close();
}
