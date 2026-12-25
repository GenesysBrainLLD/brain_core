// Which catalog objects make the repository suites refuse a cluster (scratchDatabase.ts, foreignObjects): a pure filter, its probe of a process
// the operating system's, held with no database but where a server's catalog says what depends on a role. And which client a suite's
// repositories run on, which needs a server, as the suites do.
//
// @lesson -- red with every database exempt whose name begins with the harness's prefix (foreignObjects): the leftover of a run interrupted
// before the `after` hook that drops it is accepted here, while gate 13 refuses the same cluster over it. Only a scratch database whose
// creating process is still running is a parallel suite's; any other is foreign.
//
// @lesson -- red with a suite that asks for the product's client handed the harness's own (repositoriesClient): the BEGIN that names READ
// COMMITTED, its pool and its transaction guard, which the write path's suites ask for, reach none of them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { sql } from 'drizzle-orm';
import { SCRATCH_PREFIX, catalogObjects, createScratchDatabase, foreignIn, foreignObjects, maintenanceUrl, processIsLive, type CatalogObject, type ScratchDatabase } from './scratchDatabase.ts';

const LIVE = 4242;
const isLive = (pid: number) => pid === LIVE;

test('the scratch database of a suite still running is not foreign: parallel suites share the cluster', () => {
    assert.deepEqual(foreignObjects([{ kind: 'database', name: `${SCRATCH_PREFIX}${LIVE}_0a1b2c3d` }], isLive), []);
});

test('a scratch database whose process is gone is foreign, and refused by name', () => {
    const leftover = `${SCRATCH_PREFIX}4243_0a1b2c3d`;
    assert.deepEqual(foreignObjects([{ kind: 'database', name: leftover }], isLive), [`database ${leftover}`]);
});

test('a cluster that holds something foreign is read once more, and judged by that reading alone', async () => {
    const [ended, other]: CatalogObject[] = [{ kind: 'database', name: `${SCRATCH_PREFIX}4243_0a1b2c3d` }, { kind: 'database', name: 'somebody_else' }];
    const [its, another] = [`database ${ended!.name}`, 'database somebody_else'];
    for (const [readings, foreign] of [
        [[[]], []], [[[ended!], []], []], [[[ended!], [ended!]], [its]],
        // What came in between is foreign as well, where the two hold nothing in common, and what went in between is not.
        [[[ended!], [other!]], [another]], [[[ended!, other!], [other!]], [another]],
    ] as ReadonlyArray<readonly [ReadonlyArray<readonly CatalogObject[]>, readonly string[]]>) {
        const left = [...readings];
        assert.deepEqual(await foreignIn(() => Promise.resolve(left.shift()!), isLive), foreign, JSON.stringify(readings));
        assert.deepEqual(left, [], 'read no more than that');
    }
});

// @lesson -- red with a cluster refused on one reading of it (scratchDatabase.ts, createScratchDatabase): a suite reads which databases there
// are, one beside it drops its own and ends, and the first, looking for that one's process, takes the cluster for somebody else's.
test('@lesson a suite that drops its database and ends as another looks for its process does not make that one refuse the cluster', { timeout: 60_000 }, async (t) => {
    const s = await createScratchDatabase({ install: false });
    const suite = spawn('sh', ['-c', 'read end'], { stdio: ['pipe', 'ignore', 'ignore'] });
    t.after(async () => {
        await s.sql.unsafe(`DROP DATABASE IF EXISTS "${name}"`);
        suite.stdin.end();
        await s.drop();
    });
    const name = `${SCRATCH_PREFIX}${suite.pid}_0a1b2c3d`;
    await s.sql.unsafe(`CREATE DATABASE "${name}"`);
    const { kill } = process;
    let looks = 0;
    // Its process is looked for once its database has been read, and is gone by then: the database went before it.
    t.mock.method(process, 'kill', (pid: number, signal?: string | number) => {
        if (pid !== suite.pid) return kill.call(process, pid, signal);
        looks += 1;
        execFileSync(process.execPath, ['--input-type=module', '-e', 'import postgres from \'postgres\'; const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} }); await sql.unsafe(process.argv[1]); await sql.end();',
            `DROP DATABASE IF EXISTS "${name}"`], { cwd: import.meta.dirname, env: { ...process.env, DATABASE_URL: maintenanceUrl() }, timeout: 30_000 });
        throw Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' });
    });
    await (await createScratchDatabase({ install: false })).drop();
    assert.equal(looks, 1);
});

// @lesson -- a role is the cluster's, and the suites share it: whether it is foreign is where what depends on it lives, in running suites'
// databases or not, so that the delivered grants' roles of a suite that turns the product on are no other suite's to refuse.
test('a role is a running suite\'s where everything that depends on it is in running suites\' scratch databases, or where a suite gave it its database\'s name and nothing depends on it; foreign otherwise: one thing elsewhere, in no database, or nothing at all', () => {
    const [running, leftover] = [`${SCRATCH_PREFIX}${LIVE}_0a1b2c3d`, `${SCRATCH_PREFIX}4243_0a1b2c3d`];
    const role = (within?: readonly string[], name = 'svc_core') => [{ kind: 'role', name, ...(within === undefined ? {} : { within }) }];
    assert.deepEqual(foreignObjects(role([running, `${SCRATCH_PREFIX}${LIVE}_4e5f6a7b`]), isLive), []);
    for (const within of [undefined, [], [leftover], [running, leftover], [running, 'somebody_else'], [running, ''], ['']]) {
        assert.deepEqual(foreignObjects(role(within), isLive), ['role svc_core'], JSON.stringify(within));
    }
    for (const within of [undefined, [], [running]]) assert.deepEqual(foreignObjects(role(within, leftover), isLive), []);
    for (const within of [[leftover], [running, 'somebody_else'], ['']]) assert.deepEqual(foreignObjects(role(within, running), isLive), [`role ${running}`], JSON.stringify(within));
});

