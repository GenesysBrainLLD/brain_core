// The runner of the projects' identity steps, in the worker's process beside the ingest's worker and the erasure's runner: never on a
// request's path. One slice at a time, the step asked longest ago first, each slice put back behind the
// others once it ends, so that the steps of many projects take turns and none starves another (identitySteps.ts): its lease registered at
// the masker, then its inputs read in one snapshot with the erasure mark and handed over in parts the masker holds for that lease alone
// until the slice's call, which judges within its budget of the model's time, its rows written under the mark it read, and its generation
// published once the closure names nothing left to judge. A slice that fails is taken again after its pause, nothing lost: the judgments it
// kept are in the cache. It reads the judge's runtime at its start, and again once a lease's time has passed, asking a step of each project
// that runtime did not compute whenever it is another than the one it held. After each slice, and once no step is due, it deletes the
// generations from before a deletion's publication, once no answer reads them (identityGenerations.ts). Woken by its channel, its one timer
// armed for the next instant any of these is due.

import type { DatabaseHandle, Listening } from '../../../../packages/db/src/index.ts';
import {
    MASKER_CALL_MAX_BYTES, NO_ITEMS, STEP_INPUTS_MOST_BYTES, STEP_LISTS, STEP_NAMES_MOST, STEP_PART_BYTES, type IdentityStageRequest, type IdentityStepRequest,
} from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { partsOf } from '../masker/parts.ts';
import {
    StepTooLarge, askStepsOfOtherRuntimes, claimIdentityStep, leaseAgain, markMovedSince, nextStepDue, putBackOvertaken, readStepInputs, releaseStep, writeSlice,
    type SliceWritten, type StepClaim,
} from '../repositories/identitySteps.ts';
import { retireGenerations } from '../repositories/identityGenerations.ts';
import { IDENTITY_STEPS_CHANNEL } from '../repositories/stepAsks.ts';
import type { IDENTITY_STEP_FAILURES } from '../schema/identity-steps.ts';
import { WORKER_SYSTEM_TIMER, type WorkerTimer } from './ingestWorker.ts';

/** The model's milliseconds a slice may spend, within the masker's deadline for a call with the slice's own reading and sealing. Provisional. */
export const IDENTITY_SLICE_MS = 8_000;

/** How long a slice's call lasts at the most, and its budget at the masker, its deadline: past the slice's model time and below the masker's own. */
export const IDENTITY_CALL_MS = 19_000;

/**
 * How long a runner holds a step's slice before another may take it, from its claim and from each renewal before a part it sends or its call,
 * a renewal's past it by what it covers after its reply -- a part's bound, or a call's and its two transactions' (IDENTITY_CLOSE_MS) --; and
 * how long that reply is waited for, the slice ended past it. Provisional.
 */
export const IDENTITY_LEASE_MS = 60_000;

/** The least wait before the queue is looked at again: a step due whose row an asker holds until its commit is not looked at back to back. */
export const IDENTITY_LOOK_MS = 100;

/** How long a call that hands the masker a part of a slice's inputs lasts at the most, and its budget there: it holds it, nothing more. */
export const IDENTITY_STAGE_MS = 5_000;

/** How long a slice's two transactions after its call may last, which its lease covers with the call; past it they are fenced. Provisional. */
export const IDENTITY_CLOSE_MS = 10_000;

/** The pause after a slice's failure: its first, doubling at each failure in a row up to its last. */
export const IDENTITY_PAUSE_MS = { first: 2_000, most: 10 * 60_000 } as const;

export type IdentityRunnerOptions = {
    /** The worker's own client: its pool, its statements, its listening; closed by its caller, after the runner. */
    readonly database: DatabaseHandle;
    readonly masker: Pick<MaskerChannel, 'identityStep' | 'identityStage' | 'identityRuntime'>;
    /** Epoch milliseconds. `Date.now` unless given. */
    readonly now?: () => number;
    /** WORKER_SYSTEM_TIMER unless a test drives its own. */
    readonly timer?: WorkerTimer;
    readonly leaseMs?: number;
    readonly sliceMs?: number;
    /** The most bytes a slice's call, or a part of its inputs, carries: STEP_PART_BYTES unless a suite gives its own. */
    readonly partBytes?: number;
    /** The most bytes of a slice's inputs the masker holds: STEP_INPUTS_MOST_BYTES unless a suite gives its own. */
    readonly inputsBytes?: number;
    /** How long a call that hands the masker a part lasts at the most, and its budget there: IDENTITY_STAGE_MS unless a suite gives its own. */
    readonly stageMs?: number;
    /** How long a slice's call, or the runtime's read, lasts at the most, and its budget there: IDENTITY_CALL_MS unless a suite gives its own. */
    readonly callMs?: number;
    /** How long a slice's transactions after its call last at the most: IDENTITY_CLOSE_MS unless a suite gives its own. */
    readonly closeMs?: number;
    /** What each slice came to, for its suites and the bench's account. */
    readonly onSlice?: (projectId: string, written: SliceWritten, counts: Readonly<Record<string, number>>) => void;
};

