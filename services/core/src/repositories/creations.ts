// The creation of a project and of a Space, as Postgres holds it: the row and the wrap the masker minted for it, in ONE transaction at
// READ COMMITTED, the level the product's client names in its BEGIN -- the project with its workspace's root, or the Space with its first
// epoch key, written by the core's one minting (enclaveWraps.ts) --, and the reads of a creation by its operation. Data access only: the
// route decides (services/core/src/http/creationRoutes.ts), the masker mints (packages/masker-wire, keys.mint).
// THE WRITE IS CONDITIONED ON WHO ASKS, in its statement: a project on a live session of the administrator's use bound to the proof's key,
// its subject the owner, its account written beside it; a Space on the administrator of the live project (administration.ts, the one copy).
// THE OPERATION IS HELD IN THE ROW IT MADE: its creator and the SHA-256 of its key and of its request, unique on the first two, so that two
// creations of one operation write one row, the loser's wrap never stored; and in a receipt written with the row (core.creation_receipts),
// which the row's deletion leaves: the key makes nothing again. Its reads carry the caller again, which the route answers first. The
// writes are SQL text, the conditions subqueries; any failure but a counter minted already is a COMMIT the route reads again.


import { and, eq, exists, isNull, notExists, sql, type SQL } from 'drizzle-orm';
import type { Database, Executor, Transaction } from '../../../../packages/db/src/index.ts';
import { clusters, enclaveWraps, projects } from '../schema/index.ts';
import type { AdministrationCaller, Session, SessionProof, SessionRefusal } from '../session/ports.ts';
import { administrationCallerOf, administrationCallerParts, administratorOf } from './administration.ts';
import { liveSession, liveSessionOfUse, underAnotherKey } from './authenticationSessions.ts';
import { grantsShown } from './discovery.ts';
import { insertEpochWrap, insertRootWrap } from './enclaveWraps.ts';
import { errorChain, failureCode, triedAgain } from './postgresError.ts';
import { type MaskingProfile } from '../../../../packages/masker-wire/src/index.ts';
import { profileOf } from './maskingProfile.ts';
import { heldForSpace, lockedForPartitions, othersGone } from './spaceReservation.ts';

/** A creation's statement failed, reduced to a code: the first a cause under the failure carries, else none. */
export class CreationFailure extends Error {
    readonly code: string | null;
    constructor(code: string | null) {
        super(`a creation's statement failed${code === null ? '' : `: ${code}`}`);
        this.name = 'CreationFailure';
        this.code = code;
    }
}

/** The statement's rows, or its failure as a CreationFailure, its parameters left behind. */
async function orFailure<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        for (const e of errorChain(error)) {
            if (typeof e.code === 'string') throw new CreationFailure(e.code);
        }
        throw new CreationFailure(null);
    }
}

/** The operation a creation is: the SHA-256 of its Idempotency-Key, and of its request. */
export type CreationOperation = { readonly keyDigest: string; readonly fingerprint: string };

/** What the masker minted for a creation, as the core stores it: the kid that seals it and its 60 bytes. */
export type MintedWrap = { readonly keyId: string; readonly ciphertext: Uint8Array };

/** What a creation's write came to: the row made, at its instant; the operation found another's row; or the caller held no longer. */
export type Written = { readonly kind: 'created'; readonly createdAt: Date } | { readonly kind: 'operation_taken' } | { readonly kind: 'not_admitted' };

type WriteRow = { readonly admitted: boolean; readonly made: string | null; readonly created_at: string | Date | null };

function writtenOf(row: WriteRow | undefined): Written {
    if (row === undefined || !row.admitted) return { kind: 'not_admitted' };
    if (row.made === null || row.created_at === null) return { kind: 'operation_taken' };
    return { kind: 'created', createdAt: new Date(row.created_at) };
}

