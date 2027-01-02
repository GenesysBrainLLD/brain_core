// A write followed to its end. `--wait` follows its job, whose end is its version's first stage, each state read again as the core's Retry-After
// says. `--wait-all` goes on to the end of the version's last stage, off what the core says of them beside the job where they are asked for by
// name (getJob, laterStages): the brief, then the records, minutes of a model's work on a long document. The core asks for no read of a job
// that has ended, so the CLI reads at a pace of its own there, slower the longer nothing changes. Where the version has come is said on the
// stderr BY WHAT THE JOB SAYS AND NO MORE: a write whose job has succeeded may have been deleted, withheld or overtaken since, and whether it is
// found nobody asked. The stdout holds the job, once in JSON, at each state it is seen in in NDJSON. How the last stage ended is the exit status
// of `--wait-all`; `--wait` exits 0 whatever the job's end, which the job says. A core of 1.0.x refuses the list that names the later stages:
// `--wait-all` says so, and waits as `--wait`. A document sent whole whose every page ended otherwise than written, one of them refused, was
// REFUSED WHOLE: said once, with its reasons and the line that sends the file again, not once a page; a core of 1.0.x writes the others.
// WHATEVER ENDS THE READING OF A DOCUMENT'S PAGES BEFORE ITS LAST, what was read of them is said before it, in one place (sayKnown).

import { JOB_FIELDS } from '../../../../packages/masker-wire/src/index.ts';
import { GenesysBrainError, refusedHere, type CallOptions, type GenesysBrain, type Job } from '../../../../packages/sdk/src/index.ts';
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

/** What ends the wait on a job that the run's signal stops, while the job is read or between two reads: the job runs on, and its id follows it again. */
const interrupted = (jobId: string): GenesysBrainError => refusedHere('interrupted', 'none', 'The wait was interrupted', jobId);

