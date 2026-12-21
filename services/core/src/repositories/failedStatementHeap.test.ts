// @lesson: a failed statement leaves nothing in the process. The driver keeps a failure's frames and its statement where no caller
// reaches them, with the statement's arguments, their Bind text, Drizzle's message naming each, and the callback with what it wrote;
// so the client lets go of a failed statement's parameters, a transaction's callback and the frames of what it threw
// (packages/db/src/index.ts, lettingGoOnFailure).
//
// Measured in a child of its own, run with --expose-gc (testing/failedStatementChild.ts): the heap and the memory outside it after full
// collections, before a version's first stage, after it and after its failure, within 4 MiB and 2 MiB at 800 passages of 20,000
// characters; a WeakRef on each input the collector must take; and a control of known sizes the measures must see. A stage's
// transaction is the step (services/core/src/repositories/documentStages.ts, runStage).
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up), as the other suites in this directory.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createScratchDatabase } from './testing/scratchDatabase.ts';

/** What a failure may leave of the family or the statement, after full collections: far below what it left, far above the noise. */
const HEAP_BOUND_BYTES = 4 * 1_048_576;
const EXTERNAL_BOUND_BYTES = 2 * 1_048_576;

/** The text of the passage the refused stage's database refuses. */
const REFUSED_TEXT = 'a row the database refuses';

const CHILD = fileURLToPath(new URL('./testing/failedStatementChild.ts', import.meta.url));

type Event = Record<string, unknown> & { readonly event: string };

/**
 * The child's run in `mode` on a scratch database of this suite's, with the WORLD its steps write into -- and, for a
 * refused stage, a CHECK that refuses a passage of REFUSED_TEXT --: the lines it printed, and how it ended; killed with its
 * test, or past its own bound; the database dropped once the child has ended.
 */
