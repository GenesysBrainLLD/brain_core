// What a deletion may leave behind it in the database once its rows are gone, as a lesson reads it as the cluster's superuser: the
// statistics of every relation of core that still hold one of some values, in pg_statistic, which pg_stats shows a reader of the table; and
// the dead row versions and dead item identifiers each table of core still holds, which a VACUUM of the lesson's own reports -- an item
// identifier dead is an index entry not yet removed, since a VACUUM frees one only once no index of its table points to it --;
// and the items of a table's files and of its indexes' that still hold one of some values, live or dead, read off the pages themselves.

import postgres from 'postgres';
import { maintenanceUrl, type ScratchDatabase } from './scratchDatabase.ts';

/** The relations of core, and their columns, whose statistics hold one of `values`, as `relation.column`, read on `on`'s client. */
export async function statisticsHolding(on: { readonly sql: postgres.Sql | postgres.TransactionSql }, values: readonly string[]): Promise<string[]> {
    const rows = await on.sql<Array<{ at: string }>>`SELECT DISTINCT c.relname || '.' || a.attname AS at
        FROM pg_catalog.pg_statistic st JOIN pg_catalog.pg_class c ON c.oid = st.starelid
        JOIN pg_catalog.pg_attribute a ON a.attrelid = st.starelid AND a.attnum = st.staattnum
        CROSS JOIN pg_catalog.unnest(${[...values]}::text[]) AS v(value)
        WHERE c.relnamespace = 'core'::pg_catalog.regnamespace AND (pg_catalog.strpos(coalesce(st.stavalues1::text, ''), v.value) > 0
            OR pg_catalog.strpos(coalesce(st.stavalues2::text, ''), v.value) > 0 OR pg_catalog.strpos(coalesce(st.stavalues3::text, ''), v.value) > 0
            OR pg_catalog.strpos(coalesce(st.stavalues4::text, ''), v.value) > 0 OR pg_catalog.strpos(coalesce(st.stavalues5::text, ''), v.value) > 0)
        ORDER BY 1`;
    return rows.map((r) => r.at);
}

/** A transaction's end the lesson asks for, by throwing it: everything it did undone. */
class Undone extends Error {}

/**
 * What the statistics of core would hold of `values` were `column` of `relation` sampled: its target given back to the server's, the
 * relation analyzed, in a transaction undone -- the reading's own control where no statistic may hold them. A partitioned parent's
 * column is its own alone (ONLY): its sample is the one every leaf gives it.
 */
export async function heldWereItSampled(s: ScratchDatabase, relation: string, column: string, values: readonly string[]): Promise<string[]> {
    let held: string[] = [];
    await s.sql.begin(async (q) => {
        await q.unsafe(`ALTER TABLE ONLY core."${relation}" ALTER COLUMN "${column}" SET STATISTICS -1`);
        await q.unsafe(`ANALYZE core."${relation}"`);
        held = await statisticsHolding({ sql: q }, values);
        throw new Undone();
    }).catch((error: unknown) => {
        if (!(error instanceof Undone)) throw error;
    });
    return held;
}

/** The items of a page with bytes of their own, read off its line pointers: each one's number, and where its bytes start and end. */
function itemSpans(page: Buffer): Array<{ readonly item: number; readonly start: number; readonly end: number }> {
    const lower = page.readUInt16LE(12);
    const spans: Array<{ readonly item: number; readonly start: number; readonly end: number }> = [];
    for (let at = 24, item = 1; at + 4 <= lower && at + 4 <= page.length; at += 4, item += 1) {
        const pointer = page.readUInt32LE(at);
        const length = pointer >>> 17;
        if (length > 0) spans.push({ item, start: pointer & 0x7fff, end: (pointer & 0x7fff) + length });
    }
    return spans;
}

/** Whether an item of a B-tree's page is a bound: every one of an inner page, and the first of a leaf that has another after it. */
function isBound(page: Buffer, item: number): boolean {
    const special = page.readUInt16LE(16);
    const [next, level] = [page.readUInt32LE(special + 4), page.readUInt32LE(special + 8)];
    return level > 0 || (next !== 0 && item === 1);
}

/**
 * The items of each table of core in `tables`, and of each of its indexes, whose bytes hold one of `values` -- a row version, live or dead,
 * or an index entry --, as `relation page item`, read off their files on the server after a CHECKPOINT (pg_read_binary_file, as the cluster's
 * superuser): bytes a page's free space keeps, which no item points to, are none; a TOAST table, whose values may be compressed, is not read.
 * Without `bounds` a B-tree's own are left out, the copies of a key that part its pages, which outlive every entry until a rebuild.
 */
