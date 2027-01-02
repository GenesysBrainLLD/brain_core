// A write followed to the end of its version's last stage (apps/cli/src/commands/jobs.ts): `--wait-all` on `gb memories ingest` and on `gb jobs
// get`, by a key given ingest alone, through the real core, masker and worker; `--wait` beside it, which ends with the first stage and says
// what may go on; and a core of 1.0.x, which refuses the list of fields that names a version's later stages. The paces, the lines, each way a
// stage ends and each way a read fails are held on a clock the lesson moves, over the job as the core answers it
// (services/core/src/http/jobStages.test.ts). Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Context } from '../../apps/cli/src/context.ts';
import { followPages, followVersion } from '../../apps/cli/src/commands/jobs.ts';
import { TO_ITS_RELEASE } from '../../apps/cli/src/output.ts';
import { JOB_FIELDS } from '../../packages/masker-wire/src/index.ts';
import { CACHE_ON_NO_FAST, TEST_LINEUP, providerDouble, type Outcome } from '../../packages/model-client/src/testing/transport.ts';
import { GenesysBrainError, refusedHere, type GenesysBrain, type Job } from '../../packages/sdk/src/index.ts';
import { problemOf } from '../../packages/surface/src/problems.ts';
import { RECORDS_CALLER } from '../../services/core/src/ingest/document/records.ts';
import { worldStageAnswer } from '../sealed/testing/worker.ts';
import { loopbackFront, profileThrough } from './testing/front.ts';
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
/** Every field of a job, as `--wait-all` names them where its line names none. */
const EVERY = JOB_FIELDS.join(',');
/** A core's refusal of a read, its issues these: the list of fields by the name it does not hold, or past its bound. */
const refusal = (...issues: object[]) => new GenesysBrainError({ code: 'invalid_request', action: 'fix_request', retryable: false, title: 'TEST', status: 400, problem: { ...problemOf('invalid_request'), issues } });
const UNKNOWN = { in: 'query', name: 'fields', code: 'unknown_field' };
const PAST = { in: 'query', name: 'fields', code: 'malformed_parameter' };
const OLDER = 'gb: the write\'s job has succeeded, and this core does not say how far its brief and its records are: --wait-all has waited as --wait does';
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
    assert.deepEqual([...new Set(seen.asked)], [EVERY], 'every field asked by its name, at every read: the core answers the later stages so alone');
    assert.deepEqual(seen.err, [
        'gb: the write\'s job has succeeded, and its brief and its records go on', 'gb: its brief is written, and its records go on', 'gb: its 4 records are written: its last stage has ended',
    ]);
});

