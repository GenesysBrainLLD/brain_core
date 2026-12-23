// The way back from an upgrade by the database's copy, as the server's guide gives it (deploy/README.md, section 6): its two blocks, the one
// that puts the copy back and the one that gives the way back up, run as they stand from every state a stop or a lost connection may leave,
// under a `kubectl` that runs, in the pod's place, the words after its `--`. Whatever the state, each ends with the database it is for under
// the product's name, open, and every other there still, closed, under a name of its own: none is dropped, by them or by any command of the
// page. The databases' names alone are the lesson's, of the harness's form. Needs a server and psql, as gate 13 does; `pg_restore`, whose
// release must be the server's, is the lesson's own, which makes the database a copy makes.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { SCRATCH_PREFIX, maintenanceUrl } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { guideBlock } from './testing/guide.ts';
import { REPO } from './testing/manifests.ts';

/** The product's own name in the lesson, and those of what is set aside: the page's, each written as the harness writes a scratch database's. */
const OWN = `${SCRATCH_PREFIX}${process.pid}_`;
const PRODUCT = `${OWN}00000000`;
const WAY = '1234567';
const [UPGRADED, ANOTHER] = [`${OWN}a${WAY}`, `${OWN}a7654321`];
const NAMES: Readonly<Record<string, string>> = { '': PRODUCT, _upgraded_: `${OWN}a`, _restored_: `${OWN}b`, '\\_upgraded': `${OWN.replaceAll('_', '\\_')}a` };
const [BACK, GIVEN] = ["echo 'ready for the older release'", "echo 'ready for the newer release'"].map((end) => guideBlock(end)
    .replace(/genesysbrain(_upgraded_|_restored_|\\_upgraded|)/g, (_, kind: string) => NAMES[kind]!).replaceAll('<installation>', '"$LESSON_DIR"')) as [string, string];

let admin: postgres.Sql;
let dir: string;

before(() => {
    admin = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    dir = mkdtempSync(join(tmpdir(), 'way-back-'));
    mkdirSync(join(dir, 'secrets'));
    const program = (name: string, text: string) => writeFileSync(join(dir, name), `#!/bin/sh\n${text}`, { mode: 0o755 });
    // The core's stop is noted, and may be refused; what is said of each command is its first word.
    program('kubectl', `case "$*" in
*' scale '*|*' wait '*) echo "$*" >> "$LESSON_DIR/asked"; [ ! -e "$LESSON_DIR/stays" ] ;;
*) while [ "$1" != -- ]; do shift; done; shift; case "$1" in psql) shift; exec "$LESSON_PSQL" "$@" ;; *) exec "$@" ;; esac ;;
esac
`);
    program('pg_restore', `cat > /dev/null
echo restore >> "$LESSON_DIR/asked"
"$LESSON_PSQL" -U postgres -Xqc 'CREATE DATABASE "${PRODUCT}"' -c "COMMENT ON DATABASE \\"${PRODUCT}\\" IS 'the copy'" || exit 1
[ ! -e "$LESSON_DIR/cut" ] || { echo 'pg_restore: error: could not read from input file: end of file' >&2; exit 1; }
`);
    // Each moment another, as a database set aside is named after, of the digits a scratch database's name has.
    program('date', `n=$(cat "$LESSON_DIR/moment" 2> /dev/null || echo 0); n=$((n + 1)); echo $n > "$LESSON_DIR/moment"; printf '%07d\\n' $n\n`);
    writeFileSync(join(dir, 'copy'), '');
});
after(async () => {
    await cleared();
    await admin.end({ timeout: 5 });
    rmSync(dir, { recursive: true, force: true });
});