export type IdentityRunner = {
    /** Asks the steps its runtime owes, the masker given a call's deadline to say it, then listens on the steps' channel and runs what the queue holds. */
    start(): Promise<void>;
    /** Every step due run slice after slice, each project in its turn, until none is due: how many slices it ran. */
    pass(): Promise<number>;
    /** Stops listening and its timer, and ends the slice in flight, whose lease another runner takes once it ends. */
    close(): Promise<void>;
};

/** The pause after a slice's failure, the step's failures in a row before it counted. */
const pauseAfter = (claim: StepClaim): number => Math.min(IDENTITY_PAUSE_MS.first * 2 ** claim.attempts, IDENTITY_PAUSE_MS.most);

/** What a slice's failure is kept as, by the queue's closed set. */
function failureOf(error: unknown): typeof IDENTITY_STEP_FAILURES[number] {
    if (error instanceof StepTooLarge) return 'too_large';
    if (error instanceof MaskerRefused) return error.refusal === 'judge_unavailable' || error.refusal === 'judge_timeout' ? 'judge_unavailable' : 'masker_refused';
    if (error instanceof MaskerUnavailable) return 'masker_unavailable';
    if (error !== null && typeof error === 'object' && 'code' in error && typeof error.code === 'string') return 'statement';
    return 'unknown';
}

/**
 * A slice's request as it is sent, naming its lease (`slice`): whole where it fits in one part; else every list in parts of at most
 * `partBytes`, staged before a call that names them and carries none; null where its inputs name more than `namesMost` names, pass
 * `inputsBytes`, or hold an item past a call.
 */
export function slicesCall(request: Omit<IdentityStepRequest, 'staged'>, slice: string, partBytes: number, inputsBytes: number, namesMost = STEP_NAMES_MOST):
    { readonly parts: readonly IdentityStageRequest[]; readonly call: IdentityStepRequest } | null {
    if (request.identities.length > namesMost) return null;
    const call = { ...request, staged: { slice, parts: 0 } };
    const whole = Buffer.byteLength(JSON.stringify(call), 'utf8');
    if (whole > inputsBytes) return null;
    if (whole <= partBytes) return { parts: [], call };
    const lists = Object.fromEntries(STEP_LISTS.map((name) => [name, request[name]])) as Pick<IdentityStepRequest, typeof STEP_LISTS[number]>;
    const beside = Buffer.byteLength(JSON.stringify({ workspace: request.workspace, slice, part: 0, ...NO_ITEMS }), 'utf8');
    const cut = partsOf(lists, partBytes, beside, MASKER_CALL_MAX_BYTES);
    if (cut === null) return null;
    const parts = cut.map((part, k) => ({ workspace: request.workspace, slice, part: k + 1, ...part }));
    return { parts, call: { ...request, ...NO_ITEMS, staged: { slice, parts: parts.length } } };
}

/**
 * The calls of `masker`, each ended at its bound or by the signal it is handed, whichever comes first, and given its bound as its budget
 * there: a part's `stageMs`, any other's `callMs`. One the masker took and never answers ends as the channel ends a call aborted,
 * MaskerUnavailable, never holding the pass.
 */
function bounded(masker: IdentityRunnerOptions['masker'], stageMs: number, callMs: number): IdentityRunnerOptions['masker'] {
    const within = (signal: AbortSignal, ms: number): AbortSignal => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
    return {
        identityStage: (request, signal) => masker.identityStage(request, within(signal, stageMs), undefined, stageMs),
        identityStep: (request, signal) => masker.identityStep(request, within(signal, callMs), undefined, callMs),
        identityRuntime: (request, signal) => masker.identityRuntime(request, within(signal, callMs), undefined, callMs),
    };
}