/** The wait of `ms` before a job is read again, which the run's signal ends as an interruption. */
const paused = (ctx: Context, jobId: string, ms: number): Promise<void> => new Promise((resolve, reject) => {
    const { signal } = ctx.io;
    const stop = () => { clearTimeout(timer); reject(interrupted(jobId)); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
    if (signal.aborted) stop();
    else signal.addEventListener('abort', stop, { once: true });
});

/** A job read once, by `fields` where its line or `--wait-all` names them; a read that the run's signal cuts short is the wait's interruption, and no failure of the CLI's. */
const readJob = (ctx: Context, client: GenesysBrain, projectId: string, jobId: string, fields: string | undefined, options: Pick<CallOptions, 'answered'> = {}): Promise<Job> =>
    client.getJob({ projectId, jobId, ...(fields === undefined ? {} : { fields }) }, { ...options, signal: ctx.io.signal })
        .catch((error: unknown) => { throw ctx.io.signal.aborted ? interrupted(jobId) : error; });

/**
 * A job followed to its end: each state it is seen in, one a line in NDJSON; the job at its end. A state this release does not know, a later
 * one's, is waited on only while the core asks for another read, its Retry-After: without one it is the job's end, and said so.
 */
export async function followJob(ctx: Context, client: GenesysBrain, projectId: string, jobId: string, fields: string | undefined): Promise<Job> {
    let last: string | null = null;
    for (;;) {
        let wait = DEFAULT_WAIT_MS;
        let asked = false;
        const job = await readJob(ctx, client, projectId, jobId, fields, {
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

/** How `--wait-all` reads the jobs it follows: `follow`, a job to its end, and `read`, once more, by the fields it was last followed by. */
type Reader = { readonly follow: (jobId: string) => Promise<Job>; readonly read: (jobId: string) => Promise<Job> };

/** Whether the core refused a read for its list of fields and for nothing else: one of an earlier release, which holds no such name, or whose bound the list is past. */
function refusedItsFields(error: unknown): boolean {
    if (!(error instanceof GenesysBrainError) || error.status !== 400 || error.code !== 'invalid_request') return false;
    const issues = error.problem?.issues;
    return Array.isArray(issues) && issues.length > 0 && issues.every((issue: { readonly in?: unknown; readonly name?: unknown } | null) => issue?.in === 'query' && issue.name === 'fields');
}

/**
 * The reader of `--wait-all`: every field of a job, or those its line names, each once, with the outcome beside them, which tells a write that
 * changed nothing from one a later version took in, and the later stages. A core of 1.0.x refuses that list, and is asked without them from
 * then on; where the line names them itself the refusal is the command's own, as any other is.
 */
function readerOfAll(ctx: Context, client: GenesysBrain, projectId: string, fields: string | undefined): Reader {
    const named = fields?.split(',');
    const once = (names: readonly string[]): string => [...new Set(names)].join(',');
    let asked: string | undefined = once([...(named ?? JOB_FIELDS), 'outcome', 'laterStages']);
    let falls = named?.includes('laterStages') !== true;
    const follow = (jobId: string) => followJob(ctx, client, projectId, jobId, asked);
    return {
        follow: (jobId) => follow(jobId).catch((error: unknown) => {
            if (!falls || !refusedItsFields(error)) throw error;
            falls = false;
            asked = named === undefined ? undefined : once([...named, 'outcome']);
            return follow(jobId);
        }),
        read: (jobId) => readJob(ctx, client, projectId, jobId, asked),
    };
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

/** What a job says of its write once its version's first stage has committed. */
const SUCCEEDED = 'the write\'s job has succeeded';

/** What a later stage that succeeded wrote, by its count: a memory said and a typed write have no brief, and a document may give no record. */
function wroteOf({ stage, outcome }: LaterStage): string {
    const written = (outcome as { readonly written?: unknown } | undefined)?.written;
    if (stage === 2) return written === 0 ? 'it has no brief' : 'its brief is written';
    if (stage === 3) return written === 0 ? 'it has no record' : written === 1 ? 'its one record is written' : `its ${String(written)} records are written`;
    return `its stage ${stage} has ended`;
}

/**
 * What `--wait` says once the job it followed has succeeded: that its version's later stages may go on, which it asks nothing of, or, where its
 * line names them among the fields, that they do; and what follows them. Nothing for a write that has none to come.
 */
export function sayLaterStagesGoOn(ctx: Context, job: Job): void {
    if (job.state !== 'succeeded' || unchangedBy(job.outcome) !== null) return;
    const next = job.laterStages?.find((one) => one.finishedAt === undefined);
    if (job.laterStages !== undefined && next === undefined) return;
    printDiagnostic(ctx.io.streams)`gb: ${SUCCEEDED}, and ${toCome(next?.stage ?? 2)} ${next === undefined ? 'may go on' : 'go on'}: gb jobs get ${job.jobId} --wait-all follows them to their end`;
}

/** The exit status an end is told by: 0 for a success, what the core refused of a request its own, and 1 for any other. */
const statusOf = (state: string): number => (state === 'succeeded' ? EXIT.ok : state === 'refused' ? EXIT.usage : EXIT.other);

/** How a write is sent again once what stopped it is put right: its key names the job that ended for a day. */
const WRITE_AGAIN = 'send the write again, under a new --idempotency-key where you give one: the same key gives this job back';
/** The same of a document, whose next run is another document unless its file names the one it was: whole, where it was sent so. */
const documentAgain = ({ sourceDoc, version }: Sent): string => `send the document again${version === null ? ', with' : ' with --whole, and'} "sourceDoc": "${sourceDoc}" in its file, or its pages are a new document's`;

/** What whoever wrote does where a write, or a stage of its version, ended otherwise than written; `first`, what is to be seen before. */
const sayAgain = (ctx: Context, again: string, first = ''): void => printDiagnostic(ctx.io.streams)`gb: next step: ${first}put right what its outcome names, then ${whole(again)}.`;

/** The refusals that a page sent again is past by itself: the masking it then goes through is after the erasure, the veto or the profile that refused it. */
const PAST_BY_SENDING = new Set(['masked_before_an_erasure', 'masked_before_a_veto', 'masked_under_a_weaker_profile']);

/**
 * That a document sent whole was refused whole, by the jobs of its pages, `ends`: the reasons, each once, in the pages' order; that what a reader has of
 * it is as it was; and the line that sends the file again, this one where `sameLine`, which makes it send the same document, could.
 */
function sayRefusedWhole(ctx: Context, sent: Sent, ends: readonly Job[], sameLine: () => boolean): void {
    const say = printDiagnostic(ctx.io.streams);
    const refusals = ends.filter((job) => job.state === 'refused');
    const reasons = [...new Set(refusals.map((job) => String((job.outcome as { readonly reason?: unknown } | undefined)?.reason ?? 'refused')))];
    const inBody = sent.pages.filter((_, i) => ((ends[i]!.outcome as { readonly paths?: readonly unknown[] } | undefined)?.paths?.length ?? 0) > 0).map(({ number }) => number);
    say`gb: the document was refused whole (${reasons.join(', ')}${inBody.length === 0 ? '' : `: page ${inBody.join(', ')}`}): none of its ${sent.pages.length} pages is written, and a reader has of it what was there before`;
    const first = reasons.every((reason) => PAST_BY_SENDING.has(reason)) ? '' : 'put right what its outcome names, then ';
    say`gb: next step: ${whole(`${first}${sameLine() ? 'run this line again: it sends the whole file as a newer version of the document' : documentAgain(sent)}`)}.`;
}

/** Whether a job ended otherwise than written: never one in a state this release does not know, which whoever followed the job said. */
const endedOtherwise = ({ state }: Job): boolean => FINISHED.has(state) && state !== 'succeeded';

/** That the job of `whose` write ended with nothing of it written, and why: otherwise than written, or with nothing changed. */
function sayEnded(ctx: Context, job: Job, whose: string): void {
    const say = printDiagnostic(ctx.io.streams);
    const unchanged = unchangedBy(job.outcome);
    if (endedOtherwise(job)) say`gb: ${whose}'s job ${job.jobId} ended ${job.state}${reasonOf(job.outcome)}: nothing of it is written, and no later stage follows it`;
    else if (unchanged !== null) say`gb: ${whose}'s job ${job.jobId} changed nothing (${unchanged}): no later stage follows it`;
}

/** What `--wait-all` ends with: the job as it was last read, and the exit status its version's last stage gives. */
export type Followed = { readonly job: Job; readonly status: number };

/**
 * A write whose job has succeeded followed on, to the end of its version's last stage: a line of the stderr at each stage's end, in NDJSON the
 * job again at each state a stage is seen in. A write that has no later stage -- one that changed nothing, one a later version of its document
 * took in -- ends here, and so does one of a core that does not say them.
 */
async function followLaterStages(ctx: Context, reader: Reader, ended: Job, again: string): Promise<Followed> {
    const say = printDiagnostic(ctx.io.streams);
    const unchanged = unchangedBy(ended.outcome);
    if (unchanged !== null) {
        say`gb: the write changed nothing (${unchanged}): no later stage follows it`;
        return { job: ended, status: EXIT.ok };
    }
    if (ended.laterStages === undefined) {
        say`gb: ${SUCCEEDED}, and this core does not say how far ${toCome(2)} are: --wait-all has waited as --wait does`;
        return { job: ended, status: EXIT.ok };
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
        if (open === -1) return { job, status: sayLastStage(ctx, stages.at(-1), again) };
        if (open !== come) {
            come = open;
            say`gb: ${open === 0 ? SUCCEEDED : wroteOf(stages[open - 1]!)}, and ${toCome(stages[open]!.stage)} go on`;
        }
        await paused(ctx, job.jobId, wait);
        job = await reader.read(job.jobId);
    }
}

/** How a version's last stage ended, on the stderr, and the exit status it gives; none where a later version took the write in before its brief. */
function sayLastStage(ctx: Context, last: LaterStage | undefined, again: string): number {
    const say = printDiagnostic(ctx.io.streams);
    if (last === undefined) {
        say`gb: no later stage is this write's own: a later version of its document took it in`;
        return EXIT.ok;
    }
    const what = last.stage === 2 ? 'its brief' : last.stage === 3 ? 'its records' : `its stage ${last.stage}`;
    if (last.state !== 'succeeded') {
        say`gb: ${what} ended ${last.state}${reasonOf(last.outcome)}: no later stage follows`;
        sayAgain(ctx, again);
    } else if (unchangedBy(last.outcome) !== null) {
        say`gb: ${what} ended with nothing written (${unchangedBy(last.outcome)}): a later version of its document, a deletion or an erasure came first`;
    } else {
        say`gb: ${wroteOf(last)}: its last stage has ended`;
    }
    return statusOf(last.state);
}

/** A write's job followed to the end of its version's last stage, by `fields` with what tells how it ended (readerOfAll). */
export async function followVersion(ctx: Context, client: GenesysBrain, projectId: string, jobId: string, fields: string | undefined): Promise<Followed> {
    const reader = readerOfAll(ctx, client, projectId, fields);
    const ended = await reader.follow(jobId);
    if (ended.state === 'succeeded') return followLaterStages(ctx, reader, ended, WRITE_AGAIN);
    sayEnded(ctx, ended, 'the write');
    if (endedOtherwise(ended)) sayAgain(ctx, WRITE_AGAIN);
    return { job: ended, status: statusOf(ended.state) };
}

/** A document that was sent: its id, the version its pages are together, null where each was sent alone, and its pages, each a write of its own. */
type Sent = { readonly sourceDoc: string; readonly version: unknown; readonly pages: ReadonlyArray<{ readonly number: number; readonly jobId: string }> };

/**
 * What the jobs of a document's pages say of it, read as far as `ends`: to the last page, or, where a read failed, whatever ended it, to the page
 * before. Each page that is not written is said by its number, unless it was said as it was read, one that changed nothing only where others are
 * not known; then which are not, with the line that follows the first; and what to do where one ended otherwise than written. Where some are not
 * known, nothing says that the version was refused whole: a core of 1.0.x writes the pages that stand, and one of 1.1 ends them with nothing
 * changed (`older_version`) where a newer edition came first. This file, sent again, would take that edition's place: so, where one may have
 * come, the file is to be sent again only if it is still the one to be read.
 */
function sayKnown(ctx: Context, sent: Sent, ends: readonly Job[]): void {
    const left = sent.pages.slice(ends.length);
    for (const [at, job] of ends.entries()) {
        if (job.state === 'succeeded' ? left.length > 0 : sent.version !== null) sayEnded(ctx, job, `page ${sent.pages[at]!.number}`);
    }
    const wrong = ends.some(endedOtherwise);
    if (left.length > 0) {
        const { number, jobId } = left[0]!;
        const what = wrong ? 'is not written as it was sent' : 'was sent';
        const which = left.length === 1 ? `page ${number}` : `pages ${number}-${left.at(-1)!.number}`;
        const follow = `gb jobs get ${jobId} --wait follows page ${number}'s job, for whoever sent the page, until a day after its end`;
        printDiagnostic(ctx.io.streams)`gb: the document ${what}, and what became of its ${which} is not known: ${follow}, and the ingest's answer holds the jobId of each`;
    }
    if (!wrong) return;
    const unchanged = ends.map(({ outcome }) => unchangedBy(outcome)).find((why) => why !== null);
    const still = 'where this file is still the edition to be read';
    const first = left.length > 0 ? `see what became of every page; ${still}, ` : unchanged === undefined ? '' : `${still} (a page of it changed nothing: ${unchanged}), `;
    sayAgain(ctx, documentAgain(sent), first);
}

/**
 * What ends the wait on the job of the page after `ends`: where the core does not show that job, what was sent is said with it. A job is shown to
 * who made it -- a key or its heir, or a person --, and for a day after its end: a run that sent the pages left after a stop, under another key of
 * their app or days later, has sent the whole document, and whoever sent it again would make a second one. Where a page of it ended otherwise than
 * written it may be to send again, and what became of the others says whether.
 */
function notFollowed(error: unknown, { sourceDoc, pages }: Sent, ends: readonly Job[]): unknown {
    if (!(error instanceof GenesysBrainError) || error.code !== 'job_not_found') return error;
    const { number, jobId } = pages[ends.length]!;
    const again = ends.some(endedOtherwise) ? 'see what became of every page before you send it again' : 'do not send it again';
    return new GenesysBrainError({ ...error, nextStep: `The document was sent, all ${pages.length} pages of it, as ${sourceDoc}: ${again}. A page's job is shown to who sent the page, `
        + `the same key, its heir or the same person, until a day after its end: with the key that sent page ${number}, gb jobs get ${jobId} --wait follows it.` });
}

/**
 * A document's pages followed: each page's job to its end, one that ended otherwise said by its number; then, by the last page that was taken,
 * whose version holds every page taken before it, that the document's later stages may go on, or, where `all`, those stages to their end. A
 * version before it ends as the next one takes its place, and a page that changed nothing is in none; of pages sent whole any one is of the
 * version of them all, and a version refused whole is said once (sayRefusedWhole), `sameLine` asked then alone. A page that is not followed ends
 * the wait, after what the pages before it say (sayKnown). The exit status is 0, or, where `all`, the last stage's, and where that is 0 the first
 * page's that ended otherwise.
 */
export async function followPages(ctx: Context, client: GenesysBrain, projectId: string, sent: Sent, all: boolean, sameLine: () => boolean = () => false): Promise<number> {
    const reader = readerOfAll(ctx, client, projectId, undefined);
    let taken: Job | null = null;
    let status: number = EXIT.ok;
    const ends: Job[] = [];
    for (const { number, jobId } of sent.pages) {
        const job = await (all ? reader.follow(jobId) : followJob(ctx, client, projectId, jobId, undefined)).catch((error: unknown) => {
            sayKnown(ctx, sent, ends);
            throw notFollowed(error, sent, ends);
        });
        ends.push(job);
        // A page of a document sent whole says nothing by itself while the others are not known.
        if (sent.version === null && job.state !== 'succeeded') sayEnded(ctx, job, `page ${number}`);
        if (job.state === 'succeeded') {
            if (taken === null || unchangedBy(job.outcome) === null) taken = job;
        } else if (status === EXIT.ok) {
            status = statusOf(job.state);
        }
    }
    if (sent.version !== null && taken === null && ends.some((job) => job.state === 'refused')) {
        sayRefusedWhole(ctx, sent, ends, sameLine);
        return all ? status : EXIT.ok;
    }
    sayKnown(ctx, sent, ends);
    if (!all) {
        if (taken !== null) sayLaterStagesGoOn(ctx, taken);
        return EXIT.ok;
    }
    const last = taken === null ? EXIT.ok : (await followLaterStages(ctx, reader, taken, documentAgain(sent))).status;
    return last === EXIT.ok ? status : last;
}
