// The runner of a person's erasure, in the worker's process: each erasure an administrator confirmed
// (services/core/src/repositories/personErasures.ts) taken under a lease, its steps run in their order, each written done (personErasureRecord.ts),
// so that a step stopped is run again until its record says it is done. By her identities: the masker confirms her handles from its registry;
// the stores' erasure runs with the masker's rewrite of her names left in clear, its report kept in its transaction with the upkeep of the
// Spaces it touched asked (upkeep.ts); right after it her identities are erased and the classes published without her (identityClasses.ts,
// eraseIdentities); each write the report names is sealed again without her. By her account: what she wrote taken (accountErasure.ts), put off
// until every request begun before its closing has ended. Then that upkeep waited for, the masker's sessions of the workspace ended, the rows of
// the sign-ins her account's closing ended taken once nothing reads them, and the record cleared of whatever names her, the upkeep of every table
// that held her asked beside it. Woken by its channel, its one timer armed for the next instant.

import { randomUUID } from 'node:crypto';
import type { DatabaseHandle, Transaction } from '../../../../packages/db/src/index.ts';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { MASKER_CALL_MAX_BYTES, STEP_PART_BYTES, type WireWrap } from '../../../../packages/masker-wire/src/index.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { partsOf } from '../masker/parts.ts';
import { ACCOUNT_ROOTS, attemptsOver, closeAccount, closeAccountAgain, endAccount, sessionsReadUntil, takeAccountRows } from '../repositories/accountErasure.ts';
import { SessionStoreFailure, type SessionReaders } from '../repositories/authenticationSessions.ts';
import { AuthorizationStoreFailure } from '../repositories/authorizationServer.ts';
import { eraseIdentities, StoresHoldHer } from '../repositories/identityClasses.ts';
import { besidePart, holdDictionary, othersAmong, readHandleMaterial, replaceDictionary, underOperation } from '../repositories/erasureMaterial.ts';
import {
    ErasureLeaseLost, claimPersonErasure, endPersonErasure, holdErasure, keepProgress, nextPersonErasureDue, recordErasureStep, recordSpacesUpkept, releasePersonErasure,
    renewErasure, rewindPersonErasure, type AccountClosed, type ClaimedErasure, type ErasureLease,
} from '../repositories/personErasureRecord.ts';
import { EVERY_ROW, readLot, readingEnded, readingOf, type Reading } from '../repositories/erasureReading.ts';
import { tagsOfIdentity } from '../repositories/nameTags.ts';
import { ERASURES_CHANNEL, PersonErasureFailure } from '../repositories/personErasures.ts';
import {
    erasePersonRows, erasureUpkeep, inCalls, narrowedOthers, NOTHING_FOUND, reportsMerged, type ClearFormsRewrite, type FoundUnkeyed, type OthersBeside, type PersonErasure,
    type PersonErasureReport, type RewriteBeside, type RewrittenText,
} from '../repositories/storeErasure.ts';
import { askUpkeep, WRITER_TAKEN } from '../repositories/upkeep.ts';
import { stepsBefore, TABLES_HOLDING_HER } from '../repositories/erasureInventory.ts';
import type { CarriedWrap } from '../repositories/sealedIngestFacts.ts';
import type { ChangeOwners } from '../repositories/changeOwners.ts';
import { WRITER_ROOTS, writerOf } from '../repositories/writerRows.ts';
import type { PERSON_ERASURE_FAILURES } from '../schema/person-erasures.ts';
import { DEADLINE_GRACE_MS, LONGEST_DEADLINE_MS, REQUEST_LIFE_MS, TICKET_LIFETIME_SECONDS } from '../http/server.ts';
import { INGEST_JOB_LEASE_MARGIN_MS, INGEST_QUEUE_BATCH, type WorkerTimer } from './ingestWorker.ts';
import { createSchedule, pauseAfter } from './schedule.ts';
import type { CoreLogger } from '../log/coreLogger.ts';
import { errorNameOf, failureFields } from '../log/fields.ts';
import { failureCode } from '../repositories/postgresError.ts';

/**
 * How long a runner holds an erasure before another may take it over: past any one transaction, or call of the masker, of a step, its lease renewed
 * between two of them once a third of it has gone (createErasureRunner, held). Provisional.
 */
export const ERASURE_LEASE_MS = 30 * 60_000;