// @lesson -- a role the suites share lives as long as a database holds a grant to it: given its own suite's database's name as that suite
// ends, it goes with the last database that holds one, and no suite after meets it with nothing that depends on it.
test('a role made with what depends on it in a scratch database is no other suite\'s to refuse; given that database\'s name, it outlives it while another suite\'s holds a grant to it, and goes with the last', { timeout: 60_000 }, async () => {
    const roles = async (sql: ScratchDatabase['sql']) => (await sql<Array<{ rolname: string }>>`SELECT rolname FROM pg_roles WHERE rolname IN (${made}, ${s.name})`).map(({ rolname }) => rolname);
    const made = `suite_role_${process.pid}`;
    const s = await createScratchDatabase({ install: false });
    const beside = await createScratchDatabase({ install: false });
    await s.sql.begin(async (tx) => {
        await tx.unsafe(`CREATE ROLE ${made}`);
        await tx.unsafe(`CREATE SCHEMA held AUTHORIZATION ${made}`);
    });
    await beside.sql.unsafe(`CREATE TABLE granted (); GRANT SELECT ON granted TO ${made}`);
    const third = await createScratchDatabase({ install: false });
    assert.deepEqual(await roles(third.sql), [made]);
    await s.sql.begin(async (tx) => {
        await tx.unsafe(`DROP OWNED BY ${made}`);
        await tx.unsafe(`ALTER ROLE ${made} RENAME TO "${s.name}"`);
    });
    await s.drop();
    assert.deepEqual(await roles(third.sql), [s.name], 'kept by the grant beside');
    await beside.drop();
    assert.deepEqual(await roles(third.sql), [], 'gone with the last database that held a grant to it');
    await third.drop();
});

// @lesson -- red with a right on a database read by the database its catalog row stands in (scratchDatabase.ts, catalogObjects): a role
// granted CONNECT on a running suite's scratch database, recorded in no database, is foreign, and a suite starting beside it refuses the
// cluster. A right on a database no suite runs makes its role foreign still. Each made in a transaction rolled back, which no suite sees.
test('a role whose one right is on a running suite\'s scratch database is that suite\'s; one with a right on a database that is no suite\'s is foreign', { timeout: 60_000 }, async () => {
    const s = await createScratchDatabase({ install: false });
    const role = s.name;
    const unmade = new Error('rolled back');
    try {
        for (const [database, foreign] of [[s.name, []], ['postgres', [`role ${role}`]]] as Array<[string, string[]]>) {
            await s.sql.begin(async (tx) => {
                await tx.unsafe(`CREATE ROLE "${role}"`);
                await tx.unsafe(`GRANT CONNECT ON DATABASE "${database}" TO "${role}"`);
                const rows = (await catalogObjects(tx)).filter((r) => r.kind === 'role' && r.name === role);
                assert.deepEqual(rows.map((r) => r.within), [[database]], `the right's database, ${database}`);
                assert.deepEqual(foreignObjects(rows, processIsLive), foreign, database);
                throw unmade;
            }).catch((error: unknown) => {
                if (error !== unmade) throw error;
            });
        }
    } finally {
        await s.drop();
    }
});

test('everything else initdb did not create is foreign, the prefix notwithstanding', () => {
    const rows = [
        { kind: 'database', name: 'somebody_else' },
        { kind: 'role', name: 'somebody' },
        { kind: 'role', name: `${SCRATCH_PREFIX}${LIVE}` },
        { kind: 'database', name: `${SCRATCH_PREFIX}${LIVE}` },
        { kind: 'database', name: `${SCRATCH_PREFIX}${LIVE}_0a1b2c3d_copy` },
        { kind: 'database', name: `${SCRATCH_PREFIX}${LIVE}_0A1B2C3D` },
        { kind: 'database', name: `${SCRATCH_PREFIX}0${LIVE}_0a1b2c3d` },
        { kind: 'database', name: `copy_of_${SCRATCH_PREFIX}${LIVE}_0a1b2c3d` },
    ];
    assert.deepEqual(foreignObjects(rows, isLive), rows.map((r) => `${r.kind} ${r.name}`));
});

test('the probe: this process is live, one that has exited is not, and a pid that names a group is no process', () => {
    assert.equal(processIsLive(process.pid), true);
    const exited = spawnSync('sh', ['-c', 'exit 0'], { timeout: 60_000 });
    assert.equal(exited.status, 0);
    assert.equal(processIsLive(exited.pid), false);
    for (const group of [0, -1, -process.pid]) assert.equal(processIsLive(group), false, String(group));
});

test("the product's client, asked for: a transaction at READ COMMITTED under a session's default of another level, where the suite's own client, which names no level, runs at that default", { timeout: 20_000 }, async (t) => {
    for (const [client, level] of [['product', 'read committed'], ['scratch', 'repeatable read']] as const) {
        const s = await createScratchDatabase({ client });
        t.after(() => s.drop());
        // In the session, whose default both clients set at its start (packages/db/src/index.ts, startupParameters); `fallback` says the
        // transaction took that same connection, the pool's one opened.
        await s.db.execute(sql`SET default_transaction_isolation = 'repeatable read'`);
        const [row] = await s.db.transaction((tx) => tx.execute<{ level: string; fallback: string }>(
            sql`SELECT current_setting('transaction_isolation') AS level, current_setting('default_transaction_isolation') AS fallback`));
        assert.deepEqual({ level: row.level, fallback: row.fallback }, { level, fallback: 'repeatable read' }, client);
    }
});