export async function itemsHolding(s: ScratchDatabase, tables: readonly string[], values: readonly string[], { bounds = true } = {}): Promise<string[]> {
    await s.sql`CHECKPOINT`;
    const relations = await s.sql<Array<{ name: string; path: string; size: number; tree: boolean }>>`SELECT c.relname AS name, pg_catalog.pg_relation_filepath(c.oid) AS path,
            pg_catalog.current_setting('block_size')::pg_catalog.int4 AS size, EXISTS (SELECT 1 FROM pg_catalog.pg_am m WHERE m.oid = c.relam AND m.amname = 'btree') AS tree
        FROM pg_catalog.pg_class c JOIN pg_catalog.pg_class t ON t.oid = c.oid OR t.oid = (SELECT i.indrelid FROM pg_catalog.pg_index i WHERE i.indexrelid = c.oid)
        WHERE t.relnamespace = 'core'::pg_catalog.regnamespace AND t.relname IN ${s.sql([...tables])} ORDER BY 1`;
    const held: string[] = [];
    for (const { name, path, size, tree } of relations) {
        for (let segment = 0; ; segment += 1) {
            const [{ bytes }] = await s.sql<Array<{ bytes: Buffer | null }>>`SELECT pg_catalog.pg_read_binary_file(${segment === 0 ? path : `${path}.${segment}`}, true) AS bytes`;
            if (bytes === null) break;
            for (let from = 0; from + size <= bytes.length; from += size) {
                const page = bytes.subarray(from, from + size);
                const spans = itemSpans(page);
                for (const value of values) {
                    for (let at = page.indexOf(value); at >= 0; at = page.indexOf(value, at + 1)) {
                        const span = spans.find((one) => at >= one.start && at < one.end);
                        if (span !== undefined && (bounds || !tree || !isBound(page, span.item))) held.push(`${name}${segment === 0 ? '' : `.${segment}`} page ${from / size} item ${span.item}`);
                    }
                }
            }
        }
    }
    return held;
}

/**
 * `n` rows more of core.`table`, each like the one `where` finds but for the columns `fresh` names, an expression each of `g`, the row's number: so many of one writer's that the
 * pages of its indexes part at them, whose bounds are copies no VACUUM takes. No trigger runs, and no key of another table is asked.
 */
export async function moreLike(s: ScratchDatabase, table: string, where: string, fresh: Readonly<Record<string, string>>, n: number): Promise<void> {
    await s.sql.begin(async (q) => {
        await q`SET LOCAL session_replication_role = replica`;
        await q.unsafe(`INSERT INTO core."${table}" SELECT (pg_catalog.jsonb_populate_record(x, pg_catalog.jsonb_build_object(${Object.entries(fresh).map(([column, made]) => `'${column}', ${made}`).join(', ')}))).*
            FROM core."${table}" x CROSS JOIN pg_catalog.generate_series(1, ${n}) AS g WHERE x.ctid = (SELECT o.ctid FROM core."${table}" o WHERE ${where} LIMIT 1)`);
    });
}

/**
 * What a VACUUM found of a table and of its TOAST table: the dead row versions it removed, those dead but not yet removable, which a snapshot
 * older than them keeps, and the dead item identifiers its heap held.
 */
export type DeadLeft = { readonly removed: number; readonly notRemovable: number; readonly deadItems: number };

/** A VACUUM (VERBOSE) report's counts of one relation, from the line that names it finished. */
function countsOf(report: string): DeadLeft {
    return {
        removed: Number(/tuples: (\d+) removed/.exec(report)?.[1] ?? 0),
        notRemovable: Number(/(\d+) are dead but not yet removable/.exec(report)?.[1] ?? 0),
        deadItems: Number(/(\d+) dead item identifiers/.exec(report)?.[1] ?? 0),
    };
}

/**
 * The dead row versions, those not yet removable and the dead item identifiers each table of `tables` holds, its TOAST table's added, read off
 * a VACUUM (VERBOSE) of the lesson's own, which leaves its index cleanup to choose: what an upkeep that ran before it left. Only the tables
 * that held any are named.
 */
export async function deadLeft(s: ScratchDatabase, tables: readonly string[]): Promise<Record<string, DeadLeft>> {
    const notices: string[] = [];
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const client = postgres(url.toString(), { max: 1, onnotice: (notice) => { notices.push(String(notice.message)); } });
    const left: Record<string, DeadLeft> = {};
    try {
        for (const table of tables) {
            notices.length = 0;
            const [toast] = await client<Array<{ name: string | null }>>`SELECT t.relname AS name FROM pg_catalog.pg_class c LEFT JOIN pg_catalog.pg_class t ON t.oid = c.reltoastrelid
                WHERE c.oid = ${`core."${table.replaceAll('"', '""')}"`}::pg_catalog.regclass`;
            await client.unsafe(`VACUUM (VERBOSE) core."${table.replaceAll('"', '""')}"`);
            const own = countsOf(notices.find((n) => n.startsWith(`finished vacuuming "${s.name}.core.${table}"`)) ?? '');
            const ofToast = toast?.name == null ? { removed: 0, notRemovable: 0, deadItems: 0 }
                : countsOf(notices.find((n) => n.startsWith(`finished vacuuming "${s.name}.pg_toast.${toast.name}"`)) ?? '');
            const counts = { removed: own.removed + ofToast.removed, notRemovable: own.notRemovable + ofToast.notRemovable, deadItems: own.deadItems + ofToast.deadItems };
            if (counts.removed > 0 || counts.notRemovable > 0 || counts.deadItems > 0) left[table] = counts;
        }
    } finally {
        await client.end();
    }
    return left;
}
