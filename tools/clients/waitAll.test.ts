// A write followed to the end of its version's last stage (apps/cli/src/commands/jobs.ts): `--wait-all` on `gb memories ingest` and on `gb jobs
// get`, by a key given ingest alone, through the real core, masker and worker; `--wait` beside it, which ends with the first stage and says
// what goes on; and a core of 1.0.x, which says nothing of a version's later stages. The paces, the lines and each way a stage ends are held on
// a clock the lesson moves, over the job as the core answers it (services/core/src/http/jobStages.test.ts). Needs a server: DATABASE_URL, or
// the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Context } from '../../apps/cli/src/context.ts';
import { followPages, followVersion } from '../../apps/cli/src/commands/jobs.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble } from '../../packages/model-client/src/testing/transport.ts';
import { GenesysBrainError, refusedHere, type GenesysBrain, type Job } from '../../packages/sdk/src/index.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { worldStageAnswer } from '../sealed/testing/worker.ts';
import { relayOf } from './testing/lyingCore.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { clientsWorld } from './testing/world.ts';

const ID = 'job_TEST';
const AT = '2026-11-16T12:00:00.000Z';
type Stages = NonNullable<Job['laterStages']>;
/** A later stage waiting or running, and one ended with `outcome`. */
const open = (stage: number, state: 'queued' | 'running' = 'queued') => ({ stage, state });
const ended = (stage: number, outcome: object = { written: 1 }, state = 'succeeded') => ({ stage, state, finishedAt: AT, outcome });
/** The write's job as it stands with its first stage committed, `laterStages` after it. */
const written = (...laterStages: object[]) => ({ jobId: ID, state: 'succeeded', documentId: `doc_${'0'.repeat(32)}`, version: 1, outcome: { written: 2 }, laterStages: laterStages as unknown as Stages }) as Job;
const waiting = { jobId: ID, state: 'queued', laterStages: [] as Stages } as Job;

type Follow = (ctx: Context, client: GenesysBrain) => Promise<number>;

/**
 * What following a job over `reads` came to, on a clock the lesson moves a second at a time: each read the job answered or the refusal thrown,
 * and the last answered again for as long as it is asked; the seconds waited before each read after the first, the fields each asked, and both
 * streams.
 */
async function following(t: TestContext, reads: ReadonlyArray<Job | GenesysBrainError>, follow: Follow, format: 'json' | 'ndjson' = 'ndjson') {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const [out, err, waits, asked] = [[] as string[], [] as string[], [] as number[], [] as Array<string | undefined>];
    const client = {
        getJob: async ({ fields }: { readonly fields?: string }, options: { readonly answered?: (status: number, headers: Headers) => void }) => {
            const answer = reads[asked.push(fields) - 1] ?? reads.at(-1)!;
            if (answer instanceof GenesysBrainError) throw answer;
            options.answered?.(200, new Headers(['queued', 'running'].includes(answer.state) ? { 'retry-after': '2' } : {}));
            return answer;
        },
    } as unknown as GenesysBrain;
    const ctx = { format, io: { signal: new AbortController().signal, streams: { out: (text: string) => out.push(text), err: (text: string) => err.push(text) } } } as unknown as Context;
    const turn = () => new Promise((resolve) => { setImmediate(resolve); });
    let status: number | GenesysBrainError | null = null;
    void follow(ctx, client).then((at) => { status = at; }, (error: GenesysBrainError) => { status = error; });
    try {
        await turn();
        while (status === null && asked.length < 100) {
            const from = asked.length;
            let waited = 0;
            while (asked.length === from && status === null && waited < 100) {
                t.mock.timers.tick(1_000);
                waited += 1;
                await turn();
            }
            waits.push(waited);
        }
    } finally {
        t.mock.timers.reset();
    }
    return { status: status as number | GenesysBrainError | null, waits, asked, out: out.join('').split('\n').filter((line) => line !== '').map((line) => JSON.parse(line) as Job), err: err.join('').trimEnd().split('\n') };
}

