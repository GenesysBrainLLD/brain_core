// The record of a person's erasure as its runner takes it (services/core/src/worker/erasureRunner.ts), in Postgres: claimed under a lease,
// of a project's erasures whose rows and identities are not taken yet the oldest alone, so that two run those steps one after the other; each
// step's end written under that lease in the transaction of what it did, or right after a step of no transaction, so that a step stopped is
// run again until the record says it is done; an attempt that fails let go with its code and a pause; the last step clearing whatever names her.

import { sql, type SQL } from 'drizzle-orm';
import type { Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { PERSON_ERASURE_STEPS, type PERSON_ERASURE_FAILURES } from '../schema/person-erasures.ts';
import { instant } from './administration.ts';
import type { ErasureRecipient } from './identityClasses.ts';
import { stepsBefore } from './erasureInventory.ts';
import { erasureRows as rowsOf } from './personErasures.ts';
import { upkeepAsk, upkeepOwed, type UpkeepAsked } from './upkeep.ts';

/** The lease a runner holds an erasure under, which every write of its steps names. */
export type ErasureLease = { readonly projectId: string; readonly erasureId: string; readonly leaseId: string };

/** An erasure as its runner took it: its record whole, as a step reads it. */
export type ClaimedErasure = ErasureLease & {
    readonly generation: number;
    /** The identity the proposal was asked of and the ids confirmed; none for an erasure by her account alone. */
    readonly identity: string | null;
    readonly identities: readonly string[] | null;
    /** Her account, whose writings it takes; none for an erasure by her identities alone. */
    readonly account: string | null;
    /** When her account was closed, epoch milliseconds, and the logout epoch that raised, none where a live project gives her a right; none before its step. */
    readonly closed: AccountClosed | null;
    readonly handles: { readonly tags: readonly string[]; readonly erasureKeys: readonly string[]; readonly pieceKeys: readonly string[]; readonly names: number } | null;
    readonly report: Readonly<Record<string, unknown>> | null;
    /** Where the step in hand stands, as the attempt before left it, and where a reading of the texts found her (erasureReading.ts). */
    readonly progress: unknown;
    readonly found: unknown;
    readonly step: number;
    readonly attempts: number;
};

/** An account's closing as its erasure keeps it (accountErasure.ts, closeAccount). */
export type AccountClosed = { readonly at: number; readonly epoch: number | null };

/** A step's write found no record under its lease at the step it ends: the lease was taken over, and the step writes nothing. */
export class ErasureLeaseLost extends Error {
    constructor() {
        super('the erasure\'s lease no longer holds it');
        this.name = 'ErasureLeaseLost';
    }
}

/** Whether the erasure `x`, no runner's, is put off for a name of hers with no sealed canonical left: it touched no row, and what it waits for may never come. */
const putOffForAName = (x: 'e' | 'o'): string => `(${x}.last_failure IS NOT DISTINCT FROM 'handles_missing' AND ${x}.lease_id IS NULL)`;

/**
 * Whether the erasure `e` waits for an older one of its project while neither has taken her rows and her identities, since two would rewrite the
 * same rows and classes at once; one put off for a name (putOffForAName) goes after every other, and of two so put off the first a claim takes holds
 * the other, its lease committed or not. Past that step, as one by account alone is from its start, it waits for none and holds none.
 */
const WAITS_FOR_AN_OLDER: SQL = sql.raw(`(e.step <= ${stepsBefore('registry')} AND EXISTS (SELECT 1 FROM core.person_erasures o WHERE o.project_id = e.project_id
                AND o.finished_at IS NULL AND o.step <= ${stepsBefore('registry')}
                AND CASE WHEN ${putOffForAName('o')} THEN ${putOffForAName('e')} AND (o.available_at, o.confirmed_at, o.erasure_id) < (e.available_at, e.confirmed_at, e.erasure_id)
                    ELSE ${putOffForAName('e')} OR (o.confirmed_at, o.erasure_id) < (e.confirmed_at, e.erasure_id) END))`);

type ClaimedRow = Omit<ClaimedErasure, 'closed'> & { readonly closedAt: string | null; readonly closedEpoch: string | null };

/**
 * The next erasure a runner may take at `at`, under a new lease `leaseId` that ends `leaseMs` later, its attempt counted: one not ended,
 * available, no lease holding it, that waits for no older one of its project (WAITS_FOR_AN_OLDER); none, null.
 */
export async function claimPersonErasure(db: Executor, at: number, leaseId: string, leaseMs: number): Promise<ClaimedErasure | null> {
    const [row] = await rowsOf<ClaimedRow>(db, sql`UPDATE core.person_erasures AS t
    SET lease_id = ${leaseId}::pg_catalog.uuid, lease_expires_at = ${instant(at + leaseMs)}, attempts = t.attempts + 1
    WHERE (t.project_id, t.erasure_id) = (
        SELECT e.project_id, e.erasure_id FROM core.person_erasures e
        WHERE e.finished_at IS NULL AND e.available_at <= ${instant(at)} AND (e.lease_expires_at IS NULL OR e.lease_expires_at <= ${instant(at)})
            AND NOT ${WAITS_FOR_AN_OLDER}
        ORDER BY e.available_at, e.confirmed_at, e.erasure_id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING t.project_id AS "projectId", t.erasure_id AS "erasureId", t.lease_id AS "leaseId", t.generation::pg_catalog.int4 AS generation, t.identity,
        t.identities, t.handles, t.report, t.progress, t.found, t.step::pg_catalog.int4 AS step, t.attempts, t.account, t.account_closed_at::pg_catalog.text AS "closedAt",
        t.account_epoch::pg_catalog.text AS "closedEpoch"`);
    if (row === undefined) return null;
    const { closedAt, closedEpoch, ...taken } = row;
    return { ...taken, closed: closedAt === null ? null : { at: Date.parse(closedAt), epoch: closedEpoch === null ? null : Number(closedEpoch) } };
}

/**
 * When the next erasure not ended may be taken, its availability or its lease's end, of those that wait for no older one, as the claim
 * takes them: one that waits is due when its older one is; null where none waits.
 */
export async function nextPersonErasureDue(db: Executor): Promise<number | null> {
    const [row] = await rowsOf<{ due: string | null }>(db, sql`SELECT pg_catalog.min(GREATEST(e.available_at, COALESCE(e.lease_expires_at, e.available_at)))::pg_catalog.text AS due
        FROM core.person_erasures e WHERE e.finished_at IS NULL AND NOT ${WAITS_FOR_AN_OLDER}`);
    return row?.due == null ? null : Date.parse(row.due);
}

/**
 * What a step keeps on its record: her handles; the stores' report, with the upkeep it asks, whose asks of Spaces it keeps, where the reading of the texts
 * that follows it starts, and its change rows' rewrite, which its statement carries (storeErasure.ts, changesErased); or the generation published without her.
 */
type ErasureStepKept = { readonly handles?: unknown; readonly published?: undefined; readonly report?: undefined; readonly upkeep?: undefined; readonly progress?: undefined;
        readonly changes?: undefined }
    | { readonly handles?: undefined; readonly published?: undefined; readonly report: object; readonly upkeep: UpkeepAsked; readonly progress: unknown;
        readonly changes: SQL | null }
    | { readonly handles?: undefined; readonly published: number; readonly recipients: readonly ErasureRecipient[]; readonly report?: undefined; readonly upkeep?: undefined;
        readonly progress?: undefined; readonly changes?: undefined };

/**
 * The erasure `lease` holds moved from the step `from` to `to`, the steps to it written done, with what they keep, in the transaction or on the client
 * given, the step before cleared, and in the same statement the upkeep they ask, told at its commit (upkeep.ts); its report keeps the Spaces' asks as
 * `spacesAsked` (recordSpacesUpkept) and the generation as `published`, the record her recipients. ErasureLeaseLost where its lease holds it not at `from`.
 */
export async function recordErasureStep(db: Executor | Transaction, lease: ErasureLease, from: number, to: number, keep: ErasureStepKept = {}): Promise<void> {
    const ask = keep.upkeep === undefined ? null : upkeepAsk(keep.upkeep);
    const added = ask !== null ? sql` || pg_catalog.jsonb_build_object('spacesAsked', ${ask.spaces})`
        : keep.published === undefined ? sql`` : sql` || pg_catalog.jsonb_build_object('published', ${keep.published}::pg_catalog.int8)`;
    // The upkeep's ask and the change rows' rewrite, each a common table expression of the step's statement, whichever it carries.
    const ctes = [...(ask === null ? [] : [ask.cte]), ...(keep.changes === undefined || keep.changes === null ? [] : [keep.changes])];
    const rows = await rowsOf<{ step: number }>(db, sql`${ctes.length === 0 ? sql`` : sql`WITH ${sql.join(ctes, sql`, `)}`}
UPDATE core.person_erasures SET step = ${to}::pg_catalog.int2, last_failure = NULL,
        progress = ${keep.progress === undefined ? null : JSON.stringify(keep.progress)}::pg_catalog.jsonb, found = NULL,
        handles = COALESCE(${keep.handles === undefined ? null : JSON.stringify(keep.handles)}::pg_catalog.jsonb, handles),
        report = COALESCE(${keep.report === undefined ? null : JSON.stringify(keep.report)}::pg_catalog.jsonb, report)${added},
        recipients = COALESCE(${'recipients' in keep && keep.recipients !== undefined ? JSON.stringify(keep.recipients) : null}::pg_catalog.jsonb, recipients)
    WHERE project_id = ${lease.projectId} AND erasure_id = ${lease.erasureId} AND lease_id = ${lease.leaseId}::pg_catalog.uuid AND step = ${from}::pg_catalog.int2
    RETURNING step ${ask === null ? sql`` : sql`, ${ask.told} AS told`}`);
    if (rows.length !== 1) throw new ErasureLeaseLost();
}

/** The erasure `lease` holds written as its record's `set` says, where its lease holds it at `step`; ErasureLeaseLost where it holds it there no more. */
async function heldAt(db: Executor, lease: ErasureLease, step: number, set: SQL): Promise<void> {
    const rows = await rowsOf<{ step: number }>(db, sql`UPDATE core.person_erasures SET ${set}
    WHERE project_id = ${lease.projectId} AND erasure_id = ${lease.erasureId} AND lease_id = ${lease.leaseId}::pg_catalog.uuid AND step = ${step}::pg_catalog.int2 RETURNING step`);
    if (rows.length !== 1) throw new ErasureLeaseLost();
}

/** Its lease held to `until`, its work between two parts of a step longer than one lease: no other runner takes it meanwhile. */
export const renewErasure = (db: Executor, lease: ErasureLease, step: number, until: number): Promise<void> => heldAt(db, lease, step, sql`lease_expires_at = ${instant(until)}`);

/**
 * Its record held by the transaction `tx` from its first statement, its lease with it: no other runner takes it while `tx` lives, however long, since
 * a claim passes over a row held, and a runner whose lease was taken over learns it before it writes a row.
 */
export const holdErasure = (tx: Transaction, lease: ErasureLease, step: number, until: number): Promise<void> => renewErasure(tx, lease, step, until);

/** Where its step in hand stands kept, with its lease held to `until`, in the transaction or on the client given; and what its reading found, where it found more. */
export const keepProgress = (db: Executor | Transaction, lease: ErasureLease, step: number, progress: unknown, until: number, found?: unknown): Promise<void> => heldAt(db, lease, step,
    sql`progress = ${JSON.stringify(progress)}::pg_catalog.jsonb, lease_expires_at = ${instant(until)}${found === undefined ? sql`` : sql`, found = ${JSON.stringify(found)}::pg_catalog.jsonb`}`);

/**
 * The step of the Spaces written done under `lease`, in one statement, once the upkeep served each ask of a Space its stores' step made, as
 * its report keeps them (upkeepOwed) -- an ask made since, of any other transaction, is none of its own --: false where one waits, nothing
 * written; ErasureLeaseLost where its lease does not hold it at that step.
 */
export async function recordSpacesUpkept(db: Executor, lease: ErasureLease): Promise<boolean> {
    const before = stepsBefore('lexicons');
    const [row] = await rowsOf<{ pending: boolean; done: number }>(db, sql`WITH pending AS (SELECT ${upkeepOwed(sql`e.report -> 'spacesAsked'`)} AS held
    FROM core.person_erasures e WHERE e.project_id = ${lease.projectId} AND e.erasure_id = ${lease.erasureId}),
done AS (UPDATE core.person_erasures SET step = ${before + 1}::pg_catalog.int2, last_failure = NULL
    WHERE project_id = ${lease.projectId} AND erasure_id = ${lease.erasureId} AND lease_id = ${lease.leaseId}::pg_catalog.uuid AND step = ${before}::pg_catalog.int2
        AND NOT (SELECT p.held FROM pending p)
    RETURNING step)
SELECT (SELECT p.held FROM pending p) AS pending, (SELECT pg_catalog.count(*) FROM done)::pg_catalog.int4 AS done`);
    if (row?.pending === true) return false;
    if (row?.done !== 1) throw new ErasureLeaseLost();
    return true;
}

/** The account of the erasure `lease` holds written closed at `closed` (accountErasure.ts, closeAccount); ErasureLeaseLost where its lease holds it no more at its account's step. */
export const recordAccountClosed = (db: Executor, lease: ErasureLease, closed: AccountClosed): Promise<void> => heldAt(db, lease, stepsBefore('account'),
    sql`account_closed_at = ${instant(closed.at)}, account_epoch = ${closed.epoch}::pg_catalog.int8`);

/**
 * A part of her account's rows written taken, last in its transaction: the documents it deleted counted, and the lease held to `until`, since an
 * account's parts may outlast one lease; ErasureLeaseLost where it holds the erasure no more, so that the part goes back with it.
 */
export const recordAccountPart = (tx: Transaction, lease: ErasureLease, documents: number, until: number): Promise<void> => heldAt(tx, lease, stepsBefore('account'),
    sql`account_documents = account_documents + ${documents}::pg_catalog.int4, lease_expires_at = ${instant(until)}`);

/**
 * The erasure's last step: its record cleared of whatever names her -- her identity, the ids, her account, the request's digest of them, her handles, the report --,
 * what it came to kept in counts. Its rewriting and her account's rows were each counted among the deletions of the project's texts as they were taken
 * (storeErasure.ts, erasePersonRows; writerRows.ts): it takes none.
 */
export async function endPersonErasure(db: Executor, lease: ErasureLease, at: number, outcome: Readonly<Record<string, unknown>>): Promise<void> {
    const rows = await rowsOf<{ step: number }>(db, sql`UPDATE core.person_erasures SET step = ${PERSON_ERASURE_STEPS}::pg_catalog.int2, finished_at = ${instant(at)},
        identity = NULL, identities = NULL, account = NULL, account_closed_at = NULL, account_epoch = NULL, request_fingerprint = NULL, handles = NULL, report = NULL, progress = NULL, found = NULL,
        outcome = ${JSON.stringify(outcome)}::pg_catalog.jsonb || CASE WHEN account IS NULL THEN '{}'::pg_catalog.jsonb ELSE pg_catalog.jsonb_build_object('accountDocuments', account_documents) END,
        lease_id = NULL, lease_expires_at = NULL, last_failure = NULL
    WHERE project_id = ${lease.projectId} AND erasure_id = ${lease.erasureId} AND lease_id = ${lease.leaseId}::pg_catalog.uuid
        AND step = ${PERSON_ERASURE_STEPS - 1}::pg_catalog.int2
    RETURNING step`);
    if (rows.length !== 1) throw new ErasureLeaseLost();
}

/** An attempt that failed by `failure`, its erasure let go under its lease and available again at `availableAt`; none where the lease no longer holds it. */
export async function releasePersonErasure(db: Executor, lease: ErasureLease, failure: typeof PERSON_ERASURE_FAILURES[number], availableAt: number): Promise<void> {
    await rowsOf(db, sql`UPDATE core.person_erasures SET lease_id = NULL, lease_expires_at = NULL, last_failure = ${failure}, available_at = ${instant(availableAt)}
    WHERE project_id = ${lease.projectId} AND erasure_id = ${lease.erasureId} AND lease_id = ${lease.leaseId}::pg_catalog.uuid RETURNING step`);
}

/**
 * The erasure `lease` holds sent back to the stores' step from the one in hand, `step`: a reading of the texts that found her, what it found kept for
 * that step; or her identities', whose rows a writer older than its mark left meanwhile. Its report kept, which what that step takes then is added to;
 * ErasureLeaseLost where it no longer holds it there.
 */
export const rewindPersonErasure = (db: Executor, lease: ErasureLease, step: number): Promise<void> => heldAt(db, lease, step, sql`step = ${stepsBefore('stores')}::pg_catalog.int2`);
