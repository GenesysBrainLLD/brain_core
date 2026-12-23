// The operator's reader of the audits the guide gives the rehearsal (deploy/example/rehearsal/audits.sh), run whole on a database of the
// suite's own under a `kubectl` that runs, in the pod's place, the words after its `--`: each row of the two tables of the project it is
// asked of, in their order, every column by its name; an id of another form refused before anything is asked; and its role
// (audits-role.sql), made and dropped by the guide's own lines, which reads those two tables and can do nothing else. Needs a server, as
// the repository suites do, and psql (GENESYSBRAIN_PSQL), as gate 13.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { guideBlock } from './testing/guide.ts';
import { REPO } from './testing/manifests.ts';

const EXAMPLE = join(REPO, 'deploy/example/rehearsal');
const PROJECT = `prj_${'a1'.repeat(12)}`;
const ANOTHER = `prj_${'b2'.repeat(12)}`;
const KEY = `key_${'c3'.repeat(12)}`;

type Ran = { readonly status: number | null; readonly out: string; readonly err: string };
let held: ScratchDatabase;
let dir: string;
let env: NodeJS.ProcessEnv;

/** A line of a shell's, the stand-in for `kubectl` first on its PATH, its own zone another than UTC. */
function shell(line: string, args: readonly string[] = []): Ran {
    const run = spawnSync('sh', ['-c', line, 'sh', ...args], { encoding: 'utf8', env });
    return { status: run.status, out: run.stdout, err: run.stderr };
}
const reader = (...args: string[]): Ran => shell('"$REHEARSAL/audits.sh" "$@"', args);
/** A statement as the reader's role, from its own session. */
const asReader = (sql: string): Ran => shell(`kubectl exec database-0 -- psql --username=rehearsal_audits --no-psqlrc --tuples-only --no-align --set=ON_ERROR_STOP=1 --command="$1"`, [sql]);
const asked = (): string[] => readFileSync(join(dir, 'asked'), 'utf8').split('\n').filter((line) => line !== '');

before(async () => {
    held = await createScratchDatabase();
    dir = mkdtempSync(join(tmpdir(), 'rehearsal-audits-'));
    const at = new URL(maintenanceUrl());
    const password = randomBytes(18).toString('hex');
    env = {
        ...process.env, PATH: `${dir}:${process.env['PATH'] ?? ''}`, REHEARSAL: EXAMPLE, PGHOST: at.hostname, PGPORT: at.port, PGTZ: 'Asia/Tokyo',
        LESSON_DIR: dir, LESSON_DB: held.name, LESSON_PSQL: process.env['GENESYSBRAIN_PSQL'] ?? 'psql', LESSON_SUPERUSER: decodeURIComponent(at.password), LESSON_ROLE: password,
    };
    writeFileSync(join(dir, 'asked'), '');
    writeFileSync(join(dir, 'kubectl'), `#!/bin/sh
printf '%s\\n' "$*" >> "$LESSON_DIR/asked"
given=no
while [ "$1" != -- ]; do case "$1" in -i|--stdin) given=yes ;; esac; shift; done
shift 2
if [ $given = yes ]; then cat > "$LESSON_DIR/sql"; else : > "$LESSON_DIR/sql"; fi
case "$*" in *--username=rehearsal_audits*) PGPASSWORD=$LESSON_ROLE ;; *) PGPASSWORD=$LESSON_SUPERUSER ;; esac
export PGPASSWORD
exec "$LESSON_PSQL" "$@" --dbname="$LESSON_DB" < "$LESSON_DIR/sql"
`, { mode: 0o755 });
    const made = shell(guideBlock('audits-role.sql'));
    assert.deepEqual([made.status, made.err], [0, '']);
    const [role] = await held.sql<Array<{ rolpassword: string | null; rolsuper: boolean; rolcreaterole: boolean; rolcreatedb: boolean; rolbypassrls: boolean }>>`
        SELECT rolpassword, rolsuper, rolcreaterole, rolcreatedb, rolbypassrls FROM pg_catalog.pg_authid WHERE rolname = 'rehearsal_audits'`;
    assert.deepEqual({ ...role }, { rolpassword: null, rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolbypassrls: false }, 'no password, no right of its own');
    // A server that asks every session for one, as the CI's does, lets a role of none in nowhere: the lesson's own, gone with the role.
    await held.sql.unsafe(`ALTER ROLE rehearsal_audits PASSWORD '${password}'`);

    const time = (second: string) => `2026-12-17T10:00:${second}Z`;
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    await held.sql`INSERT INTO core.users (subject) VALUES ('owner')`;
    for (const [project, first] of [[PROJECT, 1], [ANOTHER, 6]] as const) {
        const [{ incarnation_id: incarnation }] = await held.sql<[{ incarnation_id: string }]>`
            INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, 'owner', ${project}) RETURNING incarnation_id`;
        // Of one second, the later id written first; a row of another action; a release before them all.
        await held.sql`INSERT INTO core.audit_logs (id, project_id, actor_kind, actor_id, action, target_collection, target_doc_path, after_state, occurred_at) VALUES
            (${id(first + 2)}, ${project}, 'api_key', ${KEY}, 'served_in_clear', 'search', ${`key:${KEY}:rows`}, 'rows 2 writings 3 results 2', ${time('02.5')}),
            (${id(first + 1)}, ${project}, 'subject', 'a "reader", ''quoted''', 'served_in_clear', 'search', 'edge-mcp:rows', 'rows 1 writings 1 results 1', ${time('02.5')}),
            (${id(first + 3)}, ${project}, 'subject', 'owner', 'app_created', 'apps', 'apps/app_1', null, ${time('01')})`;
        await held.sql`INSERT INTO core.release_audits (id, project_ref, project_incarnation_id, actor_kind, actor_id, released_to, tags, destination, occurred_at, expires_at) VALUES
            (${id(first)}, ${project}, ${incarnation}, 'api_key', ${KEY}, ${`key:${KEY}:rows`}, ${['[PERSON_00000000000000a1]', '[PERSON_00000000000000b2]']}, 'a-model', ${time('01.25')}, '2027-12-17T10:00:00Z')`;
    }
});