const all = (fields?: string): Follow => async (ctx, client) => (await followVersion(ctx, client, 'prj_TEST', ID, fields)).status;
const AGAIN = 'gb: next step: put right what its outcome names, then send the write again, under a new --idempotency-key where you give one: the same key gives this job back.';

// @lesson -- red with the wait ended at the job's own end, its first stage's: its brief and its records were still to come, and nothing said
// so.
test('@lesson --wait-all goes on past the job\'s end to its version\'s last stage: the job again at each state a stage is seen in, a line of the stderr as each ends; read slower the longer nothing changes, 2 s to 15', async (t) => {
    const seen = await following(t, [
        waiting, written(open(2)), written(open(2)), written(open(2)), written(open(2, 'running')), written(ended(2), open(3)),
        ...Array.from({ length: 7 }, () => written(ended(2), open(3))), written(ended(2), ended(3, { written: 4 })),
    ], all());
    assert.equal(seen.status, 0);
    // The job's own wait is the core's Retry-After; then two seconds, half as long again at each read that finds nothing new, 15 at the most.
    assert.deepEqual(seen.waits, [2, 2, 3, 5, 2, 2, 3, 5, 7, 11, 15, 15, 15]);
    assert.deepEqual(seen.out.map((job) => [job.state, ...(job.laterStages ?? []).map(({ state }) => state)]),
        [['queued'], ['succeeded', 'queued'], ['succeeded', 'running'], ['succeeded', 'succeeded', 'queued'], ['succeeded', 'succeeded', 'succeeded']], 'each state once');
    assert.deepEqual(seen.err, [
        'gb: the write is found by its passages, and its brief and its records go on', 'gb: its brief is written, and its records go on', 'gb: its 4 records are written: its last stage has ended',
    ]);
});

test('@lesson the exit status of --wait-all is how the last stage ended, each end said by the names its outcome holds, and what to do where it is not written: 0, 2 for one refused, 1 for one that failed or was abandoned', async (t) => {
    const refused = { reason: 'masked_before_an_erasure' };
    const failed = { failure: 'ModelCallMisconfigured', code: 'invalid_api_key' };
    const nothing = { written: 0, unchanged: 'older_version' };
    const own = (state: string, outcome: object) => ({ jobId: ID, state, documentId: `doc_${'0'.repeat(32)}`, version: 1, outcome, laterStages: [] as Stages }) as unknown as Job;
    for (const [what, job, status, said] of [
        ['whole, a record', written(ended(2), ended(3)), 0, ['gb: its one record is written: its last stage has ended']],
        ['whole, no record', written(ended(2, { written: 0 }), ended(3, { written: 0 })), 0, ['gb: it has no record: its last stage has ended']],
        ['its records failed', written(ended(2), ended(3, failed, 'failed')), 1,
            ['gb: its records ended failed (ModelCallMisconfigured invalid_api_key): no later stage follows, and the write stays found by its passages', AGAIN]],
        ['its brief refused', written(ended(2, refused, 'refused')), 2, ['gb: its brief ended refused (masked_before_an_erasure): no later stage follows, and the write stays found by its passages', AGAIN]],
        ['its brief abandoned', written(ended(2, { reason: 'project_replaced' }, 'abandoned')), 1, ['gb: its brief ended abandoned (project_replaced): no later stage follows, and the write stays found by its passages', AGAIN]],
        ['a later release\'s end', written(ended(2, {}, 'postponed')), 1, ['gb: its brief ended postponed: no later stage follows, and the write stays found by its passages', AGAIN]],
        ['its brief overtaken', written(ended(2, nothing)), 0, ['gb: its brief ended with nothing written (older_version): a later version of its document, a deletion or an erasure came first']],
        ['taken in by a later version', written(), 0, ['gb: no later stage is this write\'s own: a later version of its document took it in']],
        ['the write overtaken', own('succeeded', nothing), 0, ['gb: the write changed nothing (older_version): no later stage follows it']],
        ['the write refused', own('refused', refused), 2, [`gb: the write's job ${ID} ended refused (masked_before_an_erasure): nothing of it is written, and no later stage follows it`, AGAIN]],
        ['the write failed', own('failed', failed), 1, [`gb: the write's job ${ID} ended failed (ModelCallMisconfigured invalid_api_key): nothing of it is written, and no later stage follows it`, AGAIN]],
    ] as const) {
        const seen = await following(t, [job], all());
        assert.deepEqual([seen.status, seen.asked.length, seen.out.length, seen.err], [status, 1, 1, said], what);
    }
});

