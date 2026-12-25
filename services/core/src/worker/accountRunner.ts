// The runner of the account port (services/core/src/accounts/client.ts), in the worker's process and only where the port is on: every
// CHANGES_EVERY_MS it reads what the account service changed and applies it, and every COUNTS_EVERY_MS it tells the service what each live
// project holds and which are gone. ONE WORKER AT A TIME, by the port's lease (repositories/accountPort.ts), held again before each piece
// that writes or tells, so that one that lost it applies nothing older over what the next read. A PAGE IS APPLIED BEFORE ITS CURSOR IS
// KEPT, each piece the same applied twice: a worker that ends between the two leaves the page to be read again, never skipped.
// A SERVICE AWAY CHANGES NOTHING: every project keeps its standing and every person theirs, a line says so, and the next try comes at its
// time. Woken by its one timer alone, since nothing here asks it: the changes are the service's.

import type { SessionTerminator } from '../../../../packages/auth-server/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { ACCOUNTS_PAGE, AccountsUnavailable, type AccountsClient, type ChangesPage, type ProjectCounts } from '../accounts/client.ts';
import type { CoreLogger } from '../log/coreLogger.ts';
import { errorNameOf, failureFields } from '../log/fields.ts';
import {
    claimAccountPort, keepAccountCursor, nextAccountPortDue, readProjectCounts, readProjectsGone, readFollowsDue, releaseAccountPort, writeStandings, type ProjectGone,
} from '../repositories/accountPort.ts';
import { PostgresSessionStore } from '../repositories/authenticationSessions.ts';
import { ACCOUNTS_ACTOR } from '../repositories/administration.ts';
import { deleteProjectGone } from '../repositories/deletions.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { storableSubject } from '../session/sessions.ts';
import { createSubjectSessions } from '../session/subjectSessions.ts';
import { ERASURE_PAUSE_MS } from './erasureRunner.ts';
import { INGEST_JOB_LEASE_MARGIN_MS, type WorkerTimer } from './ingestWorker.ts';
import { createSchedule } from './schedule.ts';

/** How often the changes are read, from one reading's beginning to the next's: how late a suspension may reach this core. */
export const CHANGES_EVERY_MS = 30_000;

/** How often the counts are told, from one round's beginning to the next's. */
export const COUNTS_EVERY_MS = 3_600_000;

/** When a round of counts the service did not take whole is told again, whole: well before an hour more, since it may drop a project no round names. */
export const COUNTS_AGAIN_MS = 5 * 60_000;

/** The projects a statement counts: fewer than a page tells, since each one's passages are summed within the pool's bound on a statement. */
export const COUNTED_AT_ONCE = 50;

/**
 * How long a lease holds the port past its last keeping: longer than a piece between two keepings takes -- a call and the statements of a
 * bar, each within the pool's bound --, and the margin two workers' clocks are declared to differ by. A worker gone leaves the port that long.
 */
export const ACCOUNT_LEASE_MS = 2 * 60_000 + INGEST_JOB_LEASE_MARGIN_MS;

/** A bar the account service told asks no provider: its barrier refuses every mint, whatever the provider holds (subjectSessions.ts). */
const NO_PROVIDER: SessionTerminator = Object.freeze({
    endSessions: async () => { throw new Error('the account port asks no identity provider'); },
});

/** The lease was lost: the port is another worker's now, which goes on from the last cursor kept. */
class PortLost extends Error {}

export type AccountRunnerOptions = {
    /** The worker's own client; closed by its caller, after the runner. */
    readonly database: DatabaseHandle;
    readonly client: AccountsClient;
    /** Epoch milliseconds: the leases' and the works' instants. `Date.now` unless given. */
    readonly now?: () => number;
    /** WORKER_SYSTEM_TIMER unless a test drives its own. */
    readonly timer?: WorkerTimer;
    /** The worker's lines: a work the service did not answer writes one (accounts_unanswered), nothing of a project or a person. */
    readonly logger?: CoreLogger;
};

export type AccountRunner = {
    /** Does what is due, then by its timer. */
    start(): Promise<void>;
    /** The changes and the counts, each where it is due and no other worker is at the port: how many changes it applied and how many pages it told. */
    pass(): Promise<number>;
    /** Stops its timer, ends the call in flight, and lets the port go with what is left still due. */
    close(): Promise<void>;
};

/** A claim of the port, for one pass: how far its changes were applied, and that kept with the lease held again, or PortLost, or the runner's end. */
type Port = { cursor: string; hold(): Promise<void> };