/**
 * The pause after an attempt's failure, the deletions' and the upkeep's too, theirs failing alike -- a lock held, a statement's bound, a
 * snapshot older than the work --: 5 s first, past a deadlock's break; doubling at each attempt to 10 minutes, so that work held for
 * hours costs a few claims an hour, never a busy loop.
 */
export const ERASURE_PAUSE_MS = { first: 5_000, most: 10 * 60_000 } as const;

/** How long a call to the masker lasts at the most, and its budget there, the deletions' too: a request's life, past the deadline the masker gives a call. */
export const ERASURE_CALL_MS = REQUEST_LIFE_MS;

/**
 * The step of the Spaces not done: an ask the stores' step made of the upkeep of a Space it touched not served yet, its rebuild and its
 * vacuum still owed -- put off by a snapshot older than the erasure, or not yet run. It runs again after its pause.
 */
export class ErasureUpkeepPending extends Error {
    constructor() {
        super('the upkeep of a Space the erasure touched is not served yet');
        this.name = 'ErasureUpkeepPending';
    }
}

/**
 * Her handles not confirmed: a name of hers the registry holds has no sealed canonical left to make its keys of, in a Space or kept, and none went
 * for want of a text that keys it, so that her name in clear cannot be looked for. The erasure never says it is done without: it runs again after
 * its pause, once a page names her anew.
 */
export class ErasureHandlesMissing extends Error {
    constructor() {
        super('a name of the person erased has no sealed canonical left');
        this.name = 'ErasureHandlesMissing';
    }
}

/**
 * How long a write whose door admitted it before an instant may still be enqueued after it: the edge's ticket's life, and the request that
 * presents it; a write of no ticket, its own request's.
 */
const WRITES_DRAIN_MS = TICKET_LIFETIME_SECONDS * 1_000 + REQUEST_LIFE_MS;

/** What may read the row of a session past its end (accountErasure.ts, sessionsReadUntil): the longest request, its deadline and its grace, by another replica's clock. */
const SESSION_READERS: SessionReaders = { longestMs: LONGEST_DEADLINE_MS + DEADLINE_GRACE_MS, clocksMs: INGEST_JOB_LEASE_MARGIN_MS };

/**
 * An erasure by account put off until `until`: at its account's step, requests begun before its closing may still write, sign in or mint; at
 * its end, a closure of a compromise may still be refused by the row of a session that closing ended.
 */
export class ErasureRequestsInFlight extends Error {
    readonly until: number;
    constructor(until: number) {
        super('requests begun before the account was closed have not all ended');
        this.name = 'ErasureRequestsInFlight';
        this.until = until;
    }
}

/**
 * The upkeep's roots at an erasure's end: every table that held her, and those it moves holding no person -- its mark, the identity steps
 * it asks, the vocabulary's parts its counts' trigger counts down --; and those her account's step wrote.
 */
const ERASURE_ROOTS = [...new Set([...TABLES_HOLDING_HER, 'erasure_marks', 'identity_steps', 'vocabulary_parts', ...WRITER_ROOTS, ...ACCOUNT_ROOTS])];

/** Those of an erasure by account: the account itself too, which the indexes of what she wrote keep (repositories/writerIndexes.ts). */
const ACCOUNT_ERASURE_ROOTS = [...ERASURE_ROOTS, WRITER_TAKEN.account];

/** How many times one attempt runs the stores' step: once, and again for a text a reading found her in or for rows a writer older than the mark left meanwhile. */
const REWINDS_MOST = 3;

/** A reading of the project's texts went on finding her in what was written since the one before: the erasure is taken again after its pause. */
export class ErasureTextsMeanwhile extends Error {
    constructor() {
        super('texts written meanwhile hold a name of hers');
        this.name = 'ErasureTextsMeanwhile';
    }
}

/** How many of its report's writes an erasure has sealed again: where its step of the dictionaries stands. */
type Resealed = { readonly writes: number };