// @lesson -- red with a core that says nothing of the later stages waited on for ever, or taken for one whose version is whole.
test('@lesson before a core of 1.0.x --wait-all says that the later stages are not told, and waits as --wait does; the fields asked with a name that core refuses are asked again without it, and any other refusal is the command\'s', async (t) => {
    const { laterStages: _, ...before } = written();
    const old = 'gb: the write is found by its passages, and this core does not say how far its brief and its records are: --wait-all has waited as --wait does';
    const whole = await following(t, [{ jobId: ID, state: 'queued', documentId: before.documentId, version: 1 } as Job, before], all());
    assert.deepEqual([whole.status, whole.asked, whole.waits, whole.err], [0, [undefined, undefined], [2], [old]]);
    const unknown = new GenesysBrainError({ code: 'invalid_request', action: 'fix_request', retryable: false, title: 'TEST', status: 400 });
    const chosen = await following(t, [unknown, { jobId: ID, state: 'succeeded' }], all('state'));
    assert.deepEqual([chosen.status, chosen.asked, chosen.err], [0, ['state,outcome,laterStages', 'state,outcome'], [old]]);
    // The controls: this release's core, the name taken; and a refusal of anything else, thrown as it came after one read.
    const now = await following(t, [{ jobId: ID, state: 'succeeded', laterStages: [ended(2), ended(3)] as unknown as Stages }], all('state'));
    assert.deepEqual([now.status, now.asked, now.err], [0, ['state,outcome,laterStages'], ['gb: its one record is written: its last stage has ended']]);
    const gone = refusedHere('interrupted', 'none', 'TEST');
    const thrown = await following(t, [gone], all('state'));
    assert.deepEqual([thrown.status, thrown.asked.length], [gone, 1]);
});

// @lesson -- red with the outcome not asked beside the fields a line gives (apps/cli/src/commands/jobs.ts, followVersion): a write that changed
// nothing would be said taken in by a later version, and one that failed would be said with no reason.
test('@lesson --wait-all with --fields asks for the outcome too, before a core of 1.0.x as before this one: what changed nothing is said so, with why, and what failed by its names; a name the line gives is asked once', async (t) => {
    const nothing = { jobId: ID, state: 'succeeded', outcome: { written: 0, unchanged: 'same_content' }, laterStages: [] as Stages } as unknown as Job;
    const said = 'gb: the write changed nothing (same_content): no later stage follows it';
    for (const [fields, asked] of [['state', 'state,outcome,laterStages'], ['state,outcome', 'state,outcome,laterStages'], ['laterStages', 'laterStages,outcome'], ['outcome,laterStages', 'outcome,laterStages']] as const) {
        const seen = await following(t, [nothing], all(fields));
        assert.deepEqual([seen.status, seen.asked, seen.err], [0, [asked], [said]], fields);
    }
    const unknown = new GenesysBrainError({ code: 'invalid_request', action: 'fix_request', retryable: false, title: 'TEST', status: 400 });
    const { laterStages: _, ...older } = nothing;
    const before = await following(t, [unknown, older as Job], all('state'));
    assert.deepEqual([before.status, before.asked, before.err], [0, ['state,outcome,laterStages', 'state,outcome'], [said]]);
    const failed = await following(t, [{ jobId: ID, state: 'failed', outcome: { failure: 'ModelCallMisconfigured', code: 'invalid_api_key' }, laterStages: [] as Stages } as unknown as Job], all('state'));
    assert.deepEqual([failed.status, failed.err], [1, [`gb: the write's job ${ID} ended failed (ModelCallMisconfigured invalid_api_key): nothing of it is written, and no later stage follows it`, AGAIN]]);
    // Both refused: the refusal of the fields given is the command's, the later stages asked for by name.
    const own = await following(t, [unknown], all('state,laterStages'));
    assert.deepEqual([own.status, own.asked], [unknown, ['state,laterStages,outcome']]);
});