// @lesson -- red with a write said found by its passages: its job has succeeded all the same where its document was deleted, withheld or
// overtaken meanwhile, and nobody asked whether it is found.
test('@lesson the exit status of --wait-all is how the last stage ended, each end said by the names its outcome holds, and what to do where it is not written: 0, 2 for one refused, 1 for one that failed or was abandoned', async (t) => {
    const refused = { reason: 'masked_before_an_erasure' };
    const failed = { failure: 'ModelCallMisconfigured', code: 'invalid_api_key' };
    const nothing = { written: 0, unchanged: 'older_version' };
    const own = (state: string, outcome: object) => ({ jobId: ID, state, documentId: `doc_${'0'.repeat(32)}`, version: 1, outcome, laterStages: [] as Stages }) as unknown as Job;
    for (const [what, job, status, said] of [
        ['whole, a record', written(ended(2), ended(3)), 0, ['gb: its one record is written: its last stage has ended']],
        ['whole, no record', written(ended(2, { written: 0 }), ended(3, { written: 0 })), 0, ['gb: it has no record: its last stage has ended']],
        ['its records failed', written(ended(2), ended(3, failed, 'failed')), 1,
            ['gb: its records ended failed (ModelCallMisconfigured invalid_api_key): no later stage follows', AGAIN]],
        ['its brief refused', written(ended(2, refused, 'refused')), 2, ['gb: its brief ended refused (masked_before_an_erasure): no later stage follows', AGAIN]],
        ['its brief abandoned', written(ended(2, { reason: 'project_replaced' }, 'abandoned')), 1, ['gb: its brief ended abandoned (project_replaced): no later stage follows', AGAIN]],
        ['a later release\'s end', written(ended(2, {}, 'postponed')), 1, ['gb: its brief ended postponed: no later stage follows', AGAIN]],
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

// @lesson -- red with a core that says nothing of the later stages waited on for ever, or taken for one whose version is whole; and with any
// refusal of a request taken for that core's (apps/cli/src/commands/jobs.ts, refusedItsFields): the wait would end 0 where the write failed.
test('@lesson before a core of 1.0.x, which refuses the list that names the later stages, --wait-all says that they are not told, and waits as --wait does, asking without them; any other refusal is the command\'s, after one read', async (t) => {
    const { laterStages: _, ...before } = written();
    for (const refused of [refusal(PAST), refusal(UNKNOWN), refusal(PAST, UNKNOWN)]) {
        const whole = await following(t, [refused, { jobId: ID, state: 'queued', documentId: before.documentId, version: 1 } as Job, before], all());
        assert.deepEqual([whole.status, whole.asked, whole.waits, whole.err], [0, [EVERY, undefined, undefined], [2], [OLDER]]);
    }
    const chosen = await following(t, [refusal(UNKNOWN), { jobId: ID, state: 'succeeded' }], all('state'));
    assert.deepEqual([chosen.status, chosen.asked, chosen.err], [0, ['state,outcome,laterStages', 'state,outcome'], [OLDER]]);
    // The controls: this release's core, the name taken; and a refusal of anything else, thrown as it came after one read.
    const now = await following(t, [{ jobId: ID, state: 'succeeded', laterStages: [ended(2), ended(3)] as unknown as Stages }], all('state'));
    assert.deepEqual([now.status, now.asked, now.err], [0, ['state,outcome,laterStages'], ['gb: its one record is written: its last stage has ended']]);
    const other = { in: 'path', name: 'jobId', code: 'malformed_parameter' };
    for (const [what, error] of [
        ['another parameter', refusal(other)], ['another of the query', refusal({ ...other, in: 'query', name: 'TEST' })], ['another beside the list', refusal(UNKNOWN, other)], ['a body\'s field of that name', refusal({ in: 'body', name: 'fields', code: 'unknown_field' })],
        ['no issue named', refusal()], ['the client\'s own', refusedHere('invalid_request', 'fix_request', 'TEST')], ['the wait\'s end', refusedHere('interrupted', 'none', 'TEST')],
    ] as const) {
        for (const fields of [undefined, 'state']) {
            const thrown = await following(t, [error, written(ended(2), ended(3))], all(fields));
            assert.deepEqual([thrown.status, thrown.asked.length], [error, 1], what);
        }
    }
});

// @lesson -- red with the outcome not asked beside the fields a line gives (apps/cli/src/commands/jobs.ts, readerOfAll): a write that changed
// nothing would be said taken in by a later version, and one that failed would be said with no reason. Red too with a name asked as often as
// the line gives it: the list goes past the core's bound, whose refusal reads as an older core's.
test('@lesson --wait-all with --fields asks for the outcome too, before a core of 1.0.x as before this one: what changed nothing is said so, with why, and what failed by its names; each name is asked once, however often the line gives it', async (t) => {
    const nothing = { jobId: ID, state: 'succeeded', outcome: { written: 0, unchanged: 'same_content' }, laterStages: [] as Stages } as unknown as Job;
    const said = 'gb: the write changed nothing (same_content): no later stage follows it';
    for (const [fields, asked] of [['state', 'state,outcome,laterStages'], ['state,outcome', 'state,outcome,laterStages'], ['laterStages', 'laterStages,outcome'], ['outcome,laterStages', 'outcome,laterStages'],
        ['state,version,state,version', 'state,version,outcome,laterStages'], [`${EVERY},version,laterStages`, EVERY]] as const) {
        const seen = await following(t, [nothing], all(fields));
        assert.deepEqual([seen.status, seen.asked, seen.err], [0, [asked], [said]], fields);
    }
    const unknown = refusal(UNKNOWN);
    const { laterStages: _, ...older } = nothing;
    const before = await following(t, [unknown, older as Job], all('state,state'));
    assert.deepEqual([before.status, before.asked, before.err], [0, ['state,outcome,laterStages', 'state,outcome'], [said]]);
    const failed = await following(t, [{ jobId: ID, state: 'failed', outcome: { failure: 'ModelCallMisconfigured', code: 'invalid_api_key' }, laterStages: [] as Stages } as unknown as Job], all('state'));
    assert.deepEqual([failed.status, failed.err], [1, [`gb: the write's job ${ID} ended failed (ModelCallMisconfigured invalid_api_key): nothing of it is written, and no later stage follows it`, AGAIN]]);
    // Both refused: the refusal of the fields given is the command's, the later stages asked for by name.
    const own = await following(t, [unknown], all('state,laterStages'));
    assert.deepEqual([own.status, own.asked], [unknown, ['state,laterStages,outcome']]);
});

// @lesson -- red with the later stages of a document followed by its last page alone (apps/cli/src/commands/jobs.ts, followPages): one refused
// has none, nor has one that changed nothing, and the wait ended with the brief and the records of the pages before it still to come. And red with
// whatever ends the wait told as a job not shown (notFollowed): the step of its own refusal is lost.
test('@lesson a document\'s pages are followed to the end of the last taken page\'s version, which holds those before it: each page\'s own end first, one that ended otherwise said, by its number, and told by the exit status where the last stage succeeded; --wait says as much, and ends 0', async (t) => {
    const sourceDoc = `pdf_${'0'.repeat(16)}`;
    const pages = [1, 2, 3].map((number) => ({ number, jobId: `job_TEST_${number}` }));
    const follow = (all: boolean, version: object | null = null): Follow => (ctx, client) => followPages(ctx, client, 'prj_TEST', { sourceDoc, version, pages }, all);
    const page = (number: number, job: Job) => ({ ...job, jobId: `job_TEST_${number}` }) as Job;
    const overtaken = written(ended(2, { written: 0, unchanged: 'older_version' }));
    const refused = { jobId: ID, state: 'refused', outcome: { reason: 'masked_before_a_veto' }, laterStages: [] as Stages } as unknown as Job;
    const [goOn, end] = ['gb: the write\'s job has succeeded, and its brief and its records go on', 'gb: its one record is written: its last stage has ended'];
    const again = `gb: next step: put right what its outcome names, then send the document again, with "sourceDoc": "${sourceDoc}" in its file, or its pages are a new document's.`;
    const otherwise = (number: number) => `gb: page ${number}'s job job_TEST_${number} ended refused (masked_before_a_veto): nothing of it is written, and no later stage follows it`;
    const reads = (...answers: ReadonlyArray<readonly [number, Job]>) => answers.map(([number, job]) => page(number, job));
    const whole = await following(t, reads([1, overtaken], [2, written()], [3, written(open(2))], [3, written(ended(2), ended(3))]), follow(true));
    assert.deepEqual([whole.status, whole.asked, whole.err], [0, Array(4).fill(EVERY), [goOn, end]]);
    const one = await following(t, reads([1, written()], [2, refused], [3, written(ended(2), ended(3))]), follow(true));
    assert.deepEqual([one.status, one.err], [2, [otherwise(2), again, end]]);
    // Sent whole, to a core of 1.0.x, which writes the pages that stand: to be sent whole again, for page by page those its file no longer has would stay.
    const version = { id: '0'.repeat(32), pages: '1-3' };
    const together = await following(t, reads([1, written()], [2, refused], [3, written(ended(2), ended(3))]), follow(true, version));
    const wholeAgain = `gb: next step: put right what its outcome names, then send the document again with --whole, and "sourceDoc": "${sourceDoc}" in its file, or its pages are a new document's.`;
    assert.deepEqual([together.status, together.err], [2, [otherwise(2), wholeAgain, end]]);
    const last = await following(t, reads([1, written()], [2, refused], [3, written(ended(2, { failure: 'TEST' }, 'failed'))]), follow(true));
    assert.deepEqual([last.status, last.err], [1, [otherwise(2), again, 'gb: its brief ended failed (TEST): no later stage follows', again]], 'the last stage\'s own end first');
    // The last page refused: the one before it was the last taken, and its version's stages are the document's.
    const [asked, before] = [[] as string[], reads([1, overtaken], [2, written(open(2))], [3, refused], [2, written(ended(2), open(3))], [2, written(ended(2), ended(3))])];
    const cut = await following(t, before, (ctx, client) => follow(true)(ctx, { getJob: (input: { jobId: string }, options: object) => { asked.push(input.jobId); return client.getJob(input as never, options); } } as unknown as GenesysBrain));
    assert.deepEqual([cut.status, asked, cut.err], [2, [1, 2, 3, 2, 2].map((number) => `job_TEST_${number}`), [otherwise(3), again, goOn, 'gb: its brief is written, and its records go on', end]]);
    // The last page's job succeeded, and changed nothing: another write of it, received after, took its place.
    const nothing = { jobId: ID, state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' }, laterStages: [] as Stages } as unknown as Job;
    const passed = await following(t, reads([1, overtaken], [2, written(open(2))], [3, nothing], [2, written(ended(2), ended(3))]), follow(true));
    assert.deepEqual([passed.status, passed.err], [0, [goOn, end]]);
    const none = await following(t, reads([1, nothing], [2, nothing], [3, nothing]), follow(true));
    assert.deepEqual([none.status, none.err], [0, ['gb: the write changed nothing (older_version): no later stage follows it']]);
    assert.deepEqual(await following(t, reads([1, refused], [2, refused], [3, refused]), follow(true)).then(({ status, asked: { length }, err }) => [status, length, err]), [2, 3, [otherwise(1), otherwise(2), otherwise(3), again]], 'none taken');
    // Before a core of 1.0.x the list is refused once, and no other page asks it.
    const older = await following(t, [refusal(PAST), ...reads([1, overtaken], [2, written()], [3, written()]).map(({ laterStages: _, ...job }) => job as Job)], follow(true));
    assert.deepEqual([older.status, older.asked, older.err], [0, [EVERY, undefined, undefined, undefined], [OLDER]]);
    // --wait: each page's own end, nothing asked of the later stages.
    const { laterStages: _, ...unasked } = written();
    const waited = await following(t, reads([1, unasked as Job], [2, unasked as Job], [3, refused]), follow(false));
    assert.deepEqual([waited.status, waited.asked, waited.err], [0, [undefined, undefined, undefined], [otherwise(3), again,
        'gb: the write\'s job has succeeded, and its brief and its records may go on: gb jobs get job_TEST_2 --wait-all follows them to their end']]);
    const { laterStages: __, ...changedNothing } = nothing;
    const still = await following(t, reads([1, changedNothing as Job], [2, changedNothing as Job], [3, changedNothing as Job]), follow(false));
    assert.deepEqual([still.status, still.err], [0, ['']], 'nothing is to come of a write that changed nothing');
    // A wait that ends otherwise than by a job not shown to it (documentKeys.test.ts) is refused as it was, with the step of its own refusal.
    const interrupted = refusedHere('interrupted', 'none', 'TEST');
    assert.equal((await following(t, [page(1, written()), interrupted], follow(true))).status, interrupted);
});

// @lesson -- red with a version refused whole said a page at a time, or told by --wait's exit status (apps/cli/src/commands/jobs.ts, followPages): forty pages are
// forty lines, and none says that the edition is refused; with its reasons said again and again, or the page at fault not said; with the line to run that
// sends another document (sayRefusedWhole, `sameLine`); and with a page that stands, or a version overtaken, said refused whole.
test('@lesson a document sent whole and refused whole is said once: why, that nothing of it is written, and the line to run again; --wait ends 0, and --wait-all as the core refused it', async (t) => {
    const sourceDoc = `pdf_${'0'.repeat(16)}`;
    const pages = [1, 2, 3].map((number) => ({ number, jobId: `job_TEST_${number}` }));
    const version = { id: '0'.repeat(32), pages: '1-3' };
    const ends = (...outcomes: readonly object[]) => outcomes.map((outcome, i) => ({ jobId: pages[i]!.jobId, state: 'refused', outcome, laterStages: [] as Stages }) as unknown as Job);
    const follow = (all: boolean, sameLine: () => boolean): Follow => (ctx, client) => followPages(ctx, client, 'prj_TEST', { sourceDoc, version, pages }, all, sameLine);
    const said = (why: string) => `gb: the document was refused whole (${why}): none of its 3 pages is written, and a reader has of it what was there before`;
    const sameAgain = 'run this line again: it sends the whole file as a newer version of the document.';
    const erased = ends(...Array(3).fill({ reason: 'masked_before_an_erasure' }));
    for (const all of [false, true]) {
        const once = await following(t, erased, follow(all, () => true));
        assert.deepEqual([once.status, once.err], [all ? 2 : 0, [said('masked_before_an_erasure'), `gb: next step: ${sameAgain}`]]);
    }
    const revoked = await following(t, ends({ reason: 'masked_before_a_veto' }, { reason: 'credential_revoked' }, { reason: 'masked_before_a_veto' }), follow(true, () => true));
    assert.deepEqual(revoked.err, [said('masked_before_a_veto, credential_revoked'), `gb: next step: put right what its outcome names, then ${sameAgain}`]);
    const inBody = await following(t, ends({ reason: 'invalid_request', paths: [] }, { reason: 'invalid_request', paths: ['/content'] }, { reason: 'invalid_request', paths: [] }), follow(true, () => true));
    assert.deepEqual(inBody.err, [said('invalid_request: page 2'), `gb: next step: put right what its outcome names, then ${sameAgain}`]);
    // Where this line would send another document, the file is to name this one.
    const another = await following(t, erased, follow(false, () => false));
    assert.deepEqual(another.err, [said('masked_before_an_erasure'), `gb: next step: send the document again with --whole, and "sourceDoc": "${sourceDoc}" in its file, or its pages are a new document's.`]);
    // A version that a newer one overtook: a page of it refused for its key, the others of no version; and one that failed, no page of it refused.
    const overtaken = { jobId: ID, state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' }, laterStages: [] as Stages } as unknown as Job;
    const asked: string[] = [];
    const passed = await following(t, [overtaken, ends({ reason: 'credential_revoked' })[0]!, overtaken], follow(false, () => { asked.push('the line'); return true; }));
    assert.match(passed.err[0]!, /^gb: page 2's job job_TEST_1 ended refused \(credential_revoked\)/u);
    const failed = await following(t, Array(3).fill({ jobId: ID, state: 'failed', outcome: { failure: 'TEST' }, laterStages: [] as Stages }) as Job[], follow(true, () => { asked.push('the line'); return true; }));
    assert.deepEqual([failed.status, failed.err.length, asked], [1, 4, []], 'each page\'s own end, and no plan made again');
});

// @lesson -- red with a read that fails told alone (apps/cli/src/commands/jobs.ts, sayKnown): a page of a document sent whole is read refused, and nobody is told, nor which
// pages are not read, nor the line that follows them. Red with a page sent alone said twice; with the version said refused whole, or its file to be sent again whatever became
// of the pages not read, which a core of 1.0.x may write and a newer edition overtake; with a page in a state this CLI does not know said not written; with the document not to
// be sent again where a page of it was refused (notFollowed); and with a line a page where hundreds are not known.
test('@lesson where the read of a page\'s job fails, whatever ends it, --wait and --wait-all say first what was read of the document, sent whole or page by page: each page not written, once, by its number; which pages are not known, and the line that follows the first; and, where one ended otherwise, what to do once they are; then the failure as it came', async (t) => {
    const sourceDoc = `pdf_${'0'.repeat(16)}`;
    const follow = (whole: boolean, all: boolean, many = 3): Follow => (ctx, client) => followPages(ctx, client, 'prj_TEST', {
        sourceDoc, version: whole ? { id: '0'.repeat(32), pages: `1-${many}` } : null, pages: Array.from({ length: many }, (_, i) => ({ number: i + 1, jobId: `job_TEST_${i + 1}` })),
    }, all);
    const job = (number: number, state: string, outcome?: object, ...laterStages: object[]): Job =>
        ({ jobId: `job_TEST_${number}`, state, ...(outcome === undefined ? {} : { outcome }), laterStages }) as unknown as Job;
    const stands = (number: number, ...laterStages: object[]) => job(number, 'succeeded', { written: 1 }, ...laterStages);
    const refused = (number: number) => job(number, 'refused', { reason: 'masked_before_an_erasure' });
    const overtaken = (number: number) => job(number, 'succeeded', { written: 0, unchanged: 'older_version' });
    const isRefused = (number: number) => `gb: page ${number}'s job job_TEST_${number} ended refused (masked_before_an_erasure): nothing of it is written, and no later stage follows it`;
    const isOvertaken = (number: number) => `gb: page ${number}'s job job_TEST_${number} changed nothing (older_version): no later stage follows it`;
    const unread = (what: 'was sent' | 'is not written as it was sent', from: number, which: string) => `gb: the document ${what}, and what became of its ${which} is not known: `
        + `gb jobs get job_TEST_${from} --wait follows page ${from}'s job, for whoever sent the page, until a day after its end, and the ingest's answer holds the jobId of each`;
    const again = (whole: boolean) => `send the document again${whole ? ' with --whole, and' : ', with'} "sourceDoc": "${sourceDoc}" in its file, or its pages are a new document's.`;
    const then = (whole: boolean) =>
        `gb: next step: see what became of every page; where this file is still the edition to be read, put right what its outcome names, then ${again(whole)}`;
    const failed = (code: string, action: 'retry' | 'reauthenticate' | 'none', status: number | null) =>
        new GenesysBrainError({ code, action, retryable: action === 'retry', title: 'TEST', status });
    const failures = [
        failed('transport_failed', 'retry', null), failed('unavailable', 'retry', 503), failed('unauthorized', 'reauthenticate', 401), refusedHere('interrupted', 'none', 'TEST'),
    ];
    const notShown = failed('job_not_found', 'none', 404);
    for (const whole of [true, false]) {
        for (const all of [false, true]) {
            for (const [read, said] of [
                [[], [unread('was sent', 1, 'pages 1-3')]],
                [[stands(1)], [unread('was sent', 2, 'pages 2-3')]],
                [[refused(1)], [isRefused(1), unread('is not written as it was sent', 2, 'pages 2-3'), then(whole)]],
                [[stands(1), refused(2)], [isRefused(2), unread('is not written as it was sent', 3, 'page 3'), then(whole)]],
                [[overtaken(1)], [isOvertaken(1), unread('was sent', 2, 'pages 2-3')]],
                // A newer edition came first: a page already refused keeps its reason. Of pages sent alone the refused one was said as it was read.
                [[overtaken(1), refused(2)], [
                    ...(whole ? [isOvertaken(1), isRefused(2)] : [isRefused(2), isOvertaken(1)]), unread('is not written as it was sent', 3, 'page 3'), then(whole),
                ]],
            ] as const) {
                const which = `${whole ? 'whole' : 'alone'}, ${all ? '--wait-all' : '--wait'}, read: ${read.map(({ state, outcome }) => `${state} ${JSON.stringify(outcome)}`).join()}`;
                for (const failure of failures) {
                    const ended = await following(t, [...read, failure], follow(whole, all));
                    assert.equal(ended.status, failure, which);
                    assert.deepEqual([ended.err, ended.out], [said, read], `${which}, ${failure.code}`);
                }
                const ended = await following(t, [...read, notShown], follow(whole, all), 'json');
                const { code, status, nextStep } = ended.status as GenesysBrainError;
                const at = read.length + 1;
                assert.deepEqual([code, status, ended.err, ended.out], ['job_not_found', 404, said, []], which);
                const sendIt = said.at(-1) === then(whole) ? 'see what became of every page before you send it again' : 'do not send it again';
                assert.equal(nextStep, `The document was sent, all 3 pages of it, as ${sourceDoc}: ${sendIt}. A page's job is shown to who sent the page, the same key, its heir or the `
                    + `same person, until a day after its end: with the key that sent page ${at}, gb jobs get job_TEST_${at} --wait follows it.`, which);
            }
            const unknown = await following(t, [job(1, 'reviewing'), notShown], follow(whole, all));
            assert.deepEqual([unknown.err.length, unknown.err.at(-1)], [3, unread('was sent', 2, 'pages 2-3')], 'the state said unknown, and nothing of the page');
            assert.match((unknown.status as GenesysBrainError).nextStep ?? '', /: do not send it again\./u);
            // Hundreds of pages are one line.
            const many = await following(t, [refused(1), failures[0]!], follow(whole, all, 300));
            assert.deepEqual(many.err, [isRefused(1), unread('is not written as it was sent', 2, 'pages 2-300'), then(whole)]);
        }
        // The list of fields refused, and the read without it failed.
        const fell = await following(t, [refusal(PAST), failures[0]!], follow(whole, true));
        assert.deepEqual([fell.status, fell.asked, fell.err], [failures[0], [EVERY, undefined], [unread('was sent', 1, 'pages 1-3')]]);
    }
    // Once every page is known there is nothing more to say of them: a page refused was said, and what to do.
    const later = await following(t, [stands(1), refused(2), stands(3, open(2)), failures[0]!], follow(false, true));
    assert.deepEqual([later.status, later.err], [failures[0], [
        isRefused(2), `gb: next step: put right what its outcome names, then ${again(false)}`, 'gb: the write\'s job has succeeded, and its brief and its records go on',
    ]]);
});

// @lesson -- red with a state this CLI does not know taken for an end otherwise than written (apps/cli/src/commands/jobs.ts, endedOtherwise): whoever waits is told to send
// again what may be written.
test('@lesson whoever waits on a write, or on a page of a document, whose job ends in a state this CLI does not know is not told to send it again: that state is said, and the release to bring the CLI to', async (t) => {
    const unknown = { jobId: ID, state: 'reviewing', laterStages: [] as Stages } as unknown as Job;
    const said = ['gb: the job is in a state this CLI does not know, and the core asks for no other read of it: it is taken for the job\'s end', `gb: next step: ${TO_ITS_RELEASE}.`];
    const write = await following(t, [unknown], all());
    assert.deepEqual([write.status, write.err], [1, said]);
    for (const version of [null, { id: '0'.repeat(32), pages: '1' }]) {
        for (const every of [false, true]) {
            const page = await following(t, [unknown], (ctx, client) => followPages(ctx, client, 'prj_TEST', { sourceDoc: 'pdf_TEST', version, pages: [{ number: 1, jobId: ID }] }, every));
            assert.deepEqual([page.status, page.err], [every ? 1 : 0, said]);
        }
    }
});

// @lesson -- red with the file of a version that a newer one overtook to be sent again as any other (apps/cli/src/commands/jobs.ts, sayKnown): a page of it refused before
// keeps its reason, and whoever sends the file again puts the older edition in the newer one's place.
test('@lesson a document sent whole that a newer edition overtook, a page of it refused: every page known, its file is to be sent again only where it is still the edition to be read', async (t) => {
    const sent = { sourceDoc: `pdf_${'0'.repeat(16)}`, version: { id: '0'.repeat(32), pages: '1-2' }, pages: [1, 2].map((number) => ({ number, jobId: `job_TEST_${number}` })) };
    const overtaken = { jobId: 'job_TEST_1', state: 'succeeded', outcome: { written: 0, unchanged: 'older_version' }, laterStages: [] as Stages } as unknown as Job;
    const refused = { jobId: 'job_TEST_2', state: 'refused', outcome: { reason: 'credential_revoked' }, laterStages: [] as Stages } as unknown as Job;
    for (const all of [false, true]) {
        const { status, err } = await following(t, [overtaken, refused], (ctx, client) => followPages(ctx, client, 'prj_TEST', sent, all));
        assert.deepEqual([status, err], [all ? 2 : 0, [
            'gb: page 2\'s job job_TEST_2 ended refused (credential_revoked): nothing of it is written, and no later stage follows it',
            'gb: next step: where this file is still the edition to be read (a page of it changed nothing: older_version), put right what its outcome names, '
                + `then send the document again with --whole, and "sourceDoc": "${sent.sourceDoc}" in its file, or its pages are a new document's.`,
            ...(all ? ['gb: the write changed nothing (older_version): no later stage follows it'] : []),
        ]]);
    }
});

// @lesson -- red with an abort left as the platform throws it (apps/cli/src/commands/jobs.ts, readJob): the command line says that it has itself failed, and to run the line
// again, which sends a second document.
test('@lesson a signal that comes while a job is read ends the wait as one that comes between two reads: interrupted, by the id of the job, at a page\'s first read and at its later stages\'', async (t) => {
    for (const at of [0, 1, 2]) {
        const stop = new AbortController();
        let reads = 0;
        const cut: Follow = (ctx, client) => followPages({ ...ctx, io: { ...ctx.io, signal: stop.signal } }, {
            getJob: async (input: object, options: object) => {
                reads += 1;
                if (reads <= at) return client.getJob(input as never, options);
                stop.abort();
                throw stop.signal.reason;
            },
        } as unknown as GenesysBrain, 'prj_TEST', { sourceDoc: 'pdf_TEST', version: null, pages: [{ number: 1, jobId: 'job_TEST_1' }, { number: 2, jobId: 'job_TEST_2' }] }, true);
        const { status } = await following(t, [written(), written(open(2))], cut);
        const { code, detail, nextStep } = status as GenesysBrainError;
        assert.deepEqual([code, detail, nextStep?.startsWith('Follow the job again')], ['interrupted', at === 0 ? 'job_TEST_1' : at === 1 ? 'job_TEST_2' : ID, true], `read ${at + 1}`);
    }
});

// ------------------------------------------------------------------------------------------------------------- through the core

const TEXT = 'Ostrava Freight moved its depot to Harbour Road.';

test('@lesson through the core and its worker, by a key of ingest alone: --wait-all ends with the version\'s third stage; --wait and a read give the job as a release before gave it, unless their line names the later stages; a document\'s pages to the last page\'s; and against a core of 1.0.x', async (t) => {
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
    // A read of it and --wait ask nothing of the later stages, and give the job without them: --wait says that they may go on, or, its line
    // naming them, nothing, since none is still to come.
    const { laterStages, ...plain } = job;
    const mayGoOn = `gb: the write's job has succeeded, and its brief and its records may go on: gb jobs get ${job.jobId} --wait-all follows them to their end\n`;
    for (const [flags, answered, said] of [[[], plain, ''], [['--wait'], plain, mayGoOn], [['--wait', '--fields', 'state'], { jobId: job.jobId, state: 'succeeded' }, mayGoOn],
        [['--wait', '--fields', 'laterStages'], { jobId: job.jobId, state: 'succeeded', laterStages }, '']] as const) {
        const read = await world.gb(['jobs', 'get', job.jobId, ...flags], agent);
        assert.deepEqual([read.status, JSON.parse(read.stdout), read.stderr], [0, answered, said], flags.join(' '));
    }

    // A document of two pages, each a version of its own: followed to the second's last stage.
    const file = join(world.workdir, 'depot.json');
    writeFileSync(file, JSON.stringify({ pages: ['The depot on Harbour Road opens at six.', 'Deliveries to the depot need a pass.'] }));
    const document = await world.gb(['memories', 'ingest', '--document', file, '--wait-all'], agent);
    const sent = ok<{ readonly pages: ReadonlyArray<{ readonly jobId: string }> }>(document, 'gb memories ingest --document --wait-all');
    const second = ok<Job>(await world.gb(['jobs', 'get', sent.pages[1]!.jobId, '--fields', 'version,laterStages'], agent), 'gb jobs get');
    assert.deepEqual([sent.pages.length, second.version, (second.laterStages ?? []).map(({ state }) => state)], [2, 2, ['succeeded', 'succeeded']]);
    assert.match(document.stderr, /its last stage has ended$/mu);

    // A core of 1.0.x, which holds no name of the later stages: a relay before this one that refuses a list that names them.
    const old = await relayOf(t, world.connect, (answer) => (/\/jobs\/job_[0-9a-f]{32}$/u.test(answer.path) && answer.query.includes('laterStages')
        ? { ...answer, status: 400, headers: { ...answer.headers, 'content-type': 'application/problem+json' }, body: JSON.stringify({ ...problemOf('invalid_request'), issues: [PAST] }) } : answer));
    ok(await world.gb([...world.profileArgs().map((arg) => (arg === world.connect ? old.url : arg)), '--force']), 'gb profile add, through the relay');
    const before = await world.gb(['jobs', 'get', job.jobId, '--wait-all'], agent);
    assert.deepEqual([before.status, JSON.parse(before.stdout), before.stderr], [0, plain, `${OLDER}\n`]);
    assert.equal((await world.gb(['jobs', 'get', job.jobId, '--wait'], agent)).stderr, mayGoOn);
    const named = await world.gb(['jobs', 'get', job.jobId, '--wait-all', '--fields', 'state,laterStages'], agent);
    assert.deepEqual([named.status, (JSON.parse(named.stdout) as { readonly code: string }).code], [2, 'invalid_request'], 'the line named what this core does not hold');
    await worker.close();
});

test('@lesson through the core and its worker: --wait ends with the first stage, exit 0, and says what may go on and what follows it; a third stage whose model refuses it is the exit status 1 of --wait-all, its line naming a field twice as well', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const models = (answer: Parameters<typeof providerDouble>[0]) => ({ models: { transport: providerDouble(answer), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    // A first stage that ends, and a brief whose model is past its rate for a minute: put back, still to come.
    const limited = await world.worker(t, models(() => ({ limited: 60_000 })));
    const waited = await world.gb(['memories', 'ingest', '--content', TEXT, '--publish', '--wait'], agent);
    const job = ok<Job>(waited, 'gb memories ingest --wait');
    assert.deepEqual([job.state, 'laterStages' in job], ['succeeded', false], waited.stdout);
    const [may, asked] = [waited.stderr, (await world.gb(['jobs', 'get', job.jobId, '--wait', '--fields', 'laterStages'], agent)).stderr];
    const follows = (how: string) => `gb: the write's job has succeeded, and its brief and its records ${how}: gb jobs get ${job.jobId} --wait-all follows them to their end\n`;
    assert.deepEqual([may, asked], [follows('may go on'), follows('go on')]);
    await limited.ended(2);
    await limited.close();
    world.h.clock.advance(120_000);
    const refusing = await world.worker(t, models((sent) => (sent.caller.startsWith(RECORDS_CALLER) ? { refuse: '400: the text refused' } : worldStageAnswer(sent))));
    for (const flags of [[], ['--fields', JOB_FIELDS.filter((name) => name !== 'laterStages').join(','), '--fields', 'version']]) {
        const run = await world.gb(['jobs', 'get', job.jobId, '--wait-all', ...flags], agent);
        assert.equal(run.status, 1, run.stdout + run.stderr);
        assert.deepEqual((JSON.parse(run.stdout) as Job).laterStages?.map(({ stage, state }) => [stage, state]), [[2, 'succeeded'], [3, 'failed']]);
        assert.deepEqual(run.stderr.trimEnd().split('\n').slice(-2), ['gb: its records ended failed (ModelCallRefused): no later stage follows', AGAIN]);
    }
    const found = ok<{ data: unknown[] }>(await world.gb(['search', '--file', '-'], { ...agent, stdin: 'Where is the depot?' }), 'gb search');
    assert.ok(found.data.length > 0, 'found by its passages');
    await refusing.close();
});

// What whoever wrote reads of a stage that its provider keeps waiting: the same where the provider is away as where its quota is spent, its job queued, with no end and nothing said to
// have failed; the worker's line says for what (services/core/src/worker/ingestWorker.test.ts).
// @lesson -- red with a later stage given up at its third try while its provider is away (services/core/src/worker/ingestWorker.ts, failed): --wait-all ended 1, and the write had neither
// brief nor records until it was sent again.
test('@lesson through the core and its worker: a later stage that waits for its provider, away or its quota spent, is said queued, and --wait-all follows it past the wait to the version\'s last stage', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    const meets = (outcome: Outcome) => world.worker(t, { models: { transport: providerDouble(() => outcome), lineup: TEST_LINEUP, requests: CACHE_ON_NO_FAST } });
    const written: string[] = [];
    for (const outcome of [{ defer: 30_000 }, { fail: 'TEST' }] as const) {
        const waits = await meets(outcome);
        written.push(ok<Job>(await world.gb(['memories', 'ingest', '--content', TEXT, '--wait'], agent), 'gb memories ingest --wait').jobId);
        await waits.ended(2);
        await waits.close();
    }
    // Each tried again, and refused, as often as a stage has attempts.
    for (const _ of ['its second try', 'its third']) {
        world.h.clock.advance(60_000);
        const again = await meets({ fail: 'TEST' });
        await again.ended(2);
        await again.close();
    }
    const said = await Promise.all(written.map(async (jobId) => JSON.parse((await world.gb(['jobs', 'get', jobId, '--fields', 'state,laterStages'], agent)).stdout) as Job));
    assert.deepEqual(said, written.map((jobId) => ({ jobId, state: 'succeeded', laterStages: [open(2)] })));
    const followed = world.start(['jobs', 'get', written[1]!, '--wait-all', '--format', 'ndjson'], agent);
    await followed.stderrMatching(/its brief and its records go on/u);
    world.h.clock.advance(60_000);
    const back = await world.worker(t);
    const run = await followed.done;
    const last = JSON.parse(run.stdout.trimEnd().split('\n').at(-1)!) as Job;
    assert.deepEqual([run.status, last.laterStages?.map(({ stage, state }) => [stage, state])], [0, [[2, 'succeeded'], [3, 'succeeded']]], run.stderr);
    await back.close();
});

// @lesson -- red with a memory's job named only where its wait ends well (apps/cli/src/commands/memories.ts): as JSON the write's own answer is not printed, and a wait that
// fails says that a write may have been made, to be sent again, and names no job to ask.
test('@lesson a memory whose job cannot be read: its wait says by which id the job goes on, and that line follows it; the stdout holds the failure alone', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    const front = await loopbackFront(t, world.connect);
    ok(await world.gb([...profileThrough(world, 'default', front.url), '--force']), 'gb profile add, through the front');
    await world.worker(t);
    for (const flag of ['--wait', '--wait-all']) {
        front.arm((method, path) => method === 'GET' && path.includes('/jobs/'), { drop: true });
        const cut = await world.gb(['--no-retry', 'memories', 'ingest', '--content', TEXT, flag], agent);
        assert.deepEqual([cut.status, (JSON.parse(cut.stdout) as { readonly code: string }).code], [7, 'transport_failed'], cut.stdout + cut.stderr);
        const jobId = new RegExp(`^gb: the write was taken: gb jobs get (job_[0-9a-f]{32}) ${flag} follows its job, until a day after its end$`, 'mu').exec(cut.stderr)?.[1];
        assert.ok(jobId !== undefined, cut.stderr);
        assert.equal(ok<Job>(await world.gb(['jobs', 'get', jobId, flag], agent), 'the line it says').state, 'succeeded');
    }
});
