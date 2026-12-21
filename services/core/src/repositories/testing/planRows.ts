// TEST MATERIAL ONLY. The rows of core.memories a call's statements read, as the server's plans run them: each statement taken from the
// driver as it sends it and run again under EXPLAIN (ANALYZE), in a transaction undone, on a client of its own under the product's
// startup parameters, each scan's rows and those its filter removed counted, times its loops. A key's lookup reads its row; a lookup the
// planner serves from another index reads every row that index holds, for each row it is asked of.

import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { setArrayTypes, startupParameters, type Executor } from '../../../../../packages/db/src/index.ts';
import { maintenanceUrl, type ScratchDatabase } from './scratchDatabase.ts';

type PlanNode = { readonly 'Relation Name'?: string; readonly 'Actual Rows': number; readonly 'Actual Loops': number;
    readonly 'Rows Removed by Filter'?: number; readonly Plans?: readonly PlanNode[] };

/** What `call` answered on `s`'s database, and the rows of core.memories its reads read: each scan's, its filter's too, times its loops. */
export async function memoriesRead<T>(s: Pick<ScratchDatabase, 'name'>, call: (db: Executor) => Promise<T>): Promise<{ readonly answer: T; readonly read: number }> {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const statements: Array<{ readonly text: string; readonly params: unknown[] }> = [];
    const client = postgres(url.toString(), { max: 1, onnotice: () => {}, connection: startupParameters(),
        debug: (_connection, text, params) => { statements.push({ text, params: [...params] }); } });
    setArrayTypes(client);
    const undone = new Error('undone');
    try {
        const answer = await call(drizzle(client) as unknown as Executor);
        let read = 0;
        for (const { text, params } of statements.filter((x) => /^\s*(?:with|select)\b/i.test(x.text) && !/pg_catalog\.pg_type/.test(x.text))) {
            await client.begin(async (tx) => {
                const [{ 'QUERY PLAN': [root] }] = await tx.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${text}`, params as never[]);
                const walk = (node: PlanNode) => {
                    if (node['Relation Name'] === 'memories') read += (node['Actual Rows'] + (node['Rows Removed by Filter'] ?? 0)) * node['Actual Loops'];
                    for (const child of node.Plans ?? []) walk(child);
                };
                walk((root as { readonly Plan: PlanNode }).Plan);
                throw undone;
            }).catch((error: unknown) => { if (error !== undone) throw error; });
        }
        return { answer, read };
    } finally {
        await client.end({ timeout: 5 });
    }
}