/**
 * The project `projectId`, named `name`, made by the subject of the administrator's session `proof` names, its owner, with its account
 * and with the workspace's root `root` -- in the transaction `tx`, which the caller opens and commits. The root is written only once
 * the project is: an operation found another's, or a caller held no longer, writes no wrap.
 */
export async function writeProject(tx: Transaction, input: { readonly proof: SessionProof; readonly projectId: string; readonly name: string; readonly operation: CreationOperation; readonly root: MintedWrap }): Promise<Written> {
    const admin = liveSessionOfUse(tx, input.proof, 'admin');
    const [row] = await orFailure(tx.execute<WriteRow>(sql`WITH admin AS ${admin},
account AS (
    INSERT INTO core.users (subject) SELECT admin.subject FROM admin ON CONFLICT (subject) DO NOTHING
),
made AS (
    INSERT INTO core.projects (project_id, owner_id, project_name, created_by, creation_key_digest, creation_fingerprint)
    SELECT ${input.projectId}, admin.subject, ${input.name}, admin.subject, ${input.operation.keyDigest}, ${input.operation.fingerprint} FROM admin
    WHERE NOT ${receipted('project', sql`admin.subject`, input.operation.keyDigest)}
    ON CONFLICT (created_by, creation_key_digest) WHERE creation_key_digest IS NOT NULL DO NOTHING
    RETURNING project_id, created_at
),
${keptAt('project', input.operation.keyDigest)}
SELECT EXISTS (SELECT 1 FROM admin) AS admitted, (SELECT made.project_id FROM made) AS made, (SELECT made.created_at FROM made) AS created_at`));
    const written = writtenOf(row);
    if (written.kind === 'created') await insertRootWrap(tx, { projectId: input.projectId, generation: 0, keyId: input.root.keyId, ciphertext: input.root.ciphertext });
    return written;
}

/** What a Space is made with: who makes it, where, its name and its operation, and its first epoch key. */
export type SpaceMade = {
    readonly proof: SessionProof; readonly projectId: string; readonly spaceId: string; readonly name: string; readonly description: string | null;
    readonly operation: CreationOperation; readonly epochKey: MintedWrap;
};

/** The SQLSTATE of a lock refused: past the wait for it. */
const LOCK_REFUSED = '55P03';

/**
 * How long a Space's making, its Space written, waits at first for a transaction that holds a table it is to lock, everyone who comes after waiting behind it: longer than most searches and stages
 * hold one, and half of what Postgres waits before it ends one of a deadlock (deadlock_timeout), so that of two that wait for each other it is the making that lets go.
 */
const FIRST_WAIT_MS = 500;

/** How long it waits once those who had it refused are gone (othersGone), everyone who comes after behind it again: whoever is there by then may be as long as they were. */
const LOCK_WAIT_MS = 2_000;

/**
 * How many makings of this process wait in the upkeep's line at once, each on a connection of the pool: the first, and the one that is there already as the first is let in, so that the next
 * takes its place while that one is made and the line is never left empty. The others wait on none, so that however many Spaces are asked for no other request waits for a connection.
 */
const IN_LINE = 2;

/** The places in line that are taken, and those who wait for one, in the order they came. */
let taken = 0;
const behind: Array<() => void> = [];

/** A place in line, waited for `waitMs` at most, past which this refuses as a lock does; what it returns gives the place up, once, to the one who came first. */
async function placeInLine(waitMs: number): Promise<() => void> {
    if (taken < IN_LINE) taken += 1;
    else {
        await new Promise<void>((resolve, reject) => {
            const given = (): void => { clearTimeout(timer); resolve(); };
            const timer = setTimeout(() => { behind.splice(behind.indexOf(given), 1); reject(new CreationFailure(LOCK_REFUSED)); }, waitMs);
            behind.push(given);
        });
    }
    let mine = true;
    return () => {
        if (!mine) return;
        mine = false;
        const next = behind.shift();
        if (next === undefined) taken -= 1;
        else next();
    };
}

