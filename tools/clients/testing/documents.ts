// A document's pages through `gb memories ingest --document`, as the clients' suites stop, kill and read one on the real core
// (tools/clients/documents.test.ts, documentWriters.test.ts, documentPlans.test.ts): where the CLI keeps a document's plan, the stop
// it printed, the masker gone at a given masking -- the event the channel's call, counted by the world, never a timer --, and what the
// core's own tables hold of the project: its pages' jobs and its versions' stages, and the passages of the version a reader sees, by
// document and page. A write the route admits is a page of a version of its document, its job held for the version's stages, the
// first of which the write that completes the version enqueues (the ingest by document). An assertion on what a killed run left
// says, when it fails, the order of the enqueues read then and the run's quiescence.

import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { availableParallelism, cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { PROCESS_MARK } from '../../tests/run.ts';
import { SHARD_VARIABLE } from '../../tests/shards.ts';
import type { CliRun, ClientsWorld } from './world.ts';

/** Three pages a document of the suites is made of. */
export const PAGES = ['TEST page one: Ada met Charles.', 'TEST page two: in London.', 'TEST page three: about the engine.'];

/** A file of the CLI's state folder, in the world's home. */
export const stateOf = (world: ClientsWorld, name: string): string => join(world.stateHome, 'genesysbrain', name);

/** The files the CLI keeps of its documents: a plan each, and what a run in the middle of making one leaves. */
export const documentsKept = (world: ClientsWorld): string[] => (existsSync(stateOf(world, 'documents')) ? readdirSync(stateOf(world, 'documents')) : []);

/** A plan as the CLI keeps it (commands/memories.ts), read by a suite that edits it. */
export type KeptPlan = {
    format: string;
    sourceDoc: string;
    pages: Array<{ number: number; memoryId: string; idempotencyKey: string }>;
    /** The version its pages are, sent whole (`--whole`): none of pages sent alone. */
    version?: { id: string; pages: string };
    /** Since when the plan knows no page of that version come. */
    quietSince?: string;
    stop: null | {
        sourceDoc: string; version: unknown; closes: unknown; page: number; memoryId: string; idempotencyKey: string; attempts: number;
        ingested: Array<{ number: number; memoryId: string; idempotencyKey: string; jobId: string; repeated: boolean; attempts: number }>;
    };
    /** Its MAC under the machine's local secret (commands/memories.ts, planMac). */
    mac?: string;
};

/** A refusal's problem, as the CLI printed it on its stdout. */
export const problemOf = (run: CliRun) => JSON.parse(run.stdout) as {
    code: string; action: string; status: number | null; detail?: string;
    document?: { sourceDoc: string; page: number; memoryId: string; idempotencyKey: string; ingested: Array<{ number: number; jobId: string }> };
};

/** A document as the CLI printed it once whole. */
export type DocumentDone = { sourceDoc: string; pages: Array<{ number: number; memoryId: string; jobId: string; repeated: boolean }> };

/** `act` when the masker's `n`th masking begins: the event is the channel's call, counted by the world, never a timer. The hook's removal. */
export function atMasking(world: ClientsWorld, n: number, act: () => void): () => void {
    let masked = world.calls.mask;
    Object.defineProperty(world.calls, 'mask', {
        configurable: true, enumerable: true, get: () => masked,
        set: (value: number) => { masked = value; if (value === n) act(); },
    });
    return () => Object.defineProperty(world.calls, 'mask', { configurable: true, enumerable: true, writable: true, value: masked });
}

/** The masker gone from its `n`th masking on, until the returned function brings it back. */
export function maskerGoneAt(world: ClientsWorld, n: number): () => void {
    const unhook = atMasking(world, n, () => { world.down = true; });
    return () => {
        world.down = false;
        unhook();
    };
}

/**
 * The `n`th answer the core gives an ingest's POST from now on: the event the boundary records (the harness's `answered`), never a
 * timer. What a suite waits for before it counts the requests of a run, where a run it killed left one with the core.
 */
export function ingestsAnswered(world: ClientsWorld, n: number): Promise<void> {
    const answered = world.h.answered;
    let seen = 0;
    return new Promise((resolve) => {
        Object.defineProperty(answered, 'push', {
            configurable: true, writable: true,
            value: (...items: typeof answered) => {
                const length = Array.prototype.push.apply(answered, items);
                seen += items.filter((a) => a.method === 'POST' && a.path?.endsWith('/memories') === true).length;
                if (seen >= n) {
                    delete (answered as { push?: unknown }).push;
                    resolve();
                }
                return length;
            },
        });
    });
}

/** The project's page jobs a suite counts once a run it killed has its answers: how many, which, and the server's clock then. */
export type Counted = { readonly jobs: number; readonly counted: readonly string[]; readonly at: string };

/** The count of a run it killed, in one statement: the page jobs it saw, by id, and the server's clock as it read them. */
export async function countedJobs(world: ClientsWorld, projectId: string): Promise<Counted> {
    const [row] = await world.h.scratch.sql<Array<{ counted: string[]; at: string }>>`
        SELECT coalesce(pg_catalog.array_agg(job_id ORDER BY job_id), '{}') AS counted, pg_catalog.clock_timestamp()::text AS at
        FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'page'`;
    return { jobs: row!.counted.length, counted: row!.counted, at: row!.at };
}

/**
 * The order of the project's enqueues, read now: the core's answers to the ingest's POSTs, each status and outcome -- how a statement its
 * request's end left ended, `settled`, among it --, and every job, a page's or a stage's, by its arrival on the server's clock, its
 * receipt's ticket and its state; against `count`, whether the count saw each page.
 */
export async function enqueueOrder(world: ClientsWorld, projectId: string, count?: Counted): Promise<string> {
    const answers = world.h.answered.filter((a) => a.method === 'POST' && a.path?.endsWith('/memories') === true).map((a) => ({ status: a.status, outcome: a.outcome }));
    const jobs = await world.h.scratch.sql<Array<Record<string, unknown>>>`SELECT j.job_id, j.kind, j.page_number, j.stage, j.document_version,
            j.receipt_ticket::text AS ticket, j.state, j.enqueued_at::text AS enqueued_at, j.key_id
        FROM core.ingest_jobs j WHERE j.project_id = ${projectId} ORDER BY j.enqueued_at, j.receipt_ticket, j.job_id`;
    const seen = count === undefined ? jobs : jobs.map((j) => (j.kind === 'page' ? { ...j, counted: count.counted.includes(String(j.job_id)) } : j));
    return `the enqueues: ${JSON.stringify({ ...(count === undefined ? {} : { count: { jobs: count.jobs, at: count.at } }), answers, jobs: seen })}`;
}

/**
 * The run's quiescence as this process sees it: the load averages, the CPUs, and the shard and the run the test runner and the remote's
 * workflow name in its environment. No other process is read.
 */
export function quiescence(): string {
    const env = process.env;
    return `the run: ${JSON.stringify({
        load: loadavg().map((n) => Number(n.toFixed(2))), cpus: availableParallelism(), cpu: cpus()[0]?.model.trim() ?? null,
        shard: env[SHARD_VARIABLE] ?? null, concurrency: env.GENESYSBRAIN_TEST_CONCURRENCY ?? null, runner: env[PROCESS_MARK] ?? null, pid: process.pid,
        remote: env.GITHUB_RUN_ID === undefined ? null : { run: env.GITHUB_RUN_ID, attempt: env.GITHUB_RUN_ATTEMPT ?? null, job: env.GITHUB_JOB ?? null },
    })}`;
}

/**
 * assert.deepEqual(actual, expected, message) on what a run killed left, the count taken after its answers: when they differ, the message
 * carries the order of the enqueues read at that moment, against the count, and the run's quiescence.
 */
export async function equalOrTold(world: ClientsWorld, projectId: string, count: Counted, actual: unknown, expected: unknown, message: string): Promise<void> {
    const told = isDeepStrictEqual(actual, expected) ? message : `${message}\n${await enqueueOrder(world, projectId, count)}\n${quiescence()}`;
    assert.deepEqual(actual, expected, told);
}

/** The project's writes' jobs, counted on the core's own table: a job a page the route admitted, never a stage of a version. */
export async function jobsOf(world: ClientsWorld, projectId: string): Promise<number> {
    const rows = await world.h.scratch.sql<Array<{ n: string }>>`SELECT count(*)::text AS n FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'page'`;
    return Number(rows[0]!.n);
}

/**
 * The versions the project's documents received, counted on the core's own table (core.document_receipts): one a page the route admitted
 * where the CLI sends a document's pages alone, each a version of its own -- its document's newest received before it with its page added
 * --, and one of them all where it sends them whole; a page asked again under its key moves none.
 */
export async function versionsOf(world: ClientsWorld, projectId: string): Promise<number> {
    const rows = await world.h.scratch.sql<Array<{ n: string }>>`SELECT count(*)::text AS n FROM core.document_receipts WHERE project_id = ${projectId}`;
    return Number(rows[0]!.n);
}

/**
 * The passages of the version a reader sees of each of the project's documents, by the document's id and the page: the version, and
 * how many passages each page holds -- a page of the suites one --, its first stage's.
 */
export async function passagesOf(world: ClientsWorld, projectId: string): Promise<Array<{ source_doc: string; page: number; version: number; n: string }>> {
    return world.h.scratch.sql<Array<{ source_doc: string; page: number; version: number; n: string }>>`
        SELECT d.source_doc, p.page, p.version, count(*)::text AS n FROM core.passages p JOIN core.documents d ON d.project_id = p.project_id AND d.document_id = p.document_id
        WHERE p.project_id = ${projectId} GROUP BY 1, 2, 3 ORDER BY 2, 1`;
}

/**
 * Each page of a document of three once, under one document: a version a page, each received once; every stage of them ended by a
 * worker of the test's -- a newer version's first stage leaves an older one's later stages unrun --; the newest version whole, a
 * passage a page in it; and each page's job ended by the first stage that took its write, written once.
 */
export async function onceEachUnderOneDocument(world: ClientsWorld, t: TestContext, projectId: string, sourceDoc: string): Promise<void> {
    assert.equal(await versionsOf(world, projectId), 3, 'a version a page, each received once');
    const worker = await world.worker(t);
    const endings = await worker.settled();
    assert.ok(endings.length >= 3 && endings.every((e) => e.state === 'succeeded'), `every stage succeeded: ${JSON.stringify(endings)}`);
    const [document] = await world.h.scratch.sql<Array<{ version: number; stage: number }>>`
        SELECT version, stage FROM core.documents WHERE project_id = ${projectId} AND source_doc = ${sourceDoc}`;
    assert.deepEqual([document?.version, document?.stage], [3, 3], 'the newest version a reader sees, its passages, its brief and its records');
    const rows = await passagesOf(world, projectId);
    assert.deepEqual(rows.map((r) => [r.source_doc, r.page, r.version, r.n]), [1, 2, 3].map((n) => [sourceDoc, n, 3, '1']), `each page written once, under one document: ${JSON.stringify(rows)}`);
    const pages = await world.h.scratch.sql<Array<{ page_number: number; state: string; outcome: unknown }>>`
        SELECT page_number, state, outcome FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'page' ORDER BY page_number`;
    assert.deepEqual(pages.map((p) => [p.page_number, p.state, p.outcome]), [1, 2, 3].map((n) => [n, 'succeeded', { written: 1 }]), 'each page\'s write taken once');
}
