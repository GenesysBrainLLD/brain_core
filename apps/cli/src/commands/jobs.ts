// A write followed to its end. `--wait` follows its job, whose end is its version's first stage: the write is found by its passages, each state
// read again as the core's Retry-After says. `--wait-all` goes on to the end of the version's last stage, off what the core says of them beside
// the job (getJob, laterStages): the brief, then the records, minutes of a model's work on a long document. The core asks for no read of a job
// that has ended, so the CLI reads at a pace of its own there, slower the longer nothing changes. Where the version has come is said on the
// stderr; the stdout holds the job, once in JSON, at each state it is seen in in NDJSON. How the last stage ended is the exit status of
// `--wait-all`; `--wait` exits 0 whatever the job's end, which the job says. A core of 1.0.x says nothing of the later stages: `--wait-all`
// says so, and waits as `--wait`.

import { GenesysBrainError, refusedHere, type GenesysBrain, type Job } from '../../../../packages/sdk/src/index.ts';
import type { Context } from '../context.ts';
import { EXIT, TO_ITS_RELEASE, jsonText, printDiagnostic, whole } from '../output.ts';

/** The states a job ends in, and those it is followed from, as this release knows them. */
const FINISHED = new Set(['succeeded', 'refused', 'failed', 'abandoned']);
const FOLLOWED = new Set(['queued', 'running']);

/** How long the wait between two reads of a job's state is when the core sends no Retry-After, in milliseconds. */
const DEFAULT_WAIT_MS = 2_000;
/** The longest wait between two reads of a version's later stages, in milliseconds: each read that finds them as they were waits half as long again. */
const LATER_WAIT_MOST_MS = 15_000;

type LaterStage = NonNullable<Job['laterStages']>[number];