/**
 * The Space of writeSpace in a transaction of its own, which first holds the tables that its commit locks (spaceReservation.ts), and so waits for what the upkeep is doing there for the
 * milliseconds that `timeLeft` says its request still has, nobody behind it; an operation that `subject`, who asks it, asks again, its receipt kept, has nothing to write and waits for
 * nothing. Tried again while that time lasts where somebody at those tables had it refused one, and as any transaction is (triedAgain): at once, so that it is back in line before the upkeep
 * looks (afterSpaces), and there it waits for whoever it found.
 */
export async function makeSpace(db: Database, made: SpaceMade, subject: string, timeLeft: () => number): Promise<Written> {
    const [asked] = await orFailure(db.execute<{ readonly again: boolean }>(sql`SELECT ${receipted('space', subject, made.operation.keyDigest)} AS "again"`));
    if (asked?.again === true) return { kind: 'operation_taken' };
    for (let refused = false; ; refused = true) {
        const letIn = await placeInLine(timeLeft());
        try {
            return await db.transaction(async (tx) => {
                await heldForSpace(tx, timeLeft);
                letIn();
                if (refused && !await othersGone(tx, timeLeft)) throw new CreationFailure(LOCK_REFUSED);
                return writeSpace(tx, made, Math.min(refused ? LOCK_WAIT_MS : FIRST_WAIT_MS, timeLeft()));
            });
        } catch (error) {
            if (!(failureCode(error) === LOCK_REFUSED || triedAgain(error)) || timeLeft() <= 0) throw error;
        } finally {
            letIn();
        }
    }
}

/**
 * The Space `spaceId` of the project `projectId`, made by the administrator of the live project the session `proof` names, with its
 * first epoch key `epochKey`, epoch 0 -- in the transaction `tx`, which the caller opens and commits. The key's wrap is written only
 * once the Space is, and last it locks the tables that its commit is to. A lock that it or its commit waits for past `waitMs` refuses it.
 */
export async function writeSpace(tx: Transaction, input: SpaceMade, waitMs: number): Promise<Written> {
    const admin = administratorOf(tx, input.proof, input.projectId);
    const [row] = await orFailure(tx.execute<WriteRow>(sql`WITH admin AS ${admin},
made AS (
    INSERT INTO core.clusters (project_id, cluster_id, cluster_name, description, created_by, creation_key_digest, creation_fingerprint)
    SELECT ${input.projectId}, ${input.spaceId}, ${input.name}, ${input.description}, admin.subject, ${input.operation.keyDigest}, ${input.operation.fingerprint} FROM admin
    WHERE NOT ${receipted('space', sql`admin.subject`, input.operation.keyDigest)}
    ON CONFLICT (created_by, creation_key_digest) WHERE creation_key_digest IS NOT NULL DO NOTHING
    RETURNING cluster_id, created_at
),
${keptAt('space', input.operation.keyDigest)}
SELECT EXISTS (SELECT 1 FROM admin) AS admitted, (SELECT made.cluster_id FROM made) AS made, (SELECT made.created_at FROM made) AS created_at,
    pg_catalog.set_config('lock_timeout', ${String(Math.max(1, Math.floor(waitMs)))}, true) AS waits`));
    const written = writtenOf(row);
    if (written.kind === 'created') {
        await insertEpochWrap(tx, { projectId: input.projectId, clusterId: input.spaceId, epoch: 0, keyId: input.epochKey.keyId, ciphertext: input.epochKey.ciphertext });
        await lockedForPartitions(tx);
    }
    return written;
}

/** A project a creation made, as its operation's read finds it: what the answer says of it, its request's digest, and whether its root is there. */
export type ProjectCreated = {
    readonly projectId: string;
    readonly name: string;
    readonly status: string;
    readonly ownerId: string;
    readonly createdAt: Date;
    /** The holders of a live grant in it, by their subject: who administers it besides the owner. */
    readonly grants: readonly string[];
    /** Its records' switch (core.projects.record_extraction). */
    readonly recordExtraction: boolean;
    /** Its masking profile (core.projects.masking_off, masking_version). */
    readonly masking: MaskingProfile;
    readonly fingerprint: string;
    readonly rootWrapped: boolean;
    /** Whether it is deleted, its tombstone stamped: a creation asked again under its key is answered 422, the key making it no more. */
    readonly gone: boolean;
};