export type ErasureRunnerOptions = {
    /** The worker's own client: its pool, its statements, its listening; closed by its caller, after the runner. */
    readonly database: DatabaseHandle;
    /** The masker's erasure calls. */
    readonly masker: Pick<MaskerChannel, 'erasureHandles' | 'erasureRewrite' | 'erasureOthers' | 'erasureReseal' | 'erasureForget' | 'identityClasses' | 'identityStage' | 'identityArchives'>;
    /** The owners the change rows name, under the core's owner key (repositories/changeOwners.ts): an account's erasure takes hers by hers. */
    readonly changeOwners: ChangeOwners;
    /** Epoch milliseconds: the record's instants. `Date.now` unless given. */
    readonly now?: () => number;
    /** WORKER_SYSTEM_TIMER unless a test drives its own. */
    readonly timer?: WorkerTimer;
    readonly leaseMs?: number;
    /** How long a call to the masker lasts at the most: ERASURE_CALL_MS unless a suite gives its own. */
    readonly callMs?: number;
    /** The worker's lines: a pass that failed writes one (work_pass_failed). */
    readonly logger?: CoreLogger;
};

export type ErasureRunner = {
    /** Listens on the erasures' channel, and runs what the record holds. */
    start(): Promise<void>;
    /** Every erasure due run to its end or its failure's pause, one at a time: how many it took. */
    pass(): Promise<number>;
    /** Stops listening and its timer, and ends the pass in flight, whose lease another runner takes once it ends. */
    close(): Promise<void>;
};

/** The stores' report as the record keeps it, with the generation her identities' step published without her, once it did. */
type KeptReport = PersonErasureReport & { readonly published?: number };

/** A wrap as the channel carries it. */
const wire = (w: CarriedWrap): WireWrap => ({ purpose: w.purpose as WireWrap['purpose'], space: w.space, counter: w.counter, kid: w.kid, blob: w.blob });

/** The Tier 3 tags of the write `ns` among the values her erasure took, each once: the dictionary's values that go with her. */
function valuesOf(report: Pick<PersonErasureReport, 'valuesHers' | 'valuesUnowned'>, ns: string): string[] {
    return [...new Set([...report.valuesHers, ...report.valuesUnowned].filter((value) => parseTags(value).some((tag) => tag.kind === 'tier3' && tag.namespace === ns)))].sort();
}

/**
 * The calls of `masker`, each ended at `ms` or by the signal it is handed, whichever comes first, and given `ms` as its budget there: one the
 * masker took and never answers ends as the channel ends a call aborted, MaskerUnavailable, never holding the attempt.
 */
export function bounded(masker: ErasureRunnerOptions['masker'], ms: number): ErasureRunnerOptions['masker'] {
    const within = (signal: AbortSignal): AbortSignal => AbortSignal.any([signal, AbortSignal.timeout(ms)]);
    return {
        erasureHandles: (request, signal) => masker.erasureHandles(request, within(signal), undefined, ms),
        erasureRewrite: (request, signal) => masker.erasureRewrite(request, within(signal), undefined, ms),
        erasureOthers: (request, signal) => masker.erasureOthers(request, within(signal), undefined, ms),
        erasureReseal: (request, signal) => masker.erasureReseal(request, within(signal), undefined, ms),
        erasureForget: (request, signal) => masker.erasureForget(request, within(signal), undefined, ms),
        identityClasses: (request, signal) => masker.identityClasses(request, within(signal), undefined, ms),
        identityStage: (request, signal) => masker.identityStage(request, within(signal), undefined, ms),
        identityArchives: (request, signal) => masker.identityArchives(request, within(signal), undefined, ms),
    };
}

/** What an attempt's failure is kept as, by the record's closed set. */
function failureOf(error: unknown): typeof PERSON_ERASURE_FAILURES[number] {
    if (error instanceof ErasureLeaseLost) return 'lease_lost';
    if (error instanceof ErasureUpkeepPending) return 'upkeep_pending';
    if (error instanceof ErasureHandlesMissing) return 'handles_missing';
    if (error instanceof ErasureRequestsInFlight) return 'requests_in_flight';
    if (error instanceof MaskerUnavailable) return 'masker_unavailable';
    if (error instanceof MaskerRefused) return 'masker_refused';
    if (error instanceof StoresHoldHer || error instanceof ErasureTextsMeanwhile) return 'rows_meanwhile';
    if (error instanceof PersonErasureFailure || error instanceof SessionStoreFailure || error instanceof AuthorizationStoreFailure) return 'statement';
    return 'unknown';
}

