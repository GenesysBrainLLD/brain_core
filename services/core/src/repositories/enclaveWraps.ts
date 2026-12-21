// The masker's own wraps, kept by the core: the first writer of core.enclave_wraps, and its reads,
// data access only, of bytes. The core carries what it cannot open: the masker seals a workspace's root and a Space's epoch keys under
// K_wrap, a key the core never holds, and opens a wrap under the workspace of the request it serves, so no statement here reads into one
// and this module reaches no cryptography, no module of the masker and none of the anchor (tools/boundaries.test.ts). A minting locks the
// parent's row, then reads for a wrap of that counter under any kid, since the table cannot tell a key's re-wrap under a second kid from
// another key: a second key is refused (WrapAlreadyMinted). That read sees what the lock waited for at READ COMMITTED, the level the
// product's client names in every BEGIN (packages/db). The rotation of K_wrap reads a kid's wraps a page at a time in the key's order,
// writes their re-wraps under the new kid, idempotent, and deletes each old row once its re-wrap is written: no write moves a row back.
// The creations mint (creations.ts). A failure is reduced to its SQLSTATE and constraint, since the driver's error carries every
// parameter; nothing is logged.

import { and, asc, eq, sql } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { ENCLAVE_WRAP_PURPOSES, clusters, enclaveWraps, projects } from '../schema/index.ts';
import { postgresError } from './postgresError.ts';

/** A purpose of the masker's own wraps (ENCLAVE_WRAP_PURPOSES): 1 a root in service, 2 an epoch key in service, 4 either one retired. */
export type EnclaveWrapPurpose = (typeof ENCLAVE_WRAP_PURPOSES)[number];

/** A wrap the masker wrote for itself, as the core keeps it and carries it back: its row's columns, and the bytes. */
export type EnclaveWrap = {
    /** The workspace whose key is wrapped. */
    readonly projectId: string;
    readonly purpose: EnclaveWrapPurpose;
    /** The Space of an epoch key; null for a root. */
    readonly clusterId: string | null;
    /** A root's generation, or an epoch key's epoch. */
    readonly counter: number;
    /** The kid of the K_wrap the wrap is sealed under. */
    readonly keyId: string;
    /** The wrap, 60 bytes the core stores and carries and never reads into. */
    readonly ciphertext: Uint8Array;
};

/** A workspace's root as the masker minted it, written in service. */
export type RootWrapToStore = {
    readonly projectId: string;
    readonly generation: number;
    readonly keyId: string;
    readonly ciphertext: Uint8Array;
};

/** A Space's epoch key as the masker minted it, written in service: epoch 0 at the Space's creation. */
export type EpochWrapToStore = {
    readonly projectId: string;
    readonly clusterId: string;
    readonly epoch: number;
    readonly keyId: string;
    readonly ciphertext: Uint8Array;
};

/** The key of the row a page of the rotation ended on: the next page starts after it. */
export type WrapCursor = Pick<EnclaveWrap, 'projectId' | 'clusterId' | 'counter'>;

/** The most rows one page of the rotation reads or writes. Provisional, for the final benchmark: 60 KB of wraps. */
export const ROTATION_PAGE_MAX = 1000;

/** A wrap's statement failed, reduced to its SQLSTATE and the constraint that refused it, its parameters left behind. */
export class EnclaveWrapStoreFailure extends Error {
    readonly code: string | null;
    readonly constraint: string | null;
    constructor(code: string | null, constraint: string | null) {
        super(`a wrap's statement failed${code === null ? '' : `: ${code}`}${constraint === null ? '' : ` (${constraint})`}`);
        this.name = 'EnclaveWrapStoreFailure';
        this.code = code;
        this.constraint = constraint;
    }
}

/**
 * A minting refused: the workspace's root at that generation, or the Space's epoch key at that epoch, is minted already,
 * under this kid or another. Its message names what, never the ids, as the failures do.
 */
export class WrapAlreadyMinted extends Error {
    readonly kind: 'root' | 'epoch';
    constructor(kind: 'root' | 'epoch') {
        super(kind === 'root' ? 'the workspace\'s root at this generation is minted already' : 'the Space\'s epoch key at this epoch is minted already');
        this.name = 'WrapAlreadyMinted';
        this.kind = kind;
    }
}

/** The statement's result, or its failure as an EnclaveWrapStoreFailure. */
async function orFailure<T>(statement: PromiseLike<T>): Promise<T> {
    try {
        return await statement;
    } catch (error) {
        const found = postgresError(error);
        throw new EnclaveWrapStoreFailure(found?.code ?? null, found?.constraint ?? null);
    }
}

/** The bytes as the bytea column takes them: a view of the caller's, not a copy. */
function bytesIn(blob: Uint8Array): Buffer {
    return Buffer.from(blob.buffer, blob.byteOffset, blob.byteLength);
}