/**
 * What a creation's operation read again finds: its caller, as the route's first read reads it, and the row the operation names, or none;
 * and whether a receipt keeps the operation, which the key makes no more where the worker has deleted its row.
 */
export type CreationReadAgain<C, T> = { readonly caller: C; readonly found: T | null; readonly receipted: boolean };

/**
 * The receipt of the creation `made` wrote, as a CTE `kept` beside it: its key kept from its creation, so that a creation asked again while
 * the worker's deletion of the row commits reads it on any snapshot, never only once that deletion has committed.
 */
const keptAt = (kind: 'project' | 'space', keyDigest: string): SQL => sql`kept AS (
    INSERT INTO core.creation_receipts (made, created_by, creation_key_digest)
    SELECT ${kind}, admin.subject, ${keyDigest} FROM made, admin
    ON CONFLICT DO NOTHING
)`;

/**
 * Whether a receipt keeps the operation `keyDigest` of `subject` that made a `made`: a probe of its key, the one text a write's condition
 * and a read's column hold -- `subject` the write's admitted caller, `admin.subject`, or the value a read binds.
 */
const receipted = (made: 'project' | 'space', subject: SQL | string, keyDigest: string): SQL => sql`EXISTS (SELECT 1 FROM core.creation_receipts r
    WHERE r.made = ${made} AND r.created_by = ${subject} AND r.creation_key_digest = ${keyDigest})`;

/** A project's creator as its operation's read finds it again: the session the proof names, live, bound to its key, by its use; or why none. */
export type CreationSession = { readonly use: Session['use'] } | SessionRefusal;

/**
 * The project the operation `keyDigest` of `subject` made, live or deleted (`gone`), its live grants, whether its root's wrap is stored,
 * and whether a receipt keeps its key; its caller, the session `proof` names with its use, or the probe that tells another key's proof
 * apart (authenticationSessions.ts, resolve). One statement, by the digest's unique indexes: the winner's read. No lock, no write.
 */
export async function readProjectCreation(db: Executor, proof: SessionProof, subject: string, keyDigest: string): Promise<CreationReadAgain<CreationSession, ProjectCreated>> {
    const session = liveSession(db, proof).as('live_session');
    const root = db.select({ one: sql`1` }).from(enclaveWraps)
        .where(and(eq(enclaveWraps.projectId, projects.projectId), eq(enclaveWraps.scope, ''), eq(enclaveWraps.counter, 0)));
    const [row] = await orFailure(db.select({
        sessionId: session.sessionId,
        use: session.use,
        anotherKey: underAnotherKey(db, proof, sql`${session.sessionId} IS NULL`),
        projectId: projects.projectId,
        name: projects.projectName,
        status: projects.status,
        ownerId: projects.ownerId,
        createdAt: projects.createdAt,
        grants: sql<string[]>`(${grantsShown(db)})`,
        recordExtraction: projects.recordExtraction,
        maskingVersion: projects.maskingVersion,
        maskingOff: projects.maskingOff,
        fingerprint: projects.creationFingerprint,
        rootWrapped: sql<boolean>`${exists(root)}`,
        gone: sql<boolean>`${projects.deletedAt} IS NOT NULL`,
        receipted: sql<boolean>`${receipted('project', subject, keyDigest)}`,
    }).from(sql`(SELECT 1) AS presented`).leftJoin(session, sql`true`)
        .leftJoin(projects, and(eq(projects.createdBy, subject), eq(projects.creationKeyDigest, keyDigest))));
    const caller: CreationSession = row === undefined || row.sessionId === null || row.use === null
        ? (row?.anotherKey === true ? 'client_proof_invalid' : 'no_live_session')
        : Object.freeze({ use: row.use as Session['use'] });
    const keyKept = row?.receipted === true;
    if (row === undefined || row.projectId === null || row.name === null || row.status === null || row.ownerId === null || row.createdAt === null || row.recordExtraction === null || row.fingerprint === null) {
        return { caller, found: null, receipted: keyKept };
    }
    return {
        caller,
        receipted: keyKept,
        found: Object.freeze({
            projectId: row.projectId, name: row.name, status: row.status, ownerId: row.ownerId, createdAt: row.createdAt, grants: Object.freeze([...row.grants]), recordExtraction: row.recordExtraction,
            masking: profileOf(row.maskingVersion === null ? null : [row.maskingVersion, row.maskingOff]), fingerprint: row.fingerprint, rootWrapped: row.rootWrapped, gone: row.gone,
        }),
    };
}

