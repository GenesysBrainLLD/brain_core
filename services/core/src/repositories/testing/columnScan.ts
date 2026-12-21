// What every column of every table of the schema holds, whatever its type, for the lessons of a person's erasure: the columns, read off the
// catalog, partitions apart; those a needle stands in, by a scan of every row's values as text; and every row of every table, each as its
// JSON, so that a lesson compares the rows of others before and after an erasure.

import type { ScratchDatabase } from './scratchDatabase.ts';

/** The columns of every table of the schema, partitions apart, by table. */
export async function columnsOf(s: ScratchDatabase): Promise<Map<string, string[]>> {
    const rows = await s.sql<{ table_name: string; column_name: string }[]>`SELECT c.relname AS table_name, a.attname AS column_name
        FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_class c ON c.oid = a.attrelid JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'core' AND c.relkind IN ('r', 'p') AND NOT c.relispartition AND a.attnum > 0 AND NOT a.attisdropped
        ORDER BY 1, 2`;
    const byTable = new Map<string, string[]>();
    for (const row of rows) byTable.set(row.table_name, [...(byTable.get(row.table_name) ?? []), row.column_name]);
    return byTable;
}

/** The rows of `projectId` alone where a table names its project, every row of one that does not: a predicate on `x`. */
const ofProject = (columns: readonly string[], projectId: string | null, at: number) => (projectId !== null && columns.includes('project_id') ? `x.project_id = $${at}` : `$${at}::text IS NULL OR true`);

/** The columns any of `needles` stands in, as `table.column`, by a scan of every row's values as text, a byte's in hex, of `projectId`'s rows where given. */
export async function standingIn(s: ScratchDatabase, needles: readonly string[], projectId: string | null = null): Promise<string[]> {
    const found: string[] = [];
    for (const [table, columns] of await columnsOf(s)) {
        const rows = await s.sql.unsafe<{ key: string }[]>(`SELECT DISTINCT e.key FROM core.${table} x, LATERAL jsonb_each_text(to_jsonb(x)) AS e(key, value)
            WHERE (${ofProject(columns, projectId, 2)}) AND EXISTS (SELECT 1 FROM unnest($1::text[]) AS needle(v) WHERE strpos(e.value, needle.v) > 0)
            ORDER BY 1`, [needles, projectId]);
        found.push(...rows.map((row) => `${table}.${row.key}`));
    }
    return found;
}

/** Every row of every table of the schema, partitions apart, each as its JSON text, by table: of `projectId` where a table names its project. */
export async function everyRow(s: ScratchDatabase, projectId: string | null = null): Promise<Map<string, string[]>> {
    const out = new Map<string, string[]>();
    for (const [table, columns] of await columnsOf(s)) {
        out.set(table, (await s.sql.unsafe<{ r: string }[]>(`SELECT to_jsonb(x)::text AS r FROM core.${table} x WHERE (${ofProject(columns, projectId, 1)}) ORDER BY 1`,
            [projectId])).map((row) => row.r));
    }
    return out;
}
