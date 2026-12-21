// What a statement's plan scans, for the lessons that hold each Space's branch to its own partition and index (passageSearch.test.ts,
// tools.test.ts): the plan with the indexes taken where they can be, every relation and index its nodes scan, and of those the relations
// that hold a vector column and the tables the HNSW indexes among them are on, as the catalog has them; the statement a read sends, and
// a read run under settings of its own transaction, for a suite outside the data layer, which names no ORM.

import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import type { Database, Executor } from '../../../../../packages/db/src/index.ts';
import { maintenanceUrl, type ScratchDatabase } from './scratchDatabase.ts';

/** A node of a plan in EXPLAIN's JSON, as far as these lessons read it. */
export type PlanNode = { readonly 'Relation Name'?: string; readonly 'Index Name'?: string; readonly Plans?: readonly PlanNode[] };

/** Every relation and index a plan's nodes scan, each once. */
export function scanned(node: PlanNode): string[] {
    return [...new Set([node['Relation Name'], node['Index Name'], ...(node.Plans ?? []).flatMap(scanned)].filter((name): name is string => name !== undefined))];
}

/**
 * The statement's plan, a sequential scan and a sort made the last choices, in one transaction of the scratch database's raw client: a
 * partition of a few rows is otherwise read whole and sorted, which a Space of many reads through its index.
 */
export async function planOf(s: ScratchDatabase, statement: { readonly sql: string; readonly params: readonly unknown[] }): Promise<PlanNode> {
    return s.sql.begin(async (held) => {
        await held.unsafe('SET LOCAL enable_seqscan = off');
        await held.unsafe('SET LOCAL enable_sort = off');
        const [row] = await held.unsafe(`EXPLAIN (COSTS OFF, FORMAT JSON) ${statement.sql}`, [...statement.params] as never[]);
        return (row!['QUERY PLAN'] as Array<{ Plan: PlanNode }>)[0]!.Plan;
    });
}

/** Of `names`, in core, the relations that hold a vector column, and the tables the HNSW indexes among them are on, each sorted. */
export async function vectorsIn(s: ScratchDatabase, names: readonly string[]): Promise<{ readonly tables: string[]; readonly indexes: string[] }> {
    const tables = await s.sql<{ relname: string }[]>`SELECT c.relname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
        WHERE c.relnamespace = 'core'::regnamespace AND c.relkind IN ('r', 'p') AND c.relname = ANY(${names as string[]}) AND a.attname = 'embedding'
          AND NOT a.attisdropped ORDER BY 1`;
    const indexes = await s.sql<{ on: string }[]>`SELECT t.relname AS on FROM pg_catalog.pg_class c JOIN pg_catalog.pg_am am ON am.oid = c.relam
        JOIN pg_catalog.pg_index i ON i.indexrelid = c.oid JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
        WHERE c.relnamespace = 'core'::regnamespace AND c.relname = ANY(${names as string[]}) AND am.amname = 'hnsw' ORDER BY 1`;
    return { tables: tables.map((t) => t.relname), indexes: indexes.map((i) => i.on) };
}

/**
 * Every statement `run` sends, its text and its parameters, in order, on a client of its own that logs each and runs it once: a client of
 * its own, since Drizzle's driver changes the serializers of the client it is given, which the suite's raw client would keep.
 */
export async function sentAllBy(s: ScratchDatabase, run: (db: Database) => Promise<unknown>): Promise<Array<{ readonly sql: string; readonly params: unknown[] }>> {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const client = postgres(url.toString(), { max: 1, onnotice: () => {} });
    const sent: Array<{ sql: string; params: unknown[] }> = [];
    try {
        await run(drizzle(client, { logger: { logQuery: (query, params) => { sent.push({ sql: query, params }); } } }));
    } finally {
        await client.end({ timeout: 5 });
    }
    return sent;
}

/** The last statement `run` sends, as sentAllBy reads them. */
export async function sentBy(s: ScratchDatabase, run: (db: Database) => Promise<unknown>): Promise<{ readonly sql: string; readonly params: unknown[] }> {
    return (await sentAllBy(s, run)).at(-1)!;
}

/** `run` in one transaction of the scratch database's client, each of `settings` SET LOCAL first: an index made to answer as a lesson asks. */
export function narrowed<T>(s: ScratchDatabase, settings: readonly string[], run: (tx: Executor) => Promise<T>): Promise<T> {
    return s.db.transaction(async (tx) => {
        for (const setting of settings) await tx.execute(sql.raw(`SET LOCAL ${setting}`));
        return run(tx);
    });
}
