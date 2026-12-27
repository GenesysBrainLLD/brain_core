// What the cluster is asked before a run of the clients and after it, on the Postgres the suites share, some of them beside this one: each
// database here is under the number of a process that runs, so that none of them takes it for somebody else's, and each role is made in a
// transaction rolled back, which none of them sees.

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import postgres from 'postgres';
import { DELIVERED_ROLES, SCRATCH_PREFIX, catalogObjects, clusterLock, maintenanceUrl } from '../../../../services/core/src/repositories/testing/scratchDatabase.ts';
import { asked } from './cluster.ts';

let free: (() => Promise<void>) | undefined;
// Held as by a suite that makes the delivered grants' roles where no other sees them: another's are not there meanwhile. A suite that leaves
// them there for the product holds it for as long as it runs, so the wait is out of the lesson, whose time is its own.
before(async () => { free = await clusterLock(DELIVERED_ROLES, 'alone'); });
after(async () => { await free?.(); });

// @lesson -- red with every role that nothing depends on dropped, or with none (cluster.ts, left): somebody else's goes with the suites', or
// theirs stay for the next run to refuse; red with a role of a suite that runs beside them dropped; red with the call to left taken out, and
// with a record read to its first line that is no whole one.
test('@lesson what the suites of a run left on the cluster goes, a database by the number of its process and a role by its name; a suite\'s that runs beside them stays, and so does somebody else\'s, which is said', { timeout: 60_000 }, async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'gb-cluster-'));
    const admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    const suites = [0, 1].map(() => spawn('sh', ['-c', 'read end'], { stdio: ['pipe', 'ignore', 'ignore'] }));
    const [ended, cut] = suites.map(({ pid }) => `${SCRATCH_PREFIX}${pid}_0a1b2c3d`) as [string, string];
    t.after(async () => {
        for (const name of [ended, cut]) await admin.unsafe(`DROP DATABASE IF EXISTS "${name}"`);
        for (const suite of suites) suite.stdin.end();
        await admin.end({ timeout: 5 });
        rmSync(root, { recursive: true, force: true });
    });
    const there = async (sql: postgres.Sql | postgres.TransactionSql, names: readonly string[]) => (await catalogObjects(sql)).map(({ name }) => name).filter((name) => names.includes(name)).sort();

    for (const name of [ended, cut]) await admin.unsafe(`CREATE DATABASE "${name}"`);
    // The second's line was cut short: what it made cannot be told from another's.
    writeFileSync(join(root, 'seen'), `${JSON.stringify({ pid: suites[0]!.pid, program: 'one.test.ts' })}\n${JSON.stringify({ pid: suites[1]!.pid, program: 'other.test.ts' }).slice(0, -9)}`);
    execFileSync(process.execPath, [join(import.meta.dirname, 'cluster.ts'), 'left', join(root, 'seen')], { encoding: 'utf8', timeout: 30_000 });
    assert.deepEqual(await there(admin, [ended, cut]), [cut]);

    // A role of a process that has ended; of one of the run's, whose number a program has again; of this one, which runs; and somebody else's.
    const role = (pid: number): string => `${SCRATCH_PREFIX}${pid}_0a1b2c3d`;
    const [past, again, beside, another] = [role(spawnSync('true').pid), ended, role(process.pid), `somebody_${process.pid}`];
    const unmade = new Error('rolled back');
    await admin.begin(async (tx) => {
        const roles = ['svc_core', 'svc_core_owner', past, again, beside, another];
        for (const name of roles) await tx.unsafe(`CREATE ROLE "${name}"`);
        const refused = await asked(tx, 'left', [join(root, 'seen')]);
        assert.deepEqual(await there(tx, roles), [beside, another].sort());
        assert.match(refused ?? '', new RegExp(`^the cluster still holds (.*, )?role ${another}(,|$)`));
        assert.ok(!refused?.includes(beside), refused ?? '');
        assert.match(await asked(tx, 'free', []) ?? '', new RegExp(`^the cluster DATABASE_URL names is not empty: it holds (.*, )?role ${another}[,.]`));
        throw unmade;
    }).catch((error: unknown) => { if (error !== unmade) throw error; });
});

// @lesson -- red without the setting asked for (cluster.ts, asked): each lesson that starts the server of a release up to 1.0.2 fails in its
// installation, "permission denied to create", and the run says of each that its client is refused.
test('@lesson a cluster on which the schema of an older release does not install is refused before the run, with the setting that lets it; one that has it is taken', async () => {
    const admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    try {
        for (const [set, refused] of [['off', /^the cluster DATABASE_URL names has allow_system_table_mods off, .* start it with -c allow_system_table_mods=on \(/], ['on', null]] as const) {
            await admin.unsafe(`SET allow_system_table_mods = ${set}`);
            const said = await asked(admin, 'free', []);
            if (refused === null) assert.equal(said, null);
            else assert.match(said ?? '', refused);
        }
    } finally {
        await admin.end({ timeout: 5 });
    }
});
