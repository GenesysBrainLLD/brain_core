// An operation asked again through the route, whose statement holds its page's row and never commits: the network holds its Sync,
// and then its client goes away or its deadline passes. The route closes the asking's connection (packages/db/src/index.ts,
// `forRequest`) and the server rolls the statement back. The operation's job is its page, held, which no claim takes; its version's
// first stage ends the page in its own transaction, waits on the row the asking holds, and commits as soon as the asking is rolled
// back: nothing passed over and no timer fired. The control: the Sync let through, the asking commits, and the stage commits at
// once. The time is the suite's, each wait bounded by its test.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the repositories' suites.

import { test, type TestContext } from 'node:test';
import { heldWaits } from '../repositories/testing/waits.ts';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { connectDatabase } from '../../../../packages/db/src/index.ts';
import type { EmbeddingCallOptions, EmbeddingTransport } from '../embedding/transport.ts';
import { embeddingDouble } from '../embedding/testing/transport.ts';
import { stageAnswer } from '../ingest/document/testing/stageAnswers.ts';
import { statementLog } from '../repositories/testing/statementLog.ts';
import { maintenanceUrl } from '../repositories/testing/scratchDatabase.ts';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY, inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { firstStageOf, sealedFor, stagesMasker } from '../repositories/testing/maskedJob.ts';
import { createIngestWorker, type JobEnded, type WorkerTimer } from '../worker/ingestWorker.ts';
import { rows, startHarness } from './testing/harness.ts';
import type { EmbeddingsRequest } from '../../../../packages/model-client/src/index.ts';
import { providerDouble, CACHE_ON_NO_FAST, TEST_LINEUP } from '../../../../packages/model-client/src/testing/transport.ts';
import { TEST_CHANGE_OWNERS } from '../repositories/testing/changeOwners.ts';

const PERSON = '[PERSON_0123456789abcdef]';
const WAITS = { timeout: 30_000 };

/** The statement of the asking's that the relay lets run and whose Sync it holds: the job's, with its operation. */
const JOB_STATEMENT = 'INSERT INTO core.ingest_jobs';