/** The wait of `ms` before a job is read again, which the run's signal ends as an interruption. */
const paused = (ctx: Context, jobId: string, ms: number): Promise<void> => new Promise((resolve, reject) => {
    const { signal } = ctx.io;
    const stop = () => { clearTimeout(timer); reject(refusedHere('interrupted', 'none', 'The wait was interrupted', jobId)); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
});

/**
 * A job followed to its end: each state it is seen in, one a line in NDJSON; the job at its end. A state this release does not know, a later
 * one's, is waited on only while the core asks for another read, its Retry-After: without one it is the job's end, and said so.
 */
export async function followJob(ctx: Context, client: GenesysBrain, projectId: string, jobId: string, fields: string | undefined): Promise<Job> {
    let last: string | null = null;
    for (;;) {
        let wait = DEFAULT_WAIT_MS;
        let asked = false;
        const job = await client.getJob({ projectId, jobId, ...(fields === undefined ? {} : { fields }) }, {
            signal: ctx.io.signal,
            answered: (_status, headers) => {
                asked = headers.has('retry-after');
                const after = Number(headers.get('retry-after'));
                if (Number.isInteger(after) && after > 0) wait = after * 1000;
            },
        });
        if (ctx.format === 'ndjson' && job.state !== last) ctx.io.streams.out(`${jsonText(job)}\n`);
        last = job.state;
        if (FINISHED.has(job.state)) return job;
        if (!FOLLOWED.has(job.state) && !asked) {
            const say = printDiagnostic(ctx.io.streams);
            say`gb: the job is in a state this CLI does not know, and the core asks for no other read of it: it is taken for the job's end`;
            say`gb: next step: ${whole(TO_ITS_RELEASE)}.`;
            return job;
        }
        await paused(ctx, jobId, wait);
    }
}

/** Whether a write's job ended with nothing written, and why: no stage of a version is this write's then. */
const unchangedBy = (outcome: Job['outcome']): string | null => (outcome !== undefined && 'unchanged' in outcome && outcome.unchanged !== undefined ? outcome.unchanged : null);

/** Why a job or a stage ended as it did, by the names its outcome holds: nothing where it was not asked. */
function reasonOf(outcome: Job['outcome']): string {
    if (outcome === undefined) return '';
    const { failure, code, reason } = outcome as { readonly failure?: unknown; readonly code?: unknown; readonly reason?: unknown };
    const names = [failure, code, reason].filter((name) => typeof name === 'string');
    return names.length === 0 ? '' : ` (${names.join(' ')})`;
}

/** What the stages still to come write, the first of them `stage`. */
const toCome = (stage: number): string => (stage === 2 ? 'its brief and its records' : stage === 3 ? 'its records' : `its stage ${stage}`);

/** Where a write is once its job has succeeded, its version's first stage committed. */
const FOUND = 'the write is found by its passages';

/** What a later stage that succeeded wrote, by its count: a memory said and a typed write have no brief, and a document may give no record. */
function wroteOf({ stage, outcome }: LaterStage): string {
    const written = (outcome as { readonly written?: unknown } | undefined)?.written;
    if (stage === 2) return written === 0 ? 'it has no brief' : 'its brief is written';
    if (stage === 3) return written === 0 ? 'it has no record' : written === 1 ? 'its one record is written' : `its ${String(written)} records are written`;
    return `its stage ${stage} has ended`;
}

/**
 * What `--wait` says once the job it followed has succeeded: that its version's later stages go on, and what follows them. Where the job does
 * not say how far they are -- a core of 1.0.x, or fields asked without them -- that they may; nothing for a write that has none to come.
 */
export function sayLaterStagesGoOn(ctx: Context, job: Job, fields: string | undefined): void {
    if (job.state !== 'succeeded' || unchangedBy(job.outcome) !== null) return;
    const say = printDiagnostic(ctx.io.streams);
    const next = job.laterStages?.find((one) => one.finishedAt === undefined);
    if (job.laterStages !== undefined) {
        if (next !== undefined) say`gb: ${FOUND}, and ${toCome(next.stage)} go on: gb jobs get ${job.jobId} --wait-all follows them to their end`;
    } else if (fields !== undefined) {
        say`gb: ${FOUND}, and ${toCome(2)} may go on: gb jobs get ${job.jobId} --wait-all follows them to their end`;
    } else if (job.documentId !== undefined) {
        say`gb: ${FOUND}, and ${toCome(2)} may go on: this core does not say how far they are`;
    }
}

/** The exit status an end is told by: 0 for a success, what the core refused of a request its own, and 1 for any other. */
const statusOf = (state: string): number => (state === 'succeeded' ? EXIT.ok : state === 'refused' ? EXIT.usage : EXIT.other);

/** What whoever wrote does where a stage ended otherwise than written: its key names the job that ended for a day. */
function sayEndedOtherwise(ctx: Context): void {
    printDiagnostic(ctx.io.streams)`gb: next step: put right what its outcome names, then send the write again, under a new --idempotency-key where you give one: the same key gives this job back.`;
}

/** What `--wait-all` ends with: the job as it was last read, and the exit status its version's last stage gives. */
export type Followed = { readonly job: Job; readonly status: number };

/**
 * A write that has ended its job followed on, to the end of its version's last stage: a line of the stderr at each stage's end, in NDJSON the
 * job again at each state a stage is seen in. A write that has no later stage -- one refused, one that changed nothing, one a later version of
 * its document took in -- ends here. `older` where the core refused the name of the later stages among the fields.
 */
export async function followLaterStages(ctx: Context, client: GenesysBrain, projectId: string, ended: Job, fields: string | undefined, older = false): Promise<Followed> {
    const say = printDiagnostic(ctx.io.streams);
    const { jobId } = ended;
    const status = statusOf(ended.state);
    if (ended.state !== 'succeeded') {
        // A state this release does not know is said by whoever followed the job.
        if (FINISHED.has(ended.state)) {
            say`gb: the write's job ${jobId} ended ${ended.state}${reasonOf(ended.outcome)}: nothing of it is written, and no later stage follows it`;
            sayEndedOtherwise(ctx);
        }
        return { job: ended, status };
    }
    const unchanged = unchangedBy(ended.outcome);
    if (unchanged !== null) {
        say`gb: the write changed nothing (${unchanged}): no later stage follows it`;
        return { job: ended, status };
    }
    if (ended.laterStages === undefined) {
        if (older || ended.documentId !== undefined) say`gb: ${FOUND}, and this core does not say how far ${toCome(2)} are: --wait-all has waited as --wait does`;
        return { job: ended, status };
    }
    let job = ended;
    let seen: string | null = null;
    let come = -1;
    let wait = DEFAULT_WAIT_MS;
    for (;;) {
        const stages = job.laterStages ?? [];
        const now = stages.map(({ stage, state }) => `${stage} ${state}`).join();
        if (seen !== null && now !== seen && ctx.format === 'ndjson') ctx.io.streams.out(`${jsonText(job)}\n`);
        wait = now === seen ? Math.min(wait * 1.5, LATER_WAIT_MOST_MS) : DEFAULT_WAIT_MS;
        seen = now;
        const open = stages.findIndex((one) => one.finishedAt === undefined);
        if (open === -1) return { job, status: sayLastStage(ctx, stages.at(-1)) };
        if (open !== come) {
            come = open;
            say`gb: ${open === 0 ? FOUND : wroteOf(stages[open - 1]!)}, and ${toCome(stages[open]!.stage)} go on`;
        }
        await paused(ctx, jobId, wait);
        job = await client.getJob({ projectId, jobId, ...(fields === undefined ? {} : { fields }) }, { signal: ctx.io.signal });
    }
}

/** How a version's last stage ended, on the stderr, and the exit status it gives; none where a later version took the write in before its brief. */
function sayLastStage(ctx: Context, last: LaterStage | undefined): number {
    const say = printDiagnostic(ctx.io.streams);
    if (last === undefined) {
        say`gb: no later stage is this write's own: a later version of its document took it in`;
        return EXIT.ok;
    }
    const what = last.stage === 2 ? 'its brief' : last.stage === 3 ? 'its records' : `its stage ${last.stage}`;
    if (last.state !== 'succeeded') {
        say`gb: ${what} ended ${last.state}${reasonOf(last.outcome)}: no later stage follows, and the write stays found by its passages`;
        sayEndedOtherwise(ctx);
    } else if (unchangedBy(last.outcome) !== null) {
        say`gb: ${what} ended with nothing written (${unchangedBy(last.outcome)}): a later version of its document, a deletion or an erasure came first`;
    } else {
        say`gb: ${wroteOf(last)}: its last stage has ended`;
    }
    return statusOf(last.state);
}

/**
 * A job followed to the end of its version's last stage: by `fields` with the outcome beside them, which tells a write that changed nothing
 * from one a later version took in, and the later stages; or, on a core of 1.0.x, which refuses their name at the first read, without them.
 */
export async function followVersion(ctx: Context, client: GenesysBrain, projectId: string, jobId: string, fields: string | undefined): Promise<Followed> {
    const beside = (names: string | undefined, name: string) => (names === undefined || names.split(',').includes(name) ? names : `${names},${name}`);
    const known = beside(fields, 'outcome');
    const asked = beside(known, 'laterStages');
    let older = false;
    const ended = await followJob(ctx, client, projectId, jobId, asked).catch((error: unknown) => {
        if (asked === known || !(error instanceof GenesysBrainError) || error.code !== 'invalid_request') throw error;
        older = true;
        return followJob(ctx, client, projectId, jobId, known);
    });
    return followLaterStages(ctx, client, projectId, ended, older ? known : asked, older);
}

/**
 * A document's pages, each a write of its own, followed to the end of the document's last stage: each page's job to its end, then the later
 * stages of the last page's version, which holds every page before it; those of a version before it end as the next one takes its place. The
 * exit status is the last stage's; where that is 0, a page's that ended otherwise.
 */
export async function followPages(ctx: Context, client: GenesysBrain, projectId: string, pages: ReadonlyArray<{ readonly number: number; readonly jobId: string }>): Promise<number> {
    let status: number = EXIT.ok;
    for (const [i, { number, jobId }] of pages.entries()) {
        const job = await followJob(ctx, client, projectId, jobId, undefined);
        if (i === pages.length - 1) {
            const last = await followLaterStages(ctx, client, projectId, job, undefined);
            return last.status === EXIT.ok ? status : last.status;
        }
        if (job.state !== 'succeeded') {
            printDiagnostic(ctx.io.streams)`gb: page ${number}'s job ${jobId} ended ${job.state}${reasonOf(job.outcome)}: nothing of the page is written`;
            if (status === EXIT.ok) status = statusOf(job.state);
        }
    }
    return status;
}
