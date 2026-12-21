// A client of a scratch database whose every statement, once answered, runs a callback before its caller sees the rows: what another
// writer commits between two statements of one call, whatever query builder wrote them, how many statements a call sends and the rows each
// returned, read as the product reads them. Suites only.

import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { setArrayTypes, startupParameters, type Database } from '../../../../../packages/db/src/index.ts';
import { maintenanceUrl, type ScratchDatabase } from './scratchDatabase.ts';

type Pending = PromiseLike<unknown> & { values(): PromiseLike<unknown> };

/**
 * The scratch database's own client under the product's startup parameters, reading its arrays as the product does (setArrayTypes), each
 * statement's text and rows handed to `then` once answered.
 */
export function interleavedClient(s: ScratchDatabase, then: (statement: string, rows: unknown) => Promise<void>): { readonly db: Database; close(): Promise<void> } {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const client = postgres(url.toString(), { max: 2, onnotice: () => {}, connection: startupParameters() });
    const after = (pending: PromiseLike<unknown>, statement: string) => Promise.resolve(pending).then(async (rows) => { await then(statement, rows); return rows; });
    const hooked = new Proxy(client, {
        get: (target, key) => (key !== 'unsafe' ? Reflect.get(target, key, target) : (statement: string, ...rest: unknown[]) => {
            const pending = (target.unsafe as unknown as (...args: unknown[]) => Pending)(statement, ...rest);
            return {
                values: () => after(pending.values(), statement),
                then: (ok?: (rows: unknown) => unknown, ko?: (error: unknown) => unknown) => after(pending, statement).then(ok, ko),
            };
        }),
    });
    const db = drizzle({ client: hooked });
    setArrayTypes(client);
    return { db, close: () => client.end({ timeout: 5 }) };
}