/** Resolves once `holds` holds, polled on the event loop; rejects once the test runs out of time, so the loop ends with it. */
async function until(t: TestContext, holds: () => boolean | Promise<boolean>, what: string): Promise<void> {
    while (!(await holds())) {
        if (t.signal.aborted) throw new Error(`the test ran out of time waiting for ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** The worker's timer, fired by the suite: each armed timer kept with its delay until fired or disarmed. */
function manualTimer() {
    const timers = new Map<number, { readonly ms: number; readonly fire: () => void }>();
    let next = 0;
    const timer: WorkerTimer = (ms, fire) => {
        const id = next++;
        timers.set(id, { ms, fire });
        return () => { timers.delete(id); };
    };
    return {
        timer,
        armed: () => [...timers.values()].map((armed) => armed.ms),
        fireUpTo: (ms: number) => {
            const firing = [...timers.entries()].filter(([, armed]) => armed.ms <= ms);
            for (const [id] of firing) timers.delete(id);
            for (const [, armed] of firing) armed.fire();
            return firing.length;
        },
    };
}

type End = 'commit' | 'abandon' | 'deadline';

async function askedAgainNeverCommitting(t: TestContext, end: End): Promise<void> {
    const own = await startHarness({ relay: { holdingSync: JOB_STATEMENT } });
    // One cleanup, the harness's last and each step whatever the one before it did: a hook that throws skips the hooks
    // after it, and a worker left listening, or the log's relay, would keep the file alive. What is made below adds its
    // own close to it.
    let close: () => Promise<void> = async () => {};
    t.after(async () => {
        try {
            await close();
        } finally {
            await own.close();
        }
    });
    const w = rows(own);
    await w.project('prj', 'owner');
    await w.space('prj', 'default');
    await w.member('prj', 'default', 'member');

    // The worker on a client of its own, reached through the server's statement log; its stages' models and masker the suites'
    // doubles, each write's passages' vectors held until the suite opens them, by the word its content names.
    const url = new URL(maintenanceUrl());
    url.pathname = `/${own.scratch.name}`;
    const log = await statementLog(url.toString());
    close = () => log.close();
    const database = connectDatabase(log.url, { max: 4 });
    close = async () => {
        try {
            await database.close();
        } finally {
            await log.close();
        }
    };
    const gates = new Map<string, { readonly opened: Promise<void>; readonly open: () => void; held: boolean }>();
    const gateOf = (word: string) => {
        let gate = gates.get(word);
        if (gate === undefined) {
            let open!: () => void;
            const opened = new Promise<void>((resolve) => { open = resolve; });
            gate = { opened, open, held: false };
            gates.set(word, gate);
        }
        return gate;
    };
    const inner = embeddingDouble();
    const embeddings: EmbeddingTransport = {
        async embeddings(request: EmbeddingsRequest, options: EmbeddingCallOptions) {
            const word = /as (\w+) yesterday/.exec(request.input.join('\n'))?.[1];
            if (word !== undefined && options.caller.startsWith('PassageEmbedding_')) {
                const gate = gateOf(word);
                gate.held = true;
                await gate.opened;
            }
            return inner.embeddings(request, options);
        },
    };
    const timer = manualTimer();
    const endings: JobEnded[] = [];
    const worker = createIngestWorker({ changeOwners: TEST_CHANGE_OWNERS,
        masker: stagesMasker(), database, models: { transport: providerDouble((sent) => stageAnswer(sent.caller)), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST },
        embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' },
        now: own.clock.now, timerNow: own.clock.now, timer: timer.timer, onEnded: (ended) => { endings.push(ended); },
    });
    close = async () => {
        for (const gate of gates.values()) gate.open();
        try {
            let closed = false;
            const closing = worker.close({ drainMs: 1 }).finally(() => { closed = true; });
            for (let tick = 0; !closed && tick < 400; tick++) {
                timer.fireUpTo(Number.POSITIVE_INFINITY);
                await new Promise((resolve) => setTimeout(resolve, 5));
            }
            // A close that never settles fails the test, its connections closed all the same, so that the file ends.
            await database.close();
            assert.ok(closed, 'the worker closed within its drain');
            await closing;
        } finally {
            await log.close();
        }
    };
    const claims = () => log.statements().filter((text) => /^with "turn" as \(WITH RECURSIVE after_it\(project_id, n\)/i.test(text.trim())).length;
    const idle = () => database.connections().held === 0;
    await worker.start();
    await until(t, () => claims() === 2 && idle(), 'the worker idle after its start');
    const T0 = own.clock.now();

    const memoryId = inClientForm(randomUUID().replace(/-/g, ''));
    const bodyOf = (word: string) => ({ source: { type: 'text', content: `Met ${PERSON} as ${word} yesterday.`, memoryId, entityAnchors: [PERSON], epoch: 0 }, sealed: sealedFor([PERSON]) });
    const post = async (key: string, body: unknown, signal?: AbortSignal) => own.request('POST', '/v1/ingest', {
        service: SERVICE_IDENTITY.masker,
        headers: {
            [ADMISSION_TICKET_HEADER]: await own.ticketFor({ subject: 'member', projectId: 'prj', spaceId: 'default', idempotencyKey: key }),
            'x-memory-project-id': 'prj', 'x-memory-cluster-id': 'default', 'idempotency-key': key,
        },
        body, ...(signal === undefined ? {} : { signal }),
    });
    const jobOf = async (jobId: string) => (await own.scratch.sql<Array<{ finished_at: Date | null; state: string; outcome: unknown }>>`
        SELECT finished_at, state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`)[0]!;
    const waitingOnLocks = () => heldWaits(own.scratch.sql, own.scratch.name);

    // The memory's first write, its version's first stage held in its passages' vectors; its second, a version of its own, its first
    // stage claimed at once and held there too.
    const first = await post(randomUUID(), bodyOf('HELD'));
    assert.equal(first.status, 202, JSON.stringify(first.body));
    await until(t, () => gateOf('HELD').held, 'the first version\'s stage at its vectors');
    const key = randomUUID();
    const second = await post(key, bodyOf('SECOND'));
    assert.equal(second.status, 202);
    const secondId = (second.body as { jobId: string }).jobId;
    const secondStage = await firstStageOf(own.scratch.db, secondId);
    await until(t, () => gateOf('SECOND').held, 'the second version\'s stage at its vectors, claimed at once');
    // Its operation asked again, the relay letting its statement run and holding its Sync: the page's row locked by an update that
    // has not committed.
    own.relay!.hold(true);
    const leaving = new AbortController();
    t.signal.addEventListener('abort', () => leaving.abort(), { once: true });
    const repeat = post(key, bodyOf('SECOND'), leaving.signal).catch((error: Error) => ({ status: 0, body: error.name }));
    await own.relay!.nextHeld();
    own.relay!.hold(false);
    // The Sync held once the server has answered the Execute: the statement has run, and what it did is read, its row locked.
    await until(t, () => own.scratch.sql`SELECT 1 FROM core.ingest_jobs WHERE job_id = ${secondId} FOR UPDATE NOWAIT`
        .then(() => false, (e: { code?: string }) => { if (e.code === '55P03') return true; throw e; }), 'the second page\'s row locked by the asking');
    // The second version's stage goes on, and its transaction waits on a row the asking holds: nothing passes it over.
    gateOf('SECOND').open();
    await until(t, async () => await waitingOnLocks() === 1, 'the stage waiting on the asking\'s row');
    assert.deepEqual([(await jobOf(secondStage)).state, endings.length], ['running', 0], 'the stage holds its job, its commit waiting');
    if (end === 'commit') {
        assert.equal(own.relay!.release(), 1, 'the Sync let through');
    } else if (end === 'abandon') {
        leaving.abort();
    } else {
        // The route's deadline, then its grace, as often as the route needs: the asking is the one request in flight.
        let answered = false;
        void repeat.then(() => { answered = true; });
        await until(t, () => { own.timer.fireAll(); return answered; }, 'the asking answered at its deadline');
    }
    const asked = await repeat;
    if (end === 'commit') assert.deepEqual([asked.status, (asked.body as { jobId?: string }).jobId], [202, secondId], 'the asking answered with the job of the first time');
    else assert.notEqual(asked.status, 202, 'the asking never answered with its job');
    // The asking's statement ended, committed or rolled back on the server: the stage commits at once, no timer fired.
    await until(t, () => endings.some((ended) => ended.jobId === secondStage), 'the second version\'s stage\'s end');
    assert.deepEqual(endings.find((ended) => ended.jobId === secondStage), { jobId: secondStage, attempt: 1, state: 'succeeded', outcome: { written: 1 } });
    const row = await jobOf(secondStage);
    assert.deepEqual([row.state, row.finished_at!.getTime() - T0], ['succeeded', 0], 'committed once the row was let go, no timer fired');
    const page = await jobOf(secondId);
    assert.deepEqual([page.state, page.outcome], ['succeeded', { written: 1 }], 'the page ended by its version\'s stage');
    assert.ok(timer.armed().every((ms) => ms >= 300_000), `nothing passed over: no pause armed, the recovery's deadline and the jobs' alone: ${timer.armed()}`);
}

// @lesson -- red where the asking's client goes away, or its deadline passes, while its Sync is held, and a job the claims pass over
// waits for the recovery's deadline, 300 s: the stage waiting on its page's row commits once the asking is rolled back.
test('the control: the asking\'s Sync let through, it commits, and the stage that waited on its page\'s row commits at once', WAITS, (t) => askedAgainNeverCommitting(t, 'commit'));

test('the asking\'s client goes away while its Sync is held: rolled back, and the stage that waited on its page\'s row commits at once, no timer fired', WAITS, (t) => askedAgainNeverCommitting(t, 'abandon'));

test('the asking\'s deadline passes while its Sync is held: rolled back, and the stage that waited on its page\'s row commits at once, no timer fired', WAITS, (t) => askedAgainNeverCommitting(t, 'deadline'));