async function childRun(t: TestContext, mode: string): Promise<{ readonly events: Event[]; readonly code: number | null; readonly signal: string | null; readonly stderr: string }> {
    const db = await createScratchDatabase();
    try {
        // WORLD: the project, its Space and its owner, whose writes the child's stages commit (testing/failedStatementChild.ts).
        await db.sql`INSERT INTO core.users (subject) VALUES ('owner-heap')`;
        const [{ incarnation_id: incarnation }] = await db.sql<{ incarnation_id: string }[]>`
            INSERT INTO core.projects (project_id, owner_id, project_name)
            VALUES ('prj_heap', 'owner-heap', 'Heap') RETURNING incarnation_id`;
        await db.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES ('prj_heap', 'default', 'Default Space')`;
        if (mode === 'refused') {
            await db.sql.unsafe(`ALTER TABLE core.passages ADD CONSTRAINT failed_statement_refuses CHECK (text IS DISTINCT FROM '${REFUSED_TEXT}')`);
        }
        return await new Promise((resolve) => {
            const child = spawn(process.execPath, ['--expose-gc', CHILD, mode, db.name, incarnation, REFUSED_TEXT],
                { env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
            let out = '';
            let stderr = '';
            child.stdout.on('data', (d) => { out += d; });
            child.stderr.on('data', (d) => { stderr += d; });
            const killed = () => child.kill('SIGKILL');
            t.signal.addEventListener('abort', killed, { once: true });
            const bound = setTimeout(killed, 60_000);
            child.on('close', (code, signal) => {
                clearTimeout(bound);
                t.signal.removeEventListener('abort', killed);
                const events = out.split('\n').filter((line) => line.startsWith('{')).map((line) => JSON.parse(line) as Event);
                resolve({ events, code, signal, stderr });
            });
        });
    } finally {
        await db.drop();
    }
}

/** What a child's run comes to, as the tests read it: how each step ended, what each left, what the collector took, and the control. */
async function leftBy(t: TestContext, mode: string) {
    const run = await childRun(t, mode);
    const said = (event: string) => run.events.find((each) => each.event === event);
    const memory = (label: string) => run.events.find((each) => each.event === 'memory' && each.label === label) as { heapUsed: number; external: number } | undefined;
    const [baseline, written, failed, control] = ['baseline', 'written', 'failed', 'control'].map(memory);
    assert.ok(baseline && written && failed && control, `the child measured every step: ${run.stderr.slice(0, 2000)}`);
    const fields = (event: string) => Object.fromEntries(Object.entries(said(event) ?? {}).filter(([key]) => key !== 'event'));
    const { cuts, ...failedStep } = fields('failed');
    const kept = fields('control');
    return {
        exit: { code: run.code, signal: run.signal },
        written: fields('written'),
        failed: failedStep,
        cuts,
        // What each step left, past the bounds: zero where it left none.
        left: {
            written: { heap: Math.max(0, written.heapUsed - baseline.heapUsed - HEAP_BOUND_BYTES), external: Math.max(0, written.external - baseline.external - EXTERNAL_BOUND_BYTES) },
            failed: { heap: Math.max(0, failed.heapUsed - written.heapUsed - HEAP_BOUND_BYTES), external: Math.max(0, failed.external - written.external - EXTERNAL_BOUND_BYTES) },
        },
        taken: fields('taken'),
        // The control: memory the child keeps, seen by the measures to nine tenths of its size at least, and not taken.
        control: {
            heapSeen: control.heapUsed - failed.heapUsed >= 0.9 * Number(kept.heapBytes),
            externalSeen: control.external - failed.external >= 0.9 * Number(kept.externalBytes),
            taken: kept.taken,
        },
        sizes: { heapControl: kept.heapBytes, externalControl: kept.externalBytes },
    };
}

/**
 * What a connection cut under its message fails with, as the socket and the driver say it -- the pipe broken under the
 * write, the connection reset, or closed --, and as the stage's transaction hands it on: the race the transaction's end runs
 * decides which of its failures arrives first (packages/db/src/index.ts, sessionOf), and the socket which it is.
 */
const CUT_FAILURES = ['EPIPE', 'ECONNRESET', 'CONNECTION_CLOSED'];

const NOTHING_LEFT = { written: { heap: 0, external: 0 }, failed: { heap: 0, external: 0 } };
const CONTROL_SEEN = { heapSeen: true, externalSeen: true, taken: [false] };
const CONTROL_SIZES = { heapControl: HEAP_BOUND_BYTES, externalControl: EXTERNAL_BOUND_BYTES };

test('a stage whose connection is cut under its passages\' INSERT, as the server cuts one whose message passes its bound, leaves nothing of its rows in the process: the heap and the memory outside it come back, and the collector takes its job, its source and its passages', { timeout: 120_000 }, async (t) => {
    const seen = await leftBy(t, 'cut');
    assert.ok(CUT_FAILURES.includes(String(seen.failed.code)), JSON.stringify(seen.failed));
    assert.deepEqual({ ...seen, failed: {} }, {
        exit: { code: 0, signal: null }, written: { written: 800 }, failed: {}, cuts: 1,
        left: NOTHING_LEFT, taken: { written: [true, true, true], failed: [true, true, true] },
        control: CONTROL_SEEN, sizes: CONTROL_SIZES,
    });
});

test('a stage one of whose rows the server refuses, its session alive, leaves nothing of its rows in the process either', { timeout: 120_000 }, async (t) => {
    const seen = await leftBy(t, 'refused');
    assert.deepEqual(seen, {
        exit: { code: 0, signal: null }, written: { written: 800 }, failed: { failure: 'StageStoreFailure', code: '23514' }, cuts: 0,
        left: NOTHING_LEFT, taken: { written: [true, true, true], failed: [true, true, true] },
        control: CONTROL_SEEN, sizes: CONTROL_SIZES,
    });
});

test('a statement outside a transaction whose connection is cut under it leaves nothing of its parameter in the process', { timeout: 120_000 }, async (t) => {
    const seen = await leftBy(t, 'statement');
    assert.ok(CUT_FAILURES.includes(String(seen.failed.code)), JSON.stringify(seen.failed));
    assert.deepEqual({ ...seen, failed: {} }, {
        exit: { code: 0, signal: null }, written: { written: 800 }, failed: {}, cuts: 1,
        left: NOTHING_LEFT, taken: { written: [true, true, true], failed: [true] },
        control: CONTROL_SEEN, sizes: CONTROL_SIZES,
    });
});