export function createErasureRunner(options: ErasureRunnerOptions): ErasureRunner {
    const { database } = options;
    const masker = bounded(options.masker, options.callMs ?? ERASURE_CALL_MS);
    const db = database.db;
    const now = options.now ?? Date.now;
    const leaseMs = options.leaseMs ?? ERASURE_LEASE_MS;
    const ended = new AbortController();

    /** Its lease, held `leaseMs` more from now on. */
    const until = (): number => now() + leaseMs;

    /** Renews the lease of a step between two parts of its work, once a third of it has gone since it was last held; one taken over ends the attempt there (ErasureLeaseLost). */
    function held(lease: ErasureLease): (step: number) => Promise<void> {
        let since = now();
        return async (step) => {
            if (now() - since < leaseMs / 3) return;
            since = now();
            await renewErasure(db, lease, step, until());
        };
    }

    /** The steps an erasure has not done, run in their order under its lease, from what its record kept. */
    async function run(taken: ClaimedErasure): Promise<void> {
        const lease: ErasureLease = { projectId: taken.projectId, erasureId: taken.erasureId, leaseId: taken.leaseId };
        const signal = ended.signal;
        let step = taken.step;
        let report = taken.report as KeptReport | null;
        let closed = taken.closed;
        if (step < stepsBefore('account')) {
            report = await eraseByIdentities(taken, lease, signal);
            step = afterIdentities(taken);
        }
        if (step === stepsBefore('account')) {
            closed = await eraseByAccount(taken, lease, signal);
            step = stepsBefore('lexicons');
        }
        if (step === stepsBefore('lexicons')) {
            if (!await recordSpacesUpkept(db, lease)) throw new ErasureUpkeepPending();
            step = stepsBefore('forget');
        }
        if (step === stepsBefore('forget')) {
            await masker.erasureForget({ workspace: taken.projectId }, signal);
            await recordErasureStep(db, lease, stepsBefore('forget'), stepsBefore('record'));
        }
        // The rows of the sign-ins her account's closing ended, once nothing reads them; one that found a right of hers ended none.
        if (closed !== null && closed.epoch !== null) {
            putOffUntil(await sessionsReadUntil(db, taken.account!, closed.at, SESSION_READERS));
            await endAccount(db, taken.account!, closed.epoch, now(), SESSION_READERS);
        }
        // The record ended, and in its transaction the upkeep asked of every table that held her, the record's own among them.
        await db.transaction(async (tx) => {
            await endPersonErasure(tx, lease, now(), {
                identities: taken.identities?.length ?? 0, generation: report?.published ?? null, deleted: report?.deleted ?? null, rewritten: report?.rewritten ?? null,
                retired: report?.retired.length ?? 0, pagesEnded: report?.pagesEnded ?? 0, writesResealed: report?.writes.length ?? 0,
            });
            await askUpkeep(tx, { roots: taken.account === null ? ERASURE_ROOTS : ACCOUNT_ERASURE_ROOTS, spaces: [] });
        });
    }

    /** How many steps an erasure has done once her identities' are: her account's too where it names none, that step having nothing to do. */
    const afterIdentities = (taken: ClaimedErasure): number => stepsBefore(taken.account === null ? 'lexicons' : 'account');

    /** Puts the erasure off until `until`, where that instant is still to come. */
    const putOffUntil = (until: number): void => { if (now() < until) throw new ErasureRequestsInFlight(until); };

    /**
     * What her account wrote taken (accountErasure.ts): the account closed, once; the rows she left at each attempt; and, once every request begun
     * before the closing has ended, those they wrote. A closing that found a right of hers, gone by then, is made again, and what began before
     * it waited for in its turn. The closing the erasure's end goes by.
     */
    async function eraseByAccount(taken: ClaimedErasure, lease: ErasureLease, signal: AbortSignal): Promise<AccountClosed> {
        const account = taken.account!;
        const writer = writerOf(taken.projectId, { kind: 'subject', id: account }, options.changeOwners);
        const parts = { rows: INGEST_QUEUE_BATCH, leaseMs, now, signal };
        const waited = async (at: number): Promise<void> => {
            putOffUntil(await attemptsOver(db, account, at, { drainMs: WRITES_DRAIN_MS, requestMs: REQUEST_LIFE_MS, clocksMs: INGEST_JOB_LEASE_MARGIN_MS }));
        };
        let closed = taken.closed ?? await closeAccount(db, lease, account, now);
        await takeAccountRows(db, lease, writer, parts);
        await waited(closed.at);
        if (closed.epoch === null) {
            const again = await closeAccountAgain(db, lease, account, now);
            if (again !== null) {
                closed = again;
                await waited(closed.at);
            }
        }
        await takeAccountRows(db, lease, writer, parts);
        await recordErasureStep(db, lease, stepsBefore('account'), stepsBefore('lexicons'));
        return closed;
    }

    /**
     * The steps of her identities not done, from what the record kept; the stores' report, and the generation published without her. A text a reading
     * finds her in, and the rows a writer older than the mark left between that reading and her identities', send the erasure back to the stores, its
     * report added to.
     */
    async function eraseByIdentities(taken: ClaimedErasure, lease: ErasureLease, signal: AbortSignal): Promise<KeptReport> {
        const ids = taken.identities!;
        let step = taken.step;
        let handles = taken.handles;
        let report = taken.report as KeptReport | null;
        let found = taken.found as FoundUnkeyed | null ?? NOTHING_FOUND;
        const material = await readHandleMaterial(db, taken.projectId, step === stepsBefore('handles') ? ids : []);
        const roots = material.roots.map(wire);
        if (step === stepsBefore('handles')) {
            if (material.identities.some((i) => i.name && i.sealed === null && !i.keyless)) throw new ErasureHandlesMissing();
            const answer = await masker.erasureHandles({ workspace: taken.projectId, roots, identities: material.identities.flatMap((i) => i.sealed ?? []) }, signal);
            handles = {
                tags: material.identities.flatMap((i) => tagsOfIdentity(i.type, i.id)),
                erasureKeys: [...new Set(answer.identities.flatMap((i) => i.erasureKeys))],
                pieceKeys: [...new Set(answer.identities.flatMap((i) => i.pieceKeys))],
                // Her names, each an identity the masker answered keys for: what a rewrite's line counts her pieces' keys by, whatever their words.
                names: answer.identities.filter((i) => i.erasureKeys.length > 0).length,
            };
            step = stepsBefore('stores');
            await recordErasureStep(db, lease, stepsBefore('handles'), step, { handles });
        }
        const erasure: PersonErasure = { projectId: taken.projectId, tags: handles!.tags, erasureKeys: handles!.erasureKeys, pieceKeys: handles!.pieceKeys };
        const { names } = handles!;
        const renewed = held(lease);
        // The lease renewed before a call, but under a transaction that holds the record, which no other runner takes and no other connection writes.
        let recordHeld = false;
        const hold = (of: number) => async (tx: Transaction): Promise<void> => {
            await holdErasure(tx, lease, of, until());
            recordHeld = true;
        };
        const answered = (answer: Awaited<ReturnType<typeof masker.erasureRewrite>>): RewrittenText[] => answer.texts
            .map(({ text, pieceKeys, vocabulary, uncountedEntries }) => ({ text, pieceKeys, entries: [...vocabulary.entries, ...uncountedEntries] }));
        // Texts rewritten beside the names a stretch of each reads, of the keys `lots` hands: each group a call holds (inCalls) registered under an operation of
        // its own, each lot's keys handed every operation in parts of STEP_PART_BYTES beside the rest of a part, each within a call's bytes, then each group
        // rewritten once (erasure.rewrite, staged), the masker answering no name a text reads; begun again where it lost a book (underOperation).
        const beside: RewriteBeside = (texts, lots, unkeyed) => underOperation(async (first) => {
            const groups = inCalls(texts.map((place, at) => ({ place, at })));
            const operations = groups.map((_, g) => ({ operation: g === 0 ? first : randomUUID(), parts: 0 }));
            for (const [g, group] of groups.entries()) {
                if (!recordHeld) await renewed(step);
                await masker.erasureOthers({ workspace: taken.projectId, operation: operations[g]!.operation, part: 0, roots, texts: group.map(({ place }) => place), keys: [] }, signal);
            }
            const besides = besidePart({ workspace: taken.projectId, operation: first, roots: [], texts: [], keys: [] });
            await lots(async (keys) => {
                const parts = partsOf({ keys: [...keys] }, Math.min(STEP_PART_BYTES + besides, MASKER_CALL_MAX_BYTES), besides, MASKER_CALL_MAX_BYTES);
                if (parts === null) throw new TypeError('a key of the project\'s names passes what a call to the masker carries');
                for (const part of parts.filter((one) => one.keys.length > 0)) {
                    for (const held of operations) {
                        if (!recordHeld) await renewed(step);
                        held.parts += 1;
                        await masker.erasureOthers({ workspace: taken.projectId, operation: held.operation, part: held.parts, roots: [], texts: [], keys: part.keys }, signal);
                    }
                }
            });
            const done: RewrittenText[] = [];
            for (const [g, group] of groups.entries()) {
                if (!recordHeld) await renewed(step);
                const read = answered(await masker.erasureRewrite({ workspace: taken.projectId, roots, erasureKeys: erasure.erasureKeys, names, others: [], unkeyed, texts: [],
                    staged: operations[g]! }, signal));
                if (read.length !== group.length) throw new MaskerUnavailable();
                group.forEach(({ at }, i) => { done[at] = read[i]!; });
            }
            return done;
        });
        // Each text beside the other names of its call, those a part holds, or, past one, those a stretch of it reads, the masker's reading's (narrowedOthers).
        const rewrite: ClearFormsRewrite = narrowedOthers(async (texts, others, unkeyed) => {
            if (!recordHeld) await renewed(step);
            return answered(await masker.erasureRewrite({ workspace: taken.projectId, roots, erasureKeys: erasure.erasureKeys, names, others, unkeyed, texts, staged: null }, signal));
        }, beside);
        // An administrator's text beside the project's names, keyed nowhere, read in its lots.
        const others: OthersBeside = (texts) => beside(texts, (send) => othersAmong(db, erasure, send), true);
        const back = async (rewinds: number, meanwhile: () => Error): Promise<void> => {
            if (rewinds >= REWINDS_MOST) throw meanwhile();
            await rewindPersonErasure(db, lease, step);
            step = stepsBefore('stores');
        };
        let reading = step === stepsBefore('texts') ? taken.progress as Reading : null;
        for (let rewinds = 1; step <= stepsBefore('registry'); rewinds += 1) {
            if (step === stepsBefore('stores')) {
                const before: KeptReport | null = report;
                const whole = (done: PersonErasureReport): PersonErasureReport => (before === null ? done : reportsMerged(before, done));
                // What the masker then reads of the rows left: every one, or those written since the mark moved before the last reading began.
                const start = readingOf(before?.mark == null ? EVERY_ROW : { mark: before.mark, at: before.markedAt });
                try {
                    report = whole(await erasePersonRows(db, erasure, rewrite, () => new Date(now()), {
                        unkeyed: { found, others }, hold: hold(step),
                        keep: (tx, done, changes) => recordErasureStep(tx, lease, stepsBefore('stores'), stepsBefore('texts'), {
                            report: whole(done), upkeep: erasureUpkeep(taken.projectId, whole(done)), progress: start, changes,
                        }),
                        giveAgain: (tx, ns, tags) => givenAgain(tx, taken.projectId, ns, tags, signal),
                    }));
                } finally {
                    recordHeld = false;
                }
                [reading, found, step] = [start, NOTHING_FOUND, stepsBefore('texts')];
            }
            if (step === stepsBefore('texts')) {
                found = await readTexts(lease, erasure, reading!, found, rewrite, others);
                if (found !== NOTHING_FOUND) {
                    await back(rewinds, () => new ErasureTextsMeanwhile());
                    continue;
                }
                step = stepsBefore('registry');
                await recordErasureStep(db, lease, stepsBefore('texts'), step);
            }
            const touched = report as KeptReport;
            const sources = { passages: touched.vectorsCleared.map((p) => ({ document: p.documentId, ordinal: p.ordinal })), writes: [...touched.writes, ...touched.retired] };
            try {
                const { generation } = await eraseIdentities(db, masker, erasure, ids, sources,
                    { hold: hold(step), keep: (tx, published, recipients) => recordErasureStep(tx, lease, stepsBefore('registry'), stepsBefore('dictionaries'), { published, recipients }) },
                    signal);
                report = { ...touched, published: generation };
                step = stepsBefore('dictionaries');
            } catch (error) {
                if (!(error instanceof StoresHoldHer)) throw error;
                await back(rewinds, () => error);
            } finally {
                recordHeld = false;
            }
        }
        const { writes } = report!;
        for (let n = taken.step === stepsBefore('dictionaries') ? (taken.progress as Resealed | null)?.writes ?? 0 : 0; n < writes.length; n += 1) {
            await resealWithout(taken.projectId, writes[n]!, ids, valuesOf(report!, writes[n]!), signal, (tx) => keepProgress(tx, lease, stepsBefore('dictionaries'), { writes: n + 1 } satisfies Resealed, until()));
        }
        await recordErasureStep(db, lease, stepsBefore('dictionaries'), afterIdentities(taken));
        return report!;
    }

    /**
     * Every text of the project read for a name of hers that no key says (erasureReading.ts), from where `reading` stands, a lot at a time, where it stands
     * and what it found kept on the record with its lease: what it found, NOTHING_FOUND where nothing. None is read where no name of hers has a key.
     */
    async function readTexts(lease: ErasureLease, erasure: PersonErasure, from: Reading, before: FoundUnkeyed, rewrite: ClearFormsRewrite, others: OthersBeside): Promise<FoundUnkeyed> {
        let [reading, found] = [from, before];
        while (erasure.erasureKeys.length > 0 && !readingEnded(reading)) {
            const lot = await readLot(db, erasure, reading, found, INGEST_QUEUE_BATCH, rewrite, others);
            await keepProgress(db, lease, stepsBefore('texts'), lot.reading, until(), lot.found === found ? undefined : lot.found);
            ({ reading, found } = lot);
        }
        return found;
    }

    /**
     * A write's values given again under new tags of its dictionary, which the erasure's transaction `tx` holds while the masker seals it, their old
     * tags' values out: the tags given, in their order; none where the write holds no dictionary (storeErasure.ts, givenAgain).
     */
    async function givenAgain(tx: Transaction, projectId: string, ns: string, tags: readonly string[], signal: AbortSignal): Promise<readonly string[]> {
        const sealed = await holdDictionary(tx, projectId, ns);
        if (sealed === null) return [];
        const answer = await masker.erasureReseal({
            workspace: projectId, space: sealed.clusterId, family: sealed.memoryId, namespace: ns, currentEpoch: sealed.currentEpoch, from: sealed.from.map(wire),
            to: sealed.to.map(wire), dictionary: sealed.pieces, identities: [], tier3Tags: [...tags], again: [...tags],
        }, signal);
        await replaceDictionary(tx, projectId, ns, sealed, answer.dictionary);
        return answer.given;
    }

    /** A write's dictionary sealed again without her ids and her values, held in a transaction of its own while the masker seals it, `keep` last in it: done once, whatever attempt ends the step. */
    async function resealWithout(projectId: string, ns: string, ids: readonly string[], values: readonly string[], signal: AbortSignal, keep: (tx: Transaction) => Promise<void>): Promise<void> {
        await db.transaction(async (tx) => {
            const sealed = await holdDictionary(tx, projectId, ns);
            if (sealed !== null) {
                const answer = await masker.erasureReseal({
                    workspace: projectId, space: sealed.clusterId, family: sealed.memoryId, namespace: ns, currentEpoch: sealed.currentEpoch, from: sealed.from.map(wire),
                    to: sealed.to.map(wire), dictionary: sealed.pieces, identities: [...ids], tier3Tags: [...values], again: [],
                }, signal);
                await replaceDictionary(tx, projectId, ns, sealed, answer.dictionary);
            }
            await keep(tx);
        });
    }

    /** Every erasure due, one at a time; a failed attempt let go with its code, available again after its pause. */
    async function passOnce(closed: () => boolean): Promise<number> {
        let taken = 0;
        while (!closed()) {
            const claimed = await claimPersonErasure(db, now(), randomUUID(), leaseMs);
            if (claimed === null) break;
            taken += 1;
            try {
                await run(claimed);
            } catch (error) {
                if (closed()) break;
                const again = error instanceof ErasureRequestsInFlight ? error.until : now() + pauseAfter(ERASURE_PAUSE_MS, claimed.attempts);
                await releasePersonErasure(db, claimed, failureOf(error), again);
            }
        }
        return taken;
    }

    return createSchedule({
        database, channel: ERASURES_CHANNEL, now, timer: options.timer, pause: ERASURE_PAUSE_MS, passOnce, nextDue: () => nextPersonErasureDue(db), onClose: () => ended.abort(),
        failed: (error, failedPasses, pauseMs) => options.logger?.process('WARNING', 'work_pass_failed', { work: 'erasures', ...failureFields(errorNameOf(error), failureCode(error)), failedPasses, pauseMs }),
    });
}
