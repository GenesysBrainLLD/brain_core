// The cluster the lessons run on, before them and after (keeper.ts), a process of its own: what a suite calls the databases it makes, and
// what it takes for somebody else's, is the suites' to say (scratchDatabase.ts), and no other module imports theirs. `cluster.ts free`
// refuses a cluster that is not empty, as each suite would after it, once for all of them. `cluster.ts left <file>…` takes off it what the
// processes those files tell of (witness.ts), ended by then, made there and, cut short, did not take away: each database under the number of
// one of them, and then the roles nothing depends on any more, which an empty cluster did not hold; and refuses where something is there
// still.

import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { SCRATCH_PREFIX, catalogObjects, foreignObjects, maintenanceUrl, processIsLive } from '../../../../services/core/src/repositories/testing/scratchDatabase.ts';
import type { Seen } from '../witness.ts';

const GUIDE = 'docs/architecture/building-and-checking.md';

async function left(admin: postgres.Sql, files: readonly string[]): Promise<void> {
    const processes = new Set(files.flatMap((file) => readFileSync(file, 'utf8').split('\n').filter(Boolean)).map((line) => (JSON.parse(line) as Seen).pid));
    for (const { kind, name } of await catalogObjects(admin)) {
        const process = Number(name.slice(SCRATCH_PREFIX.length).split('_')[0]);
        if (kind === 'database' && name.startsWith(SCRATCH_PREFIX) && processes.has(process)) await admin.unsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    }
    for (const { kind, name, within = [] } of await catalogObjects(admin)) {
        // One a suite running beside these has just taken to itself is refused by the server, and stays.
        if (kind === 'role' && within.length === 0) await admin.unsafe(`DROP ROLE IF EXISTS "${name}"`).catch(() => {});
    }
}

const [step, ...files] = process.argv.slice(2);
const admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
try {
    if (step === 'left') await left(admin, files);
    const foreign = foreignObjects(await catalogObjects(admin), processIsLive);
    if (foreign.length > 0) {
        process.stdout.write(step === 'left' ? `the cluster still holds ${foreign.join(', ')}\n`
            : `the cluster DATABASE_URL names is not empty: it holds ${foreign.join(', ')}. The lessons make databases and drop them, and want one that initdb has just made (${GUIDE})\n`);
        process.exitCode = 1;
    }
} catch (error) {
    process.stdout.write(`the cluster DATABASE_URL names answers ${error instanceof Error ? error.message || (error as { code?: string }).code : String(error)} (${GUIDE})\n`);
    process.exitCode = 1;
} finally {
    await admin.end({ timeout: 5 });
}
