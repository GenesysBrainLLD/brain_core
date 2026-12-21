// The BM25 index of a Space's partition of core.passage_lexicon, rebuilt over its rows after an erasure: VACUUM and the extension's
// compaction leave a deleted or rewritten row's words in the index's statistics, and only a rebuild takes them out. Concurrently: a
// plain REINDEX reads every row version a snapshot of any database still keeps, and the extension writes each into the index as alive,
// where REINDEX INDEX CONCURRENTLY builds from a snapshot taken after the erasure and waits, before it swaps, for this database's older
// snapshots alone; core.space_lexicon_tidied first drops what a rebuild cut short left, or keeps it while a statement of the Space holds
// its partition. Then a Space's vectors: an HNSW index keeps a cleared or deleted row's vector, its element, until a VACUUM that cleans
// the index removes the row; one left to choose skips the index where few rows died and passes a page a reader has pinned, the row's
// dead version left on it, so the upkeep's cleans every index and waits for the pin (UPKEEP_VACUUM), and analyzes them, once no snapshot
// older than the erasure, which may read that version, is there (snapshotsBefore). Neither runs in a transaction or a function: the
// service runs both, under the MAINTAIN grants.sql gives it on the tables of core, these partitions among them.

import { sql } from 'drizzle-orm';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { lexiconOfSpace, recordVectorsOfSpace } from '../search/lexical.ts';
import { postgresError } from './postgresError.ts';

/**
 * Whether anything of this database older than `horizon`, the erasure's transaction (pg_current_xact_id), may still read a version it
 * replaced or hold the vacuum that removes it: a backend's snapshot or transaction, a vacuum's aside, a standby's feedback, a slot, a
 * prepared transaction. Each xid read in 64 bits against the next one; a transaction of another database holds nothing here.
 */
export async function snapshotsBefore(db: Executor, horizon: string | null): Promise<boolean> {
    const [row] = await db.execute<{ held: boolean }>(sql`SELECT EXISTS (
        SELECT 1 FROM (SELECT pg_catalog.pg_snapshot_xmax(pg_catalog.pg_current_snapshot())::pg_catalog.text::pg_catalog.int8 AS next) AS n,
            (SELECT a.backend_xmin FROM pg_catalog.pg_stat_activity AS a
                WHERE a.pid <> pg_catalog.pg_backend_pid() AND (a.datid IS NULL OR a.datname = pg_catalog.current_database())
                    AND a.pid NOT IN (SELECT v.pid FROM pg_catalog.pg_stat_progress_vacuum AS v)
            UNION ALL SELECT a.backend_xid FROM pg_catalog.pg_stat_activity AS a
                WHERE a.pid <> pg_catalog.pg_backend_pid() AND a.datname = pg_catalog.current_database()
            UNION ALL SELECT s.xmin FROM pg_catalog.pg_replication_slots AS s
            UNION ALL SELECT p.transaction FROM pg_catalog.pg_prepared_xacts AS p WHERE p.database = pg_catalog.current_database()) AS h(x)
        WHERE h.x IS NOT NULL AND n.next - (n.next - h.x::pg_catalog.text::pg_catalog.int8) % 4294967296 <= ${horizon}::pg_catalog.int8
    ) AS held`);
    return row?.held === true;
}

/**
 * What a rebuild did: the Spaces whose index it rebuilt; those whose rebuild the statement's bound cut short (the index as it was); and
 * those it put off, a leftover of a rebuild cut short kept and a transaction older than its making still there (the index as it was).
 */
export type LexiconRebuild = { readonly rebuilt: readonly string[]; readonly held: readonly string[]; readonly putOff: readonly string[] };

/**
 * The Spaces of `spaceKeys`, by their keys, which is all an upkeep's ask holds of a Space (upkeep.ts): each index rebuilt concurrently, one
 * statement each, on a client in no transaction, after its tidy; where the tidy kept a leftover, one statement more, and no rebuild
 * while a transaction older than its making is there, which may be what cut it short. A Space deleted since has no index, and is in no list.
 */
export async function rebuildLexicons(db: Executor, spaceKeys: readonly string[]): Promise<LexiconRebuild> {
    const rebuilt: string[] = [];
    const held: string[] = [];
    const putOff: string[] = [];
    for (const key of spaceKeys) {
        const [tidied] = await db.execute<{ present: boolean; kept: string | null }>(sql`SELECT t.present, t.kept::pg_catalog.text AS kept
            FROM core.space_lexicon_tidied(${key}::pg_catalog.text) AS t`);
        if (tidied?.present !== true) continue;
        if (tidied.kept !== null && await snapshotsBefore(db, tidied.kept)) {
            putOff.push(key);
            continue;
        }
        const { index } = lexiconOfSpace(key);
        try {
            await db.execute(sql`REINDEX INDEX CONCURRENTLY ${sql.identifier('core')}.${sql.identifier(index)}`);
            rebuilt.push(key);
        } catch (error) {
            // The Space deleted between the two statements; or the rebuild past its statement's bound, waiting on an older snapshot.
            const code = postgresError(error)?.code;
            if (code === '42P01') continue;
            if (code !== '57014') throw error;
            held.push(key);
        }
    }
    return { rebuilt, held, putOff };
}

/**
 * The upkeep's vacuum, of a Space's partitions or a table: every index cleaned however few rows died (INDEX_CLEANUP ON), the statistics read
 * again (ANALYZE), and aggressive (FREEZE), its freeze cutoff the oldest snapshot: it waits for a page another backend has pinned, which one not
 * aggressive passes, its dead row versions and their index entries left; the wait bounded by the statement's bound alone, no lock's.
 */
export const UPKEEP_VACUUM = sql`VACUUM (FREEZE, INDEX_CLEANUP ON, ANALYZE)`;

/** What a cleaning did: the Spaces whose partitions it vacuumed, and those whose vacuum the statement's bound cut short (their indexes as they were). */
export type VectorsCleaning = { readonly cleaned: readonly string[]; readonly held: readonly string[] };

/**
 * The Spaces of `spaceKeys`, each's partitions of core.passage_lexicon and core.record_vectors vacuumed as the upkeep's vacuum does, one
 * statement a Space, on no transaction: each removed row's element marked deleted, its vector zeroed, the statistics read again of the rows
 * left; a Space deleted since is in neither list. The upkeep runs it once no older snapshot is there (snapshotsBefore).
 */
export async function cleanPartitions(db: Executor, spaceKeys: readonly string[]): Promise<VectorsCleaning> {
    const cleaned: string[] = [];
    const held: string[] = [];
    const core = sql.identifier('core');
    for (const key of spaceKeys) {
        try {
            await db.execute(sql`${UPKEEP_VACUUM} ${core}.${sql.identifier(lexiconOfSpace(key).partition)}, ${core}.${sql.identifier(recordVectorsOfSpace(key).partition)}`);
            cleaned.push(key);
        } catch (error) {
            // The Space deleted since; or the vacuum past its statement's bound.
            const code = postgresError(error)?.code;
            if (code === '42P01') continue;
            if (code !== '57014') throw error;
            held.push(key);
        }
    }
    return { cleaned, held };
}