export function createIdentityRunner(options: IdentityRunnerOptions): IdentityRunner {
    const { database } = options;
    const stageMs = options.stageMs ?? IDENTITY_STAGE_MS;
    const callMs = options.callMs ?? IDENTITY_CALL_MS;
    const closeMs = options.closeMs ?? IDENTITY_CLOSE_MS;
    const masker = bounded(options.masker, stageMs, callMs);
    const db = database.db;
    const now = options.now ?? Date.now;
    const timer = options.timer ?? WORKER_SYSTEM_TIMER;
    const leaseMs = options.leaseMs ?? IDENTITY_LEASE_MS;
    const sliceMs = options.sliceMs ?? IDENTITY_SLICE_MS;
    const partBytes = options.partBytes ?? STEP_PART_BYTES;
    const inputsBytes = options.inputsBytes ?? STEP_INPUTS_MOST_BYTES;
    let listening: Listening | null = null;
    let disarm: () => void = () => {};
    let running: Promise<number> | null = null;
    let again = false;
    let closed = false;
    const ended = new AbortController();
    // The judge's runtime this runner has asked the steps of the others' projects for, null until the masker answers it, and when it asks it
    // next, read before each slice: at once, then a lease's time after each answer, so that a masker started again on another -- an image,
    // a model, a GPU, a driver or a kernel of its own -- has the projects of the one before asked a step within that time, as a worker
    // started again would, a queue that stays full among them; the first pause after a read that failed, whatever wakes it meanwhile.
    let runtime: string | null = null;
    let askAt = 0;
    // By project, the mark at which this runner put a slice back for an erasure's forget still to come at its claim: a forget puts down
    // one lease of its project, so that the slices refused after it within that forget and mark are failures, paused, and never put back
    // at once again and again. Held while its project's slices are refused so, and let go at any other end of one.
    const forgetTaken = new Map<string, number>();

    /**
     * The judge's runtime read within a call's bound and, where it is another than the one held, a step asked of each project it did not
     * compute (identitySteps.ts); nothing where none answers.
     */
    async function wakeOthers(): Promise<void> {
        try {
            const { fingerprint } = await masker.identityRuntime({}, ended.signal);
            if (fingerprint !== runtime) await askStepsOfOtherRuntimes(db, fingerprint, now());
            runtime = fingerprint;
            askAt = now() + leaseMs;
        } catch {
            // The masker or its judge not answering: asked again after the first pause.
            askAt = now() + IDENTITY_PAUSE_MS.first;
        }
    }

    /**
     * The slice's lease counted again from now, past a lease by `need`, what the slice does next after the reply, and the mark read again
     * (leaseAgain), its reply waited for a lease at the most: `late` where it comes after, or never, the reply let go, no statement more.
     */
    async function renewed(claim: StepClaim, mark: number, need: number): Promise<Awaited<ReturnType<typeof leaseAgain>> | 'late'> {
        const at = now();
        const by = at + leaseMs;
        const reply = leaseAgain(db, claim, mark, at, leaseMs + need);
        reply.catch(() => {});
        let timer: ReturnType<typeof setTimeout> | undefined;
        const late = new Promise<'late'>((resolve) => { timer = setTimeout(() => resolve('late'), leaseMs); });
        try {
            const held = await Promise.race([reply, late]);
            return held === 'held' && now() > by ? 'late' : held;
        } finally {
            clearTimeout(timer);
        }
    }

    /** Every slice due, one at a time, the oldest step first; a slice that failed let go with its code, due again after its pause. */
    async function passOnce(): Promise<number> {
        let slices = 0;
        while (!closed) {
            if (now() >= askAt) await wakeOthers();
            const claimedAt = now();
            const claim = await claimIdentityStep(db, claimedAt, leaseMs);
            if (claim === null) break;
            slices += 1;
            // Whether the slice ends holding its project's credit (forgetTaken): refused within the forget and the mark it was taken at.
            let holding = false;
            try {
                // The lease registered before the inputs and the mark are read: an erasure that commits after the read puts it down at
                // the masker, whose part or call of it then comes too late, and one before the read leaves nothing of her to read.
                await masker.identityStage({ workspace: claim.projectId, slice: claim.lease, part: 0, ...NO_ITEMS }, ended.signal);
                const read = await readStepInputs(db, claim.projectId, claim.reading, inputsBytes);
                const sent = slicesCall({ ...read.request, budgetMs: sliceMs }, claim.lease, partBytes, inputsBytes);
                // A project whose inputs pass what the masker holds, or name more names than a step computes, is never sent: let go as too
                // large, looked at again after the longest pause.
                if (sent === null) {
                    await releaseStep(db, claim, 'too_large', now(), IDENTITY_PAUSE_MS.most);
                    continue;
                }
                // Before each part and the call that names them, the lease counted again to cover it and the mark read again -- a slice of no part,
                // which reads no mark, only where its claim's lease leaves its call and its write no room --: an erasure committed since the read,
                // nothing more sent, put back at once, as its write would be fenced; the step another runner's, the slice ends there; the reply later
                // than a lease, nothing more sent, the step let go as lease_lost where its lease is still the slice's.
                let held: Awaited<ReturnType<typeof renewed>> = 'held';
                for (const part of [...sent.parts, null]) {
                    if (part === null && sent.parts.length === 0 && claimedAt + leaseMs - now() >= callMs + closeMs) break;
                    held = await renewed(claim, read.mark, part === null ? callMs + closeMs : stageMs);
                    if (held !== 'held' || part === null) break;
                    await masker.identityStage(part, ended.signal);
                }
                if (held === 'lost') continue;
                if (held === 'late') {
                    await releaseStep(db, claim, 'lease_lost', now(), pauseAfter(claim));
                    continue;
                }
                if (held === 'moved') {
                    await putBackOvertaken(db, claim, now());
                    continue;
                }
                const answer = await masker.identityStep(sent.call, ended.signal);
                const written = await writeSlice(db, claim, read, answer, now());
                options.onSlice?.(claim.projectId, written, answer.counts);
            } catch (error) {
                if (closed) break;
                // A part or a call the masker no longer holds the lease of, a forget having put it down there -- an erasure's that moved the
                // mark since the claim, or one, an erasure's or a deletion's whose ask the claim serves, which comes after its commit and was still
                // to come at the claim, though the read came after that commit --: overtaken, put back at once as the mark's own check puts it back.
                if (error instanceof MaskerRefused && error.refusal === 'step_parts_missing' && claim.mark !== null) {
                    const moved = await markMovedSince(db, claim.projectId, claim.mark);
                    holding = !moved && claim.forgetting;
                    if (moved || (claim.forgetting && forgetTaken.get(claim.projectId) !== claim.mark)) {
                        if (!moved) forgetTaken.set(claim.projectId, claim.mark);
                        await putBackOvertaken(db, claim, now());
                        continue;
                    }
                }
                await releaseStep(db, claim, failureOf(error), now(), error instanceof StepTooLarge ? IDENTITY_PAUSE_MS.most : pauseAfter(claim));
            } finally {
                if (!holding) forgetTaken.delete(claim.projectId);
                // A queue may never be empty: one project's generations from before a deletion, due, deleted between two slices; a failure left to `arm`.
                if (claim.retiring && !closed) await retireGenerations(db).catch(() => false);
            }
        }
        return slices;
    }

    /**
     * The timer armed for the next step's instant, IDENTITY_LOOK_MS at the least, brought forward and never put off; where the queue cannot
     * be read -- the database gone --, after the first pause. An instant past where a pass left no step to claim is the generations' from before a
     * deletion, which go first (identityGenerations.ts); where that fails, after the first pause too.
     */
    async function arm(): Promise<void> {
        const read = () => nextStepDue(db, now).catch(() => now() + IDENTITY_PAUSE_MS.first);
        let next = await read();
        while (!closed && next !== null && next <= now()) {
            const retired = await retireGenerations(db).catch(() => null);
            if (retired === false) break;
            next = retired === null ? now() + IDENTITY_PAUSE_MS.first : await read();
        }
        const due = Math.min(next ?? Infinity, askAt);
        disarm();
        disarm = closed ? () => {} : timer(Math.max(IDENTITY_LOOK_MS, due - now()), wake);
    }

    async function pass(): Promise<number> {
        if (running !== null) {
            again = true;
            return running;
        }
        running = (async () => {
            let slices = 0;
            try {
                do {
                    again = false;
                    try {
                        slices += await passOnce();
                    } finally {
                        // Armed within the pass whatever it came to, so that no two reads of the queue cross and a close waits for it.
                        if (!closed) await arm();
                    }
                } while (again && !closed);
            } finally {
                running = null;
            }
            return slices;
        })();
        return running;
    }

    function wake(): void {
        // A pass that failed has armed its timer again (pass): nothing more to do with its failure here.
        pass().catch(() => {});
    }

    return Object.freeze({
        async start(): Promise<void> {
            // The steps its runtime owes asked before the runner listens: its start, once resolved, has asked them where the masker answered;
            // a runner closed meanwhile listens to nothing.
            await wakeOthers();
            if (closed) return;
            listening = await database.listen(IDENTITY_STEPS_CHANNEL, { onNotify: wake, onListen: wake });
            if (closed) await listening.stop();
        },
        pass,
        async close(): Promise<void> {
            closed = true;
            disarm();
            ended.abort();
            await listening?.stop();
            await running?.catch(() => 0);
        },
    });
}