test('@lesson a document\'s pages are followed to the end of the last page\'s version, which holds them all: each page\'s own end first, one that ended otherwise said and told by the exit status where the last stage succeeded', async (t) => {
    const pages = [1, 2, 3].map((number) => ({ number, jobId: `job_TEST_${number}` }));
    const follow: Follow = (ctx, client) => followPages(ctx, client, 'prj_TEST', pages);
    const overtaken = written(ended(2, { written: 0, unchanged: 'older_version' }));
    const refused = { jobId: ID, state: 'refused', outcome: { reason: 'masked_before_a_veto' }, laterStages: [] as Stages } as unknown as Job;
    const whole = await following(t, [overtaken, written(), written(open(2)), written(ended(2), ended(3))], follow);
    assert.deepEqual([whole.status, whole.asked.length, whole.err], [0, 4, ['gb: the write is found by its passages, and its brief and its records go on', 'gb: its one record is written: its last stage has ended']]);
    const one = await following(t, [written(), refused, written(ended(2), ended(3))], follow);
    assert.deepEqual([one.status, one.err[0]], [2, 'gb: page 2\'s job job_TEST_2 ended refused (masked_before_a_veto): nothing of the page is written']);
    const last = await following(t, [written(), refused, written(ended(2, { failure: 'TEST' }, 'failed'))], follow);
    assert.equal(last.status, 1, 'the last stage\'s own end first');
});

// ------------------------------------------------------------------------------------------------------------- through the core

const TEXT = 'Ostrava Freight moved its depot to Harbour Road.';

