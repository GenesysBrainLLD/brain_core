// The Postgres error under whatever wrapped it -- the driver's error, and Drizzle's around it --
// for a repository that reduces a failure to what may be logged, and the transaction tried again where Postgres asks it, or where the
// rebuild of an index refused a write of it (packages/db, conflictOfARebuild).

import { conflictOfARebuild, ruleNamed, type Database, type Transaction } from '../../../../packages/db/src/index.ts';

type DriverError = { code?: unknown; constraint_name?: unknown; cause?: unknown };

/** An error and the causes under it, as deep as the wrappers here nest them: four errors at most. */
export function* errorChain(error: unknown): Generator<DriverError> {
    for (let e = error as DriverError | undefined, depth = 0; e && depth < 4; e = e.cause as DriverError | undefined, depth++) yield e;
}

/**
 * The failure's code: the first of the chain's that is a string -- a SQLSTATE, or the driver's own for a connection lost, closed or
 * ended under the statement (CONNECTION_CLOSED, ...), which a retry may answer --; null for none.
 */
export function failureCode(error: unknown): string | null {
    for (const e of errorChain(error)) if (typeof e.code === 'string') return e.code;
    return null;
}

/** The SQLSTATE and, when Postgres names one, the constraint, by the schema's own name while its index is rebuilt (ruleNamed); null when the failure is not Postgres'. */
export function postgresError(error: unknown): { code: string; constraint: string | null } | null {
    for (const e of errorChain(error)) {
        if (typeof e.code === 'string' && /^[0-9A-Z]{5}$/.test(e.code)) {
            return { code: e.code, constraint: typeof e.constraint_name === 'string' ? ruleNamed(e.constraint_name) : null };
        }
    }
    return null;
}

/** serialization_failure and deadlock_detected: the failures Postgres asks a client to try a transaction again for. */
const ASKED_AGAIN: ReadonlySet<string> = new Set(['40001', '40P01']);

/** Whether a transaction `error` ended is tried again: Postgres asks it (ASKED_AGAIN), or an index being rebuilt refused a write of it that the index alone takes. */
export function triedAgain(error: unknown): boolean {
    return ASKED_AGAIN.has(failureCode(error) ?? '') || conflictOfARebuild(error);
}

/**
 * A transaction's attempts where it is tried again (triedAgain): each next one reads a snapshot of its own after the deadlock's
 * break (deadlock_timeout), so that a third ended so meets a contention a fourth would meet too; past it, its caller answers a failure
 * a later try may clear -- a request's 503, a worker's step put off for its pause --, rather than hold its connection.
 */
export const ATTEMPTS = 3;

/** `work` in a transaction of its own, tried again where Postgres broke a deadlock, refused a serialization or rebuilt an index of it (triedAgain), up to ATTEMPTS. */
export async function inTransaction<T>(db: Database, work: (tx: Transaction) => Promise<T>): Promise<T> {
    for (let attempt = 1; ; attempt += 1) {
        try {
            return await db.transaction(work);
        } catch (error) {
            if (attempt >= ATTEMPTS || !triedAgain(error)) throw error;
        }
    }
}

/** What put a worker's piece of work off, by the SQLSTATE that ended it: a lock found held (55P03), a statement past its bound (57014), another. */
export function putOffBy(code: string | null | undefined): 'lock_held' | 'statement_bound' | 'statement' {
    return code === '55P03' ? 'lock_held' : code === '57014' ? 'statement_bound' : 'statement';
}