type Database = { readonly name: string; readonly open: boolean; readonly holds: string | null };
const databases = (): Promise<Database[]> => admin<Database[]>`SELECT datname AS name, datallowconn AS open, shobj_description(oid, 'pg_database') AS holds FROM pg_database WHERE starts_with(datname, ${OWN}) ORDER BY datname`;
const cleared = async (): Promise<void> => { for (const { name } of await databases()) await admin.unsafe(`DROP DATABASE "${name}" WITH (FORCE)`); };
const made = async (name: string, holds: string): Promise<void> => { await admin.unsafe(`CREATE DATABASE "${name}"`); await admin.unsafe(`COMMENT ON DATABASE "${name}" IS '${holds}'`); };

type Ran = { readonly status: number | null; readonly last: string; readonly err: string };
/** Lines of a shell's as its reader types them, the way back's number and the copy given, or not. */
function typed(lines: string, way: string | null = WAY): Ran {
    const at = new URL(maintenanceUrl());
    const env = { ...process.env, PATH: `${dir}:${process.env['PATH'] ?? ''}`, LESSON_DIR: dir, LESSON_PSQL: process.env['GENESYSBRAIN_PSQL'] ?? 'psql', PGHOST: at.hostname, PGPORT: at.port, PGPASSWORD: decodeURIComponent(at.password),
        PGDATABASE: 'postgres', COPY: join(dir, 'copy'), ...(way === null ? {} : { WAY: way }) };
    const run = spawnSync('sh', ['-c', lines], { encoding: 'utf8', env });
    return { status: run.status, last: run.stdout.trim().split('\n').at(-1) ?? '', err: run.stderr };
}
/** How many lines of SQL a block sends; and its command that sends them, its connection lost after the first `n`: they end there. */
const sqlLines = (block: string): number => block.split('\n').indexOf('EOF') - block.split('\n').indexOf('BEGIN;');
function lost(block: string, n: number): string {
    const lines = block.split('\n');
    const from = lines.indexOf('BEGIN;');
    return [lines[from - 2], lines[from - 1]!.replace(/ &&$/, ''), ...lines.slice(from, from + n), 'EOF'].join('\n');
}
const flag = (name: string, on: boolean): void => { if (on) writeFileSync(join(dir, name), ''); else rmSync(join(dir, name), { force: true }); };

/** What the upgrade left, and nothing beside it: what it wrote is told by the database's comment, which a rename leaves. */
const upgraded = async (): Promise<void> => { await cleared(); await made(PRODUCT, 'the upgrade'); writeFileSync(join(dir, 'secrets/ticket-key'), 'the key before'); };
/** Each state a stop may leave, by how it is come to, and what the block that was cut had set aside by then beside the database the upgrade left. */
const STATES: ReadonlyArray<readonly [string, () => Promise<void>, readonly string[]]> = [
    ['nothing run yet', upgraded, []],
    ['the connection lost once the database is set aside', async () => { await upgraded(); assert.equal(typed(lost(BACK, sqlLines(BACK))).status, 0); }, []],
    ['pg_restore cut short, its database made', async () => { await upgraded(); flag('cut', true); assert.equal(typed(BACK).status, 1); flag('cut', false); }, ['the copy']],
    ['the block ended', async () => { await upgraded(); assert.equal(typed(BACK).status, 0); }, ['the copy']],
    ['the core run on the database put back, and that one written in', async () => {
        await upgraded();
        typed(BACK);
        await admin.unsafe(`COMMENT ON DATABASE "${PRODUCT}" IS 'the copy, and what was written since'`);
    }, ['the copy, and what was written since']],
    ['put back twice, then given up, and put back again', async () => { await upgraded(); for (const block of [BACK, BACK, GIVEN, BACK]) assert.equal(typed(block).status, 0); }, ['the copy', 'the copy', 'the copy']],
];
const keyLength = (): number => readFileSync(join(dir, 'secrets/ticket-key'), 'utf8').length;