/** A Space a creation made, as its operation's read finds it. */
export type SpaceCreated = {
    readonly projectId: string;
    readonly spaceId: string;
    readonly name: string;
    readonly description: string | null;
    readonly createdAt: Date;
    readonly fingerprint: string;
    readonly epochKeyWrapped: boolean;
    /** Whether it is deleted, or its project is: a creation asked again under its key is answered 422, the key making it no more. */
    readonly gone: boolean;
};

/**
 * The Space the operation `keyDigest` of `subject` made, live or deleted (`gone`: its tombstone or its project's), whether its epoch key's
 * wrap is stored, and whether a receipt keeps its key; its caller, the session `proof` names and its facts in `projectId`, as the route's
 * first read reads it (administration.ts). One statement, by the digest's unique indexes: the winner's read. No lock, no write.
 */
export async function readSpaceCreation(db: Executor, proof: SessionProof, projectId: string, subject: string, keyDigest: string): Promise<CreationReadAgain<AdministrationCaller, SpaceCreated>> {
    const { session, columns } = administrationCallerParts(db, proof, projectId);
    const epochKey = db.select({ one: sql`1` }).from(enclaveWraps)
        .where(and(eq(enclaveWraps.projectId, clusters.projectId), eq(enclaveWraps.scope, clusters.clusterId), eq(enclaveWraps.counter, 0)));
    const liveProject = db.select({ one: sql`1` }).from(projects).where(and(eq(projects.projectId, clusters.projectId), isNull(projects.deletedAt)));
    const [row] = await orFailure(db.select({
        ...columns,
        spaceProjectId: clusters.projectId,
        spaceId: clusters.clusterId,
        name: clusters.clusterName,
        description: clusters.description,
        createdAt: clusters.createdAt,
        fingerprint: clusters.creationFingerprint,
        epochKeyWrapped: sql<boolean>`${exists(epochKey)}`,
        gone: sql<boolean>`(${clusters.deletedAt} IS NOT NULL OR ${notExists(liveProject)})`,
        receipted: sql<boolean>`${receipted('space', subject, keyDigest)}`,
    }).from(sql`(SELECT 1) AS presented`).leftJoin(session, sql`true`)
        .leftJoin(clusters, and(eq(clusters.createdBy, subject), eq(clusters.creationKeyDigest, keyDigest))));
    const caller = administrationCallerOf(row);
    const keyKept = row?.receipted === true;
    if (row === undefined || row.spaceProjectId === null || row.spaceId === null || row.name === null || row.createdAt === null || row.fingerprint === null) {
        return { caller, found: null, receipted: keyKept };
    }
    return {
        caller,
        receipted: keyKept,
        found: Object.freeze({
            projectId: row.spaceProjectId, spaceId: row.spaceId, name: row.name, description: row.description, createdAt: row.createdAt,
            fingerprint: row.fingerprint, epochKeyWrapped: row.epochKeyWrapped, gone: row.gone,
        }),
    };
}