test('@lesson through the core and its worker, by a key of ingest alone: --wait-all ends with the version\'s third stage, --wait with the first, exit 0 with what goes on said; a document\'s pages to the last page\'s; and against a core of 1.0.x', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    // Before the worker: the write waits, and so does whoever follows it.
    const wait = world.start(['memories', 'ingest', '--content', TEXT, '--wait-all'], agent);
    const worker = await world.worker(t);
    const run = await wait.done;
    const job = ok<Job>(run, 'gb memories ingest --wait-all');
    assert.deepEqual([job.state, job.version, (job.laterStages ?? []).map(({ stage, state }) => [stage, state])], ['succeeded', 1, [[2, 'succeeded'], [3, 'succeeded']]], run.stdout);
    assert.match(run.stderr, /^gb: its one record is written: its last stage has ended$/mu);
    const states = (await world.gb(['jobs', 'get', job.jobId, '--wait-all', '--format', 'ndjson'], agent));
    assert.deepEqual([states.status, states.stdout.trimEnd().split('\n').length, states.stderr], [0, 1, 'gb: its one record is written: its last stage has ended\n'], 'a version that is whole is answered at once');
    // --wait on it says nothing: no stage is still to come.
    assert.deepEqual([(await world.gb(['jobs', 'get', job.jobId, '--wait'], agent))].map(({ status, stderr }) => [status, stderr]), [[0, '']]);

    // A document of two pages, each a version of its own: followed to the second's last stage.
    const file = join(world.workdir, 'depot.json');
    writeFileSync(file, JSON.stringify({ pages: ['The depot on Harbour Road opens at six.', 'Deliveries to the depot need a pass.'] }));
    const document = await world.gb(['memories', 'ingest', '--document', file, '--wait-all'], agent);
    const sent = ok<{ readonly pages: ReadonlyArray<{ readonly jobId: string }> }>(document, 'gb memories ingest --document --wait-all');
    const second = ok<Job>(await world.gb(['jobs', 'get', sent.pages[1]!.jobId], agent), 'gb jobs get');
    assert.deepEqual([sent.pages.length, second.version, (second.laterStages ?? []).map(({ state }) => state)], [2, 2, ['succeeded', 'succeeded']]);
    assert.match(document.stderr, /its last stage has ended$/mu);

    // A core of 1.0.x, which holds no name of the later stages: a relay before this one that takes it away, and refuses it asked.
    const old = await relayOf(t, world.connect, (answer) => {
        if (!/\/jobs\/job_[0-9a-f]{32}$/u.test(answer.path) || answer.status !== 200) return answer;
        const { laterStages: _, ...before } = JSON.parse(answer.body) as Record<string, unknown>;
        return { ...answer, body: JSON.stringify(before) };
    });
    ok(await world.gb([...world.profileArgs().map((arg) => (arg === world.connect ? old.url : arg)), '--force']), 'gb profile add, through the relay');
    const before = await world.gb(['jobs', 'get', job.jobId, '--wait-all'], agent);
    assert.deepEqual([before.status, 'laterStages' in JSON.parse(before.stdout), before.stderr], [0, false,
        'gb: the write is found by its passages, and this core does not say how far its brief and its records are: --wait-all has waited as --wait does\n']);
    assert.equal((await world.gb(['jobs', 'get', job.jobId, '--wait'], agent)).stderr,
        'gb: the write is found by its passages, and its brief and its records may go on: this core does not say how far they are\n');
    await worker.close();
});

test('@lesson through the core and its worker: --wait ends with the first stage, exit 0, and says what goes on and what follows it; a third stage whose model refuses it is the exit status 1 of --wait-all, the write found all the same', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const models = (answer: Parameters<typeof providerDouble>[0]) => ({ models: { transport: providerDouble(answer), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    // A first stage that ends, and a brief whose model is past its rate for a minute: put back, still to come.
    const limited = await world.worker(t, models(() => ({ limited: 60_000 })));
    const waited = await world.gb(['memories', 'ingest', '--content', TEXT, '--publish', '--wait'], agent);
    const job = ok<Job>(waited, 'gb memories ingest --wait');
    assert.deepEqual([job.state, job.laterStages?.length, job.laterStages?.[0]?.finishedAt], ['succeeded', 1, undefined], waited.stdout);
    assert.equal(waited.stderr, `gb: the write is found by its passages, and its brief and its records go on: gb jobs get ${job.jobId} --wait-all follows them to their end\n`);
    await limited.ended(2);
    await limited.close();
    world.h.clock.advance(120_000);
    const refusing = await world.worker(t, models((sent) => (sent.caller.startsWith(RECORDS_CALLER) ? { refuse: '400: the text refused' } : worldStageAnswer(sent))));
    const run = await world.gb(['jobs', 'get', job.jobId, '--wait-all'], agent);
    assert.equal(run.status, 1, run.stdout + run.stderr);
    assert.deepEqual((JSON.parse(run.stdout) as Job).laterStages?.map(({ stage, state }) => [stage, state]), [[2, 'succeeded'], [3, 'failed']]);
    assert.deepEqual(run.stderr.trimEnd().split('\n').slice(-2), ['gb: its records ended failed (ModelCallRefused): no later stage follows, and the write stays found by its passages', AGAIN]);
    const found = ok<{ data: unknown[] }>(await world.gb(['search', '--file', '-'], { ...agent, stdin: 'Where is the depot?' }), 'gb search');
    assert.ok(found.data.length > 0, 'found by its passages');
    await refusing.close();
});