/** A Space as the table's key holds it: its id, or '' for a root (enclave_wraps_scope_chk). */
function scopeOf(clusterId: string | null): string {
    return clusterId ?? '';
}

/** The columns a read hands back: the row as the masker needs it, its stamps left behind. */
const WRAP_COLUMNS = {
    projectId: enclaveWraps.projectId,
    purpose: enclaveWraps.purpose,
    clusterId: enclaveWraps.clusterId,
    counter: enclaveWraps.counter,
    keyId: enclaveWraps.keyId,
    ciphertext: enclaveWraps.ciphertext,
};

/** A row a read found, as the wrap it is: the bytes copied into a Uint8Array of their own, 60 long whatever the driver's buffer. */
function wrapOf(row: { projectId: string; purpose: number; clusterId: string | null; counter: number; keyId: string; ciphertext: Uint8Array }): EnclaveWrap {
    return Object.freeze({
        projectId: row.projectId,
        purpose: row.purpose as EnclaveWrapPurpose,
        clusterId: row.clusterId,
        counter: row.counter,
        keyId: row.keyId,
        ciphertext: new Uint8Array(row.ciphertext),
    });
}

/** What a minting writes: a root (no Space) or an epoch key, in service, at its counter, under the kid that seals it. */
type Minted = { readonly projectId: string; readonly clusterId: string | null; readonly counter: number; readonly keyId: string; readonly ciphertext: Uint8Array };

/**
 * A minting, once a counter: the parent's row locked (the project's for a root, the Space's for an epoch key), then a read for a wrap at
 * that counter under any kid, then the insert -- three statements of one transaction. A wrap found is WrapAlreadyMinted, nothing written;
 * any other refusal is its constraint's, reduced. With no parent row the lock finds none and the insert fails on its foreign key.
 */
async function mintOnce(db: Executor, wrap: Minted): Promise<void> {
    let minted = false;
    await orFailure(db.transaction(async (tx) => {
        await (wrap.clusterId === null
            ? tx.select({ projectId: projects.projectId }).from(projects).where(eq(projects.projectId, wrap.projectId)).for('no key update')
            : tx.select({ projectId: clusters.projectId }).from(clusters)
                .where(and(eq(clusters.projectId, wrap.projectId), eq(clusters.clusterId, wrap.clusterId))).for('no key update'));
        const [found] = await tx.select({ keyId: enclaveWraps.keyId }).from(enclaveWraps)
            .where(and(eq(enclaveWraps.projectId, wrap.projectId), eq(enclaveWraps.scope, scopeOf(wrap.clusterId)), eq(enclaveWraps.counter, wrap.counter)))
            .limit(1);
        if (found !== undefined) {
            minted = true;
            return;
        }
        await tx.insert(enclaveWraps).values({
            projectId: wrap.projectId, purpose: wrap.clusterId === null ? 1 : 2, clusterId: wrap.clusterId, scope: scopeOf(wrap.clusterId),
            counter: wrap.counter, keyId: wrap.keyId, ciphertext: bytesIn(wrap.ciphertext),
        });
    }));
    if (minted) throw new WrapAlreadyMinted(wrap.clusterId === null ? 'root' : 'epoch');
}

/**
 * Writes a workspace's root in service, purpose 1. Refused, never overwritten, when the workspace has a root at that
 * generation under any kid (WrapAlreadyMinted), or by a constraint -- a root in service for the kid already
 * (enclave_wraps_root_in_service_uq) among them.
 */
export async function insertRootWrap(db: Executor, wrap: RootWrapToStore): Promise<void> {
    await mintOnce(db, { projectId: wrap.projectId, clusterId: null, counter: wrap.generation, keyId: wrap.keyId, ciphertext: wrap.ciphertext });
}

/**
 * Writes a Space's epoch key in service, purpose 2. Refused, never overwritten, when the Space has an epoch key at that
 * epoch under any kid (WrapAlreadyMinted), or by a constraint -- an epoch of the Space in service for the kid already
 * (enclave_wraps_epoch_in_service_uq) among them.
 */
export async function insertEpochWrap(db: Executor, wrap: EpochWrapToStore): Promise<void> {
    await mintOnce(db, { projectId: wrap.projectId, clusterId: wrap.clusterId, counter: wrap.epoch, keyId: wrap.keyId, ciphertext: wrap.ciphertext });
}

/**
 * Every wrap the kid `keyId` seals, whatever its workspace and its purpose, a page at a time in the table's key order:
 * at most `limit` rows, from the first, or after the row `after` names, which is the last of the page before. One
 * statement, a range of enclave_wraps_key_id_idx. Refuses a page of no row, or of more than ROTATION_PAGE_MAX.
 */