after(async () => {
    await held?.sql.unsafe('BEGIN; DROP OWNED BY rehearsal_audits; DROP ROLE rehearsal_audits; COMMIT').simple().catch(() => held.sql.unsafe('ROLLBACK').catch(() => {}));
    await held?.drop();
    if (dir !== undefined) rmSync(dir, { recursive: true, force: true });
});

test('the reader prints one JSON object a row, of a project\'s clear served and of its releases, by their time in UTC and then their id, each column by its name beside its table\'s; none of another action\'s or another project\'s', async () => {
    const { status, out, err } = reader(PROJECT);
    assert.deepEqual([status, err], [0, '']);
    const rows = out.trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.deepEqual(rows.map((r) => [r['table'], r['id'], r['occurred_at']]), [
        ['release_audits', '00000000-0000-4000-8000-000000000001', '2026-12-17T10:00:01.25+00:00'],
        ['audit_logs', '00000000-0000-4000-8000-000000000002', '2026-12-17T10:00:02.5+00:00'],
        ['audit_logs', '00000000-0000-4000-8000-000000000003', '2026-12-17T10:00:02.5+00:00'],
    ]);
    const columns = async (table: string) => (await held.sql<Array<{ name: string }>>`SELECT column_name AS name FROM information_schema.columns WHERE table_schema = 'core' AND table_name = ${table}`).map((c) => c.name);
    for (const row of rows) assert.deepEqual(Object.keys(row).sort(), ['table', ...await columns(String(row['table']))].sort());
    assert.deepEqual(['actor_kind', 'actor_id', 'released_to', 'tags', 'destination'].map((c) => rows[0]?.[c]), ['api_key', KEY, `key:${KEY}:rows`, ['[PERSON_00000000000000a1]', '[PERSON_00000000000000b2]'], 'a-model']);
    assert.deepEqual(['actor_kind', 'actor_id', 'action', 'target_collection', 'target_doc_path', 'after_state'].map((c) => rows[1]?.[c]), ['subject', 'a "reader", \'quoted\'', 'served_in_clear', 'search', 'edge-mcp:rows', 'rows 1 writings 1 results 1']);
    const none = reader(`prj_${'0'.repeat(24)}`);
    assert.deepEqual([none.status, none.out], [0, ''], 'a project of no row');
});