// @lesson -- red with a database dropped under the product's name, or with a block that takes up only from its own first state: what the
// upgrade left, or what was written since, is lost or left under a name nobody was told.
test('@lesson from every state a stop may leave, the way back goes on, or is given up, by one block of the guide, and every database stands', async () => {
    for (const [what, reach, aside] of STATES) {
        for (const [block, end, holds, others] of [[BACK, 'ready for the older release', 'the copy', ['the upgrade', ...aside]], [GIVEN, 'ready for the newer release', 'the upgrade', aside]] as const) {
            await reach();
            rmSync(join(dir, 'asked'), { force: true });
            const run = typed(block);
            assert.deepEqual([run.status, run.last], [0, end], `${what}: ${run.err}`);
            const stand = await databases();
            assert.deepEqual(stand.filter(({ open }) => open), [{ name: PRODUCT, open: true, holds }], `${what}: what the product runs on`);
            assert.deepEqual(stand.filter(({ open }) => !open).map((held) => held.holds).sort(), [...others].sort(), `${what}: what is set aside`);
            assert.equal(stand.find((held) => held.holds === 'the upgrade')?.name, block === BACK ? UPGRADED : PRODUCT, what);
            assert.match(readFileSync(join(dir, 'asked'), 'utf8'), /^\S+ \S+ scale deployment\/core-api deployment\/core-worker --replicas=0\n.* wait --for=delete pod /, 'the core stopped before a name changes');
            assert.equal(keyLength(), 43, 'the ticket key made anew');
        }
    }
});

// @lesson -- red with the statements of a block committed one by one: a connection lost between two leaves the database closed, or no
// database under the product's name.
test('@lesson a connection lost at any line of either block\'s statements leaves every database under its name, open or closed as it was', async () => {
    for (const [block, reach] of [[BACK, upgraded], [GIVEN, async () => { await upgraded(); typed(BACK); }]] as const) {
        await reach();
        const stood = await databases();
        assert.ok(sqlLines(block) > 8, 'the statements are read');
        for (let n = 1; n < sqlLines(block); n += 1) {
            typed(lost(block, n));
            assert.deepEqual(await databases(), stood, `after ${n} lines`);
        }
        typed(lost(block, sqlLines(block)));
        assert.notDeepEqual(await databases(), stood, 'the control: whole, they change names');
    }
});

test('neither block touches a database where the core does not stop, where the ticket key is not made, where another way back left one, or with no number given', async () => {
    await upgraded();
    const untouched = await databases();
    const program = (name: string) => writeFileSync(join(dir, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    for (const block of [BACK, GIVEN]) {
        flag('stays', true);
        assert.notEqual(typed(block).status, 0);
        flag('stays', false);
        for (const name of ['head', 'base64']) {
            program(name);
            assert.notEqual(typed(block).status, 0, `${name} fails`);
            assert.equal(keyLength(), 0, 'no key, and the core would refuse to start on it');
            rmSync(join(dir, name));
        }
        const none = typed(block, null);
        assert.deepEqual([none.status !== 0, /WAY/.test(none.err)], [true, true]);
        assert.deepEqual(await databases(), untouched);
    }
    // One of months before beside the one good database; then this way back's own, asked for by another number.
    await made(ANOTHER, 'months old');
    for (const block of [BACK, GIVEN]) {
        const refused = typed(block);
        assert.deepEqual([refused.status, refused.err.includes(`${ANOTHER} is there, of another way back: no database is changed`)], [3, true]);
        assert.equal((await databases()).find(({ name }) => name === PRODUCT)?.holds, 'the upgrade');
    }
    await admin.unsafe(`DROP DATABASE "${ANOTHER}"`);
    typed(lost(BACK, sqlLines(BACK)));
    for (const block of [BACK, GIVEN]) assert.deepEqual([typed(block, '7654321').status, (await databases()).map(({ name }) => name)], [3, [UPGRADED]]);
});

test('the page drops no database but by a name of one set aside, and says so of each', () => {
    const drops = readFileSync(join(REPO, 'deploy/README.md'), 'utf8').split('\n').filter((line) => /DROP\s+DATABASE|dropdb/i.test(line));
    assert.deepEqual(drops, ["kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -c 'DROP DATABASE genesysbrain_<the rest of its name>'"]);
});
