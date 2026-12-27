// The cluster the lessons run on, before them and after (check.ts), a process of its own: what a suite calls the databases it makes, and
// what it takes for somebody else's, is the suites' to say (scratchDatabase.ts), and no other module imports theirs. `cluster.ts free`
// refuses a cluster that is not empty, as each suite would after it, once for all of them, and one on which an older release's schema does
// not install: up to 1.0.2 it makes pg_textsearch in pg_catalog, where Postgres makes the composite type of the release that this tree pins
// under allow_system_table_mods alone. `cluster.ts left <file>…` takes off it what the processes those files tell of (witness.ts), ended by
// then, made there and, cut short, did not take away: each database under the number of one of them, and then, of the roles nothing depends
// on any more, those the suites make, by their names, but for one of a suite that runs beside them. What is there still, somebody else's or
// one of a process whose line was cut short, is refused by its name.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import postgres from 'postgres';
import { SCRATCH_PREFIX, catalogObjects, foreignIn, maintenanceUrl, processIsLive } from '../../../../services/core/src/repositories/testing/scratchDatabase.ts';
import { invokedAsScript } from '../../../script.ts';
import { seenIn } from '../witness.ts';

const GUIDE = 'docs/architecture/building-and-checking.md';
/** The delivered grants, whose roles a suite that turns the product on makes. */
const GRANTS = join(import.meta.dirname, '..', '..', '..', '..', 'services', 'core', 'db', 'grants.sql');

async function left(admin: postgres.Sql | postgres.TransactionSql, files: readonly string[]): Promise<void> {
    const processes = new Set(files.flatMap(seenIn).map(({ pid }) => pid));
    /** The number of the process that a suite's name for what it makes holds. */
    const maker = (name: string): number => Number(name.slice(SCRATCH_PREFIX.length).split('_')[0]);
    for (const { kind, name } of await catalogObjects(admin)) {
        if (kind === 'database' && name.startsWith(SCRATCH_PREFIX) && processes.has(maker(name))) await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    }
    const delivered = new Set([...readFileSync(GRANTS, 'utf8').matchAll(/^CREATE ROLE "([^"]+)"/gm)].map(([, name]) => name));
    for (const { kind, name, within = [] } of await catalogObjects(admin)) {
        // A role that a suite has just made has nothing on it yet either: the suite runs, and these have ended.
        const suites = name.startsWith(SCRATCH_PREFIX) ? processes.has(maker(name)) || !processIsLive(maker(name)) : delivered.has(name);
        // One that something has come to depend on meanwhile is refused by the server, and stays.
        if (kind === 'role' && within.length === 0 && suites) await admin.unsafe(`DROP ROLE IF EXISTS "${name}"`).catch(() => {});
    }
}

/** What a step is answered: why the cluster is refused, null where it is not. */
export async function asked(admin: postgres.Sql | postgres.TransactionSql, step: string | undefined, files: readonly string[]): Promise<string | null> {
    if (step === 'left') await left(admin, files);
    const foreign = await foreignIn(() => catalogObjects(admin), processIsLive);
    if (step === 'left') return foreign.length === 0 ? null : `the cluster still holds ${foreign.join(', ')}`;
    if (foreign.length > 0) return `the cluster DATABASE_URL names is not empty: it holds ${foreign.join(', ')}. The lessons make databases and drop them, and want one that initdb has just made (${GUIDE})`;
    const [mods] = await admin<Array<{ on: string }>>`SELECT pg_catalog.current_setting('allow_system_table_mods') AS "on"`;
    return mods?.on === 'on' ? null
        : `the cluster DATABASE_URL names has allow_system_table_mods off, under which the schema of a release up to 1.0.2 does not install: start it with -c allow_system_table_mods=on (${GUIDE})`;
}

if (invokedAsScript(import.meta.filename)) {
    const [step, ...files] = process.argv.slice(2);
    const admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    const refused = await asked(admin, step, files)
        .catch((error: unknown) => `the cluster DATABASE_URL names answers ${error instanceof Error ? error.message || (error as { code?: string }).code : String(error)} (${GUIDE})`)
        .finally(() => admin.end({ timeout: 5 }));
    if (refused !== null) {
        process.stdout.write(`${refused}\n`);
        process.exitCode = 1;
    }
}