// @lesson -- red without psql told to stop at an error: a second making rolls back and ends 0, as though the role had been made.
test('@lesson the role is made once: made again, the guide\'s command ends with the error that stopped it, and the role is as it was', () => {
    const again = shell(guideBlock('audits-role.sql'));
    assert.deepEqual([again.status, /^ERROR: {2}role "rehearsal_audits" already exists$/m.test(again.err)], [3, true]);
    assert.deepEqual(asReader('SELECT 1 FROM core.audit_logs LIMIT 1'), { status: 0, out: '1\n', err: '' });
});

// @lesson -- red with the id written into the statement: what an argument holds would be read as SQL.
test('the project\'s id is the statement\'s parameter, never its text; one of another form, and any other line, is refused before anything is asked', () => {
    reader(PROJECT);
    assert.ok(!readFileSync(join(dir, 'sql'), 'utf8').includes('prj_'));
    assert.match(asked().at(-1) ?? '', new RegExp(` --set=project=${PROJECT}$`));
    const before = asked().length;
    for (const args of [[], [''], ['prj_x'], [`${PROJECT} `], [`${PROJECT}\n`], [PROJECT.toUpperCase()], [`prj_${'g'.repeat(24)}`], [`${PROJECT}0`], [`${PROJECT.slice(0, -1)}'`], ['--version'], [PROJECT, PROJECT]]) {
        const { status, out, err } = reader(...args);
        assert.deepEqual([status, out, /^usage: audits\.sh /.test(err)], [2, '', true], JSON.stringify(args));
    }
    assert.equal(asked().length, before, 'nothing asked of the cluster');
});

test('the reader\'s role reads those two tables and no other, and writes nothing, whatever its session sets', async () => {
    const rights = await held.sql<Array<{ held: string }>>`
        SELECT pg_catalog.format('%s %s', p.kind, c.oid::pg_catalog.regclass) AS held FROM pg_catalog.pg_class c, unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) AS p(kind)
        WHERE c.relkind IN ('r', 'p', 'v', 'm', 'f') AND c.relnamespace::pg_catalog.regnamespace::text NOT IN ('pg_catalog', 'information_schema') AND has_table_privilege('rehearsal_audits', c.oid, p.kind) ORDER BY 1`;
    assert.deepEqual(rights.map((r) => r.held), ['SELECT core.audit_logs', 'SELECT core.release_audits']);
    assert.deepEqual([asReader('SELECT count(*) FROM core.audit_logs').status, asReader('SHOW default_transaction_read_only').out], [0, 'on\n']);
    assert.match(asReader('SELECT 1 FROM core.projects').err, /permission denied for table/);
    const writes = ['DELETE FROM core.audit_logs', "UPDATE core.release_audits SET destination = 'another'", "INSERT INTO core.users (subject) VALUES ('x')", 'CREATE TABLE core.mine (a int)'];
    for (const write of writes) {
        assert.match(asReader(write).err, /in a read-only transaction/, write);
        assert.match(asReader(`SET transaction_read_only = off; ${write}`).err, /permission denied|must be owner/, write);
    }
});

// @lesson -- red with psql going on after a statement that failed: it ends 0 with no line, which reads as an audit that holds none.
test('a read that fails ends the reader with an error and no line, the role let in and refused a table, or not there at all; the guide\'s removal drops it with its rights', async () => {
    await held.sql.unsafe('REVOKE SELECT ON core.release_audits FROM rehearsal_audits');
    const refused = reader(PROJECT);
    assert.deepEqual([refused.status !== 0, refused.out, /permission denied/.test(refused.err)], [true, '', true]);

    const [drop = ''] = /^kubectl -n genesysbrain exec database-0 .*\\\n.*DROP ROLE rehearsal_audits'$/m.exec(guideBlock('DROP ROLE rehearsal_audits')) ?? [];
    const dropped = shell(drop);
    assert.deepEqual([dropped.status, dropped.err], [0, '']);
    assert.equal((await held.sql`SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'rehearsal_audits'`).length, 0);
    const gone = reader(PROJECT);
    assert.deepEqual([gone.status !== 0, gone.out], [true, '']);
});