export function createAccountRunner(options: AccountRunnerOptions): AccountRunner {
    const { database, client } = options;
    const db = database.db;
    const now = options.now ?? Date.now;
    const store = new PostgresSessionStore(db);
    const subjects = createSubjectSessions({ store, terminator: NO_PROVIDER, now });
    const ending = new AbortController();

    /** Applies a page, the port held before each piece: its standings, its projects gone, their owners and who left their accounts, its people, each one's last word in it. */
    async function apply(page: ChangesPage, port: Port, leaseId: string): Promise<number> {
        const standings = page.projects.flatMap(({ project, incarnation, standing }) => (standing === 'gone' ? [] : [{ project, incarnation, standing }]));
        const moved = await writeStandings(db, leaseId, standings);
        if (moved === null) throw new PortLost();
        let applied = moved.suspended + moved.readOnly + moved.activated;
        for (const { project, incarnation, standing } of page.projects) {
            if (standing !== 'gone') continue;
            await port.hold();
            if (await deleteProjectGone(db, project, incarnation, now())) applied += 1;
        }
        // A subject no row can hold names no one the core knows, and would fail the whole page at every reading.
        const people = page.projects.flatMap(({ project, incarnation, standing, owner, leavers = [] }) => (standing === 'gone' ? [] : [{
            project, incarnation, owner: owner != null && storableSubject(owner) ? owner : null,
            leavers: leavers.filter((leaver) => storableSubject(leaver.subject)).map((leaver) => ({ subject: leaver.subject, leftAt: leaver.left_at })),
        }]));
        for (const { subject, ...due } of await readFollowsDue(db, people)) {
            await port.hold();
            const followed = await store.forSubject(subject, 'revoke', (tx) => tx.followAccount({ ...due, leaseId, at: now() }));
            if (followed === null) throw new PortLost();
            if (followed.owner || followed.grant || followed.memberships > 0) applied += 1;
        }
        for (const [subject, state] of new Map(page.people.map((person) => [person.subject, person.state]))) {
            await port.hold();
            if (state === 'barred') await subjects.barSubject(subject, ACCOUNTS_ACTOR);
            else await subjects.readmitSubject(subject);
            applied += 1;
        }
        return applied;
    }

    /** Every page there is since the cursor, or the whole state from an empty one where the service knows the cursor no more. */
    async function readChanges(port: Port, leaseId: string): Promise<number> {
        let applied = 0;
        let begunAgain = false;
        for (;;) {
            const page = await client.changes(port.cursor, ending.signal);
            if (page === null) {
                port.cursor = '';
                await port.hold();
                // Once a pass: a service that forgets every cursor it gives is asked again at the next time, not without end.
                if (begunAgain) return applied;
                begunAgain = true;
                continue;
            }
            applied += await apply(page, port, leaseId);
            port.cursor = page.cursor;
            await port.hold();
            if (!page.more) return applied;
        }
    }

    /** A round of counts that began at `at`: every live project, and every one gone since `since`. One page at least, so that the service knows the core counts. */
    async function tellCounts(port: Port, at: number, since: number | null): Promise<number> {
        let told = 0;
        let project: string | null = '';
        let line: string | null = null;
        let gonesLeft = true;
        do {
            const projects: ProjectCounts[] = [];
            while (project !== null && projects.length + COUNTED_AT_ONCE <= ACCOUNTS_PAGE) {
                const page: ProjectCounts[] = await readProjectCounts(db, project, COUNTED_AT_ONCE);
                projects.push(...page);
                project = page.length < COUNTED_AT_ONCE ? null : page.at(-1)!.project;
                await port.hold();
            }
            const gone: ProjectGone[] = gonesLeft ? await readProjectsGone(db, since, line, ACCOUNTS_PAGE) : [];
            gonesLeft = gone.length === ACCOUNTS_PAGE;
            line = gone.at(-1)?.line ?? line;
            await client.counts({ at: new Date(at), projects, gone: gone.map((each) => ({ project: each.project, incarnation: each.incarnation })) }, ending.signal);
            told += 1;
            await port.hold();
        } while (project !== null || gonesLeft);
        return told;
    }

    /** What `work` came to, or null where the service did not answer as the contract says: one line, tried again after `pauseMs`. */
    async function answered(call: 'changes' | 'counts', pauseMs: number, work: () => Promise<number>): Promise<number | null> {
        try {
            return await work();
        } catch (error) {
            if (!(error instanceof AccountsUnavailable)) throw error;
            options.logger?.process('WARNING', 'accounts_unanswered', { call, reason: error.reason, ...(error.status === null ? {} : { status: error.status }), pauseMs });
            return null;
        }
    }

    async function passOnce(closed: () => boolean): Promise<number> {
        const began = now();
        const claim = closed() ? null : await claimAccountPort(db, began, ACCOUNT_LEASE_MS);
        if (claim === null) return 0;
        const { leaseId } = claim;
        const port: Port = {
            cursor: claim.cursor,
            async hold() {
                if (!(await keepAccountCursor(db, leaseId, port.cursor, now(), ACCOUNT_LEASE_MS))) throw new PortLost();
                // The runner's end is taken between two pieces, never inside one.
                ending.signal.throwIfAborted();
            },
        };
        let done = 0;
        let next: Parameters<typeof releaseAccountPort>[2] = {};
        try {
            if (claim.changesDue) {
                done += await answered('changes', CHANGES_EVERY_MS, () => readChanges(port, leaseId)) ?? 0;
                next = { changesDueAt: began + CHANGES_EVERY_MS };
            }
            if (claim.countsDue) {
                const at = now();
                const told = await answered('counts', COUNTS_AGAIN_MS, () => tellCounts(port, at, claim.countedAt));
                next = told === null ? { ...next, countsDueAt: at + COUNTS_AGAIN_MS } : { ...next, countsDueAt: at + COUNTS_EVERY_MS, countedAt: at };
                done += told ?? 0;
            }
        } catch (error) {
            if (error instanceof PortLost) return done;
            // Let go with what it did not end still due, for this worker or another; where the database is what failed, the lease's end does it.
            await releaseAccountPort(db, leaseId, next).catch(() => false);
            if (closed()) return done;
            throw error;
        }
        await releaseAccountPort(db, leaseId, next);
        return done;
    }

    return createSchedule({
        database, now, timer: options.timer, pause: ERASURE_PAUSE_MS, passOnce, nextDue: () => nextAccountPortDue(db),
        onClose: () => { ending.abort(); },
        failed: (error, failedPasses, pauseMs) => options.logger?.process('WARNING', 'work_pass_failed', { work: 'accounts', ...failureFields(errorNameOf(error), failureCode(error)), failedPasses, pauseMs }),
    });
}