export async function readWrapsSealedUnder(db: Executor, keyId: string, page: { readonly after: WrapCursor | null; readonly limit: number }): Promise<EnclaveWrap[]> {
    if (!Number.isSafeInteger(page.limit) || page.limit < 1 || page.limit > ROTATION_PAGE_MAX) {
        throw new RangeError(`a page of the rotation holds 1 to ${ROTATION_PAGE_MAX} rows, not ${String(page.limit)}`);
    }
    const rows = await orFailure(db.select(WRAP_COLUMNS).from(enclaveWraps)
        .where(and(eq(enclaveWraps.keyId, keyId), page.after === null ? undefined
            : sql`(${enclaveWraps.projectId}, ${enclaveWraps.scope}, ${enclaveWraps.counter}) > (${page.after.projectId}, ${scopeOf(page.after.clusterId)}, ${page.after.counter})`))
        .orderBy(asc(enclaveWraps.projectId), asc(enclaveWraps.scope), asc(enclaveWraps.counter))
        .limit(page.limit));
    return rows.map(wrapOf);
}

/**
 * The re-wrap of a row under the kid `keyId`: the row of its whole identity -- the same workspace, purpose, Space and counter -- under that
 * kid, or null; one statement, by the table's key. What K_wrap's rotation reads where a page's write was short, and hands the masker with
 * the old row to say whether the two hold one key: a row of another purpose is no re-wrap, a retired key never read as one in service.
 */
export async function readRewrap(db: Executor, row: Pick<EnclaveWrap, 'projectId' | 'purpose' | 'clusterId' | 'counter'>, keyId: string): Promise<EnclaveWrap | null> {
    const [found] = await orFailure(db.select(WRAP_COLUMNS).from(enclaveWraps)
        .where(and(eq(enclaveWraps.projectId, row.projectId), eq(enclaveWraps.scope, scopeOf(row.clusterId)), eq(enclaveWraps.counter, row.counter),
            eq(enclaveWraps.keyId, keyId), eq(enclaveWraps.purpose, row.purpose))));
    return found === undefined ? null : wrapOf(found);
}

/**
 * Writes the masker's re-wraps under their new kid in one statement, idempotent on the table's key for one writer at a time: a taken key
 * keeps the row it finds; any other constraint refuses. The conflict's arbiter is the key alone, so of two writers of one re-wrap in service
 * at once the second may be refused by its in-service index (23505): no row lost, a run again completes. Returns how many rows it wrote.
 */
export async function writeRewrappedWraps(db: Executor, wraps: readonly EnclaveWrap[]): Promise<number> {
    if (wraps.length > ROTATION_PAGE_MAX) throw new RangeError(`a page of the rotation holds at most ${ROTATION_PAGE_MAX} rows, not ${wraps.length}`);
    if (wraps.length === 0) return 0;
    const written = await orFailure(db.insert(enclaveWraps).values(wraps.map((w) => ({
        projectId: w.projectId, purpose: w.purpose, clusterId: w.clusterId, scope: scopeOf(w.clusterId), counter: w.counter, keyId: w.keyId,
        ciphertext: bytesIn(w.ciphertext),
    }))).onConflictDoNothing({ target: [enclaveWraps.projectId, enclaveWraps.scope, enclaveWraps.counter, enclaveWraps.keyId] })
        .returning({ projectId: enclaveWraps.projectId }));
    return written.length;
}

/**
 * Deletes, in one statement, every wrap the kid `oldKeyId` seals whose re-wrap under `newKeyId` is written, its whole identity as readRewrap
 * reads it: a wrap with no re-wrap stays, so a workspace the rotation has not reached keeps every row. Refuses one kid for both, which would
 * read each row as its own re-wrap. Returns how many rows it deleted.
 */
export async function deleteWrapsRewrapped(db: Executor, oldKeyId: string, newKeyId: string): Promise<number> {
    if (oldKeyId === newKeyId) throw new RangeError('a rotation deletes the wraps of one kid once another seals them: the two kids are the same');
    // The re-wrap is named by the table's text under an alias, so that the table's own columns, written through its
    // symbol, name the row the statement deletes (ingestJobs.ts says why, for the index's sake).
    const deleted = await orFailure(db.delete(enclaveWraps)
        .where(and(eq(enclaveWraps.keyId, oldKeyId), sql`EXISTS (SELECT 1 FROM core.enclave_wraps AS rewrapped
            WHERE rewrapped.project_id = ${enclaveWraps.projectId} AND rewrapped.scope = ${enclaveWraps.scope}
              AND rewrapped.counter = ${enclaveWraps.counter} AND rewrapped.purpose = ${enclaveWraps.purpose}
              AND rewrapped.key_id = ${newKeyId})`))
        .returning({ projectId: enclaveWraps.projectId }));
    return deleted.length;
}
