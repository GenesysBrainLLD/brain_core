// The way back from an upgrade by the database's copy, as the server's guide gives it (deploy/README.md, section 6): its two blocks, the one
// that puts the copy back and the one that gives the way back up, run as they stand from every state a stop or a lost connection may leave,
// under a `kubectl` that runs, in the pod's place, the words after its `--`. Whatever the state, each ends with the database it is for under
// the product's name, open, and every other there still, closed, under a name of its own: none is dropped, by them or by any command of the
// page. The databases' names alone are the lesson's, of the harness's form. Needs a server and psql, as gate 13 does; `pg_restore`, whose
// release must be the server's, is the lesson's own, which makes the database a copy makes, or stops as the real one does on a server short of
// shared memory. And every `pg_restore` of the two guides that writes in a database is given what keeps it from asking that memory.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import postgres from 'postgres';
import { SCRATCH_PREFIX, maintenanceUrl } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { LESSON, heldWaiters } from '../../services/core/src/repositories/testing/waits.ts';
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
    // Told to stop at an error, as the page tells the real one: a database there already ends it before it touches it. What its sessions are
    // given is noted; and where one may make an index with several processes, it stops as the real one does in a container of 64 MB.
    program('pg_restore', `cat > /dev/null
given=$("$LESSON_PSQL" -U postgres -XAtqc "SELECT current_setting('max_parallel_maintenance_workers') || ' ' || current_setting('maintenance_work_mem')")
echo "restore $given" >> "$LESSON_DIR/asked"
[ "\${given% *}" = 0 ] || { echo 'pg_restore: error: could not execute query: ERROR:  could not resize shared memory segment' >&2; exit 1; }
"$LESSON_PSQL" -U postgres -v ON_ERROR_STOP=1 -Xqc 'CREATE DATABASE "${PRODUCT}"' -c "COMMENT ON DATABASE \\"${PRODUCT}\\" IS 'the copy'" || exit 1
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
/** The environment of a shell whose reader was given the copy, and the way back's number or none. */
function shell(way: string | null): NodeJS.ProcessEnv {
    const at = new URL(maintenanceUrl());
    return { ...process.env, PATH: `${dir}:${process.env['PATH'] ?? ''}`, LESSON_DIR: dir, LESSON_PSQL: process.env['GENESYSBRAIN_PSQL'] ?? 'psql', PGHOST: at.hostname, PGPORT: at.port, PGPASSWORD: decodeURIComponent(at.password),
        PGDATABASE: 'postgres', PGAPPNAME: LESSON, COPY: join(dir, 'copy'), ...(way === null ? {} : { WAY: way }) };
}
/** Lines of a shell's as its reader types them, run to their end; and those of one that goes on while another is typed. */
function typed(lines: string, way: string | null = WAY): Ran {
    const run = spawnSync('sh', ['-c', lines], { encoding: 'utf8', env: shell(way) });
    return { status: run.status, last: run.stdout.trim().split('\n').at(-1) ?? '', err: run.stderr };
}
const typing = (lines: string): Promise<Ran> => new Promise((resolve) => {
    const child = spawn('sh', ['-c', lines], { env: shell(WAY), stdio: ['ignore', 'pipe', 'pipe'] });
    let [out, err] = ['', ''];
    child.stdout.setEncoding('utf8').on('data', (text: string) => { out += text; });
    child.stderr.setEncoding('utf8').on('data', (text: string) => { err += text; });
    child.on('close', (status) => resolve({ status, last: out.trim().split('\n').at(-1) ?? '', err }));
});
/** Where a block's statements begin, past the line that opens them, and how many lines they are; and its command that sends them, its connection lost after the first `n`: they end there. */
const sqlFrom = (block: string): number => block.split('\n').findIndex((line) => line.endsWith("<<'EOF' &&")) + 1;
const sqlLines = (block: string): number => block.split('\n').indexOf('EOF') - sqlFrom(block);
function lost(block: string, n: number): string {
    const [lines, from] = [block.split('\n'), sqlFrom(block)];
    return [lines[from - 2], lines[from - 1]!.replace(/ &&$/, ''), ...lines.slice(from, from + n), 'EOF'].join('\n');
}
const flag = (name: string, on: boolean): void => { if (on) writeFileSync(join(dir, name), ''); else rmSync(join(dir, name), { force: true }); };

/** What the upgrade left, and nothing beside it: what it wrote is told by the database's comment, which a rename leaves. */
const upgraded = async (): Promise<void> => { await cleared(); await made(PRODUCT, 'the upgrade'); };
/** A connection to the database in use left idle, as the pooler keeps one once the core has stopped. */
const keptOpen = async (t: TestContext): Promise<void> => {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${PRODUCT}`;
    const idle = postgres(url.toString(), { max: 1, onnotice: () => {} });
    t.after(() => idle.end({ timeout: 1 }).catch(() => {}));
    await idle`SELECT 1`;
};
const keyLength = (): number => readFileSync(join(dir, 'secrets/ticket-key'), 'utf8').length;

/** What stands: the one database that is open, under the product's name, or none; and what each closed one holds, that of the upgrade first by its name. */
async function standing(): Promise<{ readonly inUse: string | null; readonly aside: readonly string[] }> {
    const all = await databases();
    const [inUse, ...others] = all.filter(({ open }) => open);
    assert.ok(others.length === 0 && (inUse === undefined || inUse.name === PRODUCT) && all.every(({ name, open }) => open || name !== PRODUCT), JSON.stringify(all));
    const [mine, rest] = [all.filter(({ name }) => name === UPGRADED), all.filter(({ name, open }) => !open && name !== UPGRADED)];
    return { inUse: inUse?.holds ?? null, aside: [...mine.map(({ holds }) => `under the number: ${holds}`), ...rest.map(({ holds }) => String(holds)).sort()] };
}

// @lesson -- red with a database dropped under the product's name, or with a block that takes up only from its own first state: what the
// upgrade left, or what was written since, is lost or left under a name nobody was told.
test('@lesson from every state a stop may leave, the way back goes on, or is given up, by one block of the guide, and every database stands', async (t) => {
    await upgraded();
    const written: string[] = [];
    const upgrade = 'under the number: the upgrade';
    /** A block run whole from what stands: how it ends, what the product runs on then, and all that is set aside, what was in use before among it. */
    const runs = async (what: string, block: string, inUse: string, aside: readonly string[]) => {
        rmSync(join(dir, 'asked'), { force: true });
        writeFileSync(join(dir, 'secrets/ticket-key'), 'the key before');
        const run = typed(block);
        assert.deepEqual([run.status, run.last], [0, block === BACK ? 'ready for the older release' : 'ready for the newer release'], `${what}: ${run.err}`);
        assert.deepEqual(await standing(), { inUse, aside: [...aside, ...[...written].sort()] }, what);
        const asked = readFileSync(join(dir, 'asked'), 'utf8');
        assert.match(asked, /^\S+ \S+ scale deployment\/core-api deployment\/core-worker --replicas=0\n.* wait --for=delete pod /, `${what}: the core stopped before a name changes`);
        assert.equal(/^restore (.*)$/m.exec(asked)?.[1], block === BACK ? '0 1GB' : undefined, `${what}: each index of the copy by one process, in memory of its own`);
        assert.equal(keyLength(), 43, `${what}: the ticket key made anew`);
    };
    const cutShort = (): void => { flag('cut', true); assert.equal(typed(BACK).status, 1, 'pg_restore cut short'); flag('cut', false); };

    await runs('given up with nothing set aside', GIVEN, 'the upgrade', []);
    await keptOpen(t);
    await runs('back, a connection idle on the database', BACK, 'the copy', [upgrade]);
    await admin.unsafe(`COMMENT ON DATABASE "${PRODUCT}" IS 'the copy, and what the core wrote since'`);
    await keptOpen(t);
    written.push('the copy, and what the core wrote since');
    await runs('back once more, the core having run on the database put back', BACK, 'the copy', [upgrade]);
    written.push('the copy');
    await keptOpen(t);
    await runs('given up once the block had ended, a connection idle on the database put back', GIVEN, 'the upgrade', []);
    cutShort();
    written.push('the copy');
    await runs('back, pg_restore cut short the time before', BACK, 'the copy', [upgrade]);
    written.push('the copy');
    await runs('given up', GIVEN, 'the upgrade', []);
    cutShort();
    written.push('the copy');
    await runs('given up, pg_restore cut short the time before', GIVEN, 'the upgrade', []);
});

// @lesson -- red with a block that does not take up where another run of it, or of the other, was cut: a database closed under the
// product's name and never opened again, or none under it.
test('@lesson a connection lost at any line of either block\'s statements: those of both go on from what stands then', async () => {
    const statements = (block: string): Ran => typed(lost(block, sqlLines(block)));
    const putBack = async (): Promise<void> => { await upgraded(); statements(BACK); await made(PRODUCT, 'the copy'); };
    const seen = new Set<string>();
    for (const [block, reach] of [[BACK, upgraded], [GIVEN, putBack]] as const) {
        // A line that ends no statement changes nothing where it is the last to come.
        const ends = block.split('\n').slice(sqlFrom(block)).slice(0, sqlLines(block)).flatMap((line, i) => (line.endsWith(';') ? [i + 1] : []));
        assert.ok(ends.length >= 3, 'the statements are read');
        for (const n of ends) {
            await reach();
            typed(lost(block, n));
            const stands = JSON.stringify((await databases()).map(({ name, open, holds }) => [name.replace(/_b\d+$/, '_b'), open, holds]));
            // A state is gone on from once, whichever line it was left at.
            if (seen.has(stands)) continue;
            seen.add(stands);
            assert.equal(statements(BACK).status, 0, stands);
            const back = await standing();
            assert.deepEqual([back.inUse, back.aside[0]], [null, 'under the number: the upgrade'], `back, from ${stands}`);
            await reach();
            typed(lost(block, n));
            assert.equal(statements(GIVEN).status, 0, stands);
            assert.equal((await standing()).inUse, 'the upgrade', `given up, from ${stands}`);
        }
    }
    assert.equal(seen.size, 8, 'the control: the two states they start from, and the six they leave one after another');
});

// @lesson -- red with a block that does not wait for another run's statements: each reads which names stand and then changes them, so that
// one whose connection was lost, at work still, gives another name to the database the next one has just put back.
test('@lesson of two runs at once, of one block or of both, the second waits for the statements of the first: each finds the names the other left', { timeout: 60_000 }, async (t) => {
    const holder = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    t.after(() => holder.end({ timeout: 1 }));
    const [{ key }] = await holder<[{ key: number }]>`SELECT hashtext(${PRODUCT}) AS key`;
    /** How many wait for this lock of the lesson's, and for no other suite's. */
    const waiting = async (): Promise<number> => (await heldWaiters(admin, 'postgres')).filter(({ locktype, objid }) => locktype === 'advisory' && objid === key >>> 0).length;
    for (const [first, second, inUse] of [[GIVEN, GIVEN, ['the upgrade']], [BACK, GIVEN, ['the upgrade', 'the copy']]] as const) {
        await upgraded();
        assert.equal(typed(BACK).status, 0);
        const stood = await databases();
        // The lesson holds the lock the two take: neither has read a name yet, nor changed one, once both are seen to wait for it. The second
        // is typed once the first waits: before its statements each makes the key, in one file, and looks at what is there.
        await holder`SELECT pg_advisory_lock(hashtext(${PRODUCT}))`;
        const runs: Array<Promise<Ran>> = [];
        let over = false;
        for (const block of [first, second]) {
            runs.push(typing(block));
            void runs.at(-1)!.then(() => { over = true; });
            while ((await waiting()) < runs.length) {
                assert.equal(over, false, 'one of them ended, and had waited for nobody');
                await new Promise((resolve) => { setTimeout(resolve, 5); });
            }
        }
        assert.deepEqual(await databases(), stood);
        await holder`SELECT pg_advisory_unlock(hashtext(${PRODUCT}))`;
        const ended = await Promise.all(runs);
        // Whichever was the first, none of the two leaves the upgrade's database under a name nobody was told, and one more run is all it takes.
        const names = (await databases()).filter(({ holds }) => holds === 'the upgrade').map(({ name }) => name);
        assert.ok(names.length === 1 && [PRODUCT, UPGRADED].includes(names[0]!), JSON.stringify([ended, await databases()]));
        assert.ok((inUse as readonly string[]).includes(String((await standing()).inUse)), JSON.stringify([ended, await databases()]));
        assert.equal(typed(GIVEN).status, 0);
        assert.equal((await standing()).inUse, 'the upgrade');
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
    assert.equal(typed(lost(BACK, sqlLines(BACK))).status, 0);
    for (const block of [BACK, GIVEN]) assert.deepEqual([typed(block, '7654321').status, (await databases()).map(({ name }) => name)], [3, [UPGRADED]]);
});

/** The commands of a text that have `pg_restore` write in a database, `--create` or a database named among its words, each on one line with what comes before it: one that only reads a copy has neither. */
const writing = (text: string): readonly string[] => text.replaceAll(/\s*\\\n\s*/g, ' ').split(/&&|\|\||[;|`\n]/).map((command) => command.trim())
    .filter((command) => /\bpg_restore\b.*?\s(?:--create|--dbname|-[A-Za-z]*[Cd])/.test(command));

// @lesson -- red with a block that puts a copy back and leaves its indexes to Postgres: on a server short of shared memory, as a container is
// unless told otherwise, or with no process to give, a copy that holds a large Space never comes back.
test('@lesson every pg_restore of the two guides that writes in a database has each index made by one process, in memory of its own', () => {
    assert.deepEqual(writing('pg_restore -f /dev/null "$B" && pg_restore -l "$B" | grep x; pg_restore -Cd one \\\n  "$B"\n`pg_restore` and `pg_restore --dbname=two`'),
        ['pg_restore -Cd one "$B"', 'pg_restore --dbname=two'], 'the control: those that write, wherever they stand');
    for (const page of ['deploy/README.md', 'docs/guide/install-mac.md']) {
        const found = writing(readFileSync(join(REPO, page), 'utf8'));
        assert.ok(found.length > 0, `${page} puts a copy back`);
        assert.deepEqual(found.filter((command) => !command.includes("PGOPTIONS='-c max_parallel_maintenance_workers=0 -c maintenance_work_mem=1GB' pg_restore ")), [], page);
    }
});

test('the page drops no database but by a name of one set aside; and what opens port 443 takes away the rule and the chain that what closes it puts, by the same words, whatever the host\'s interfaces', () => {
    const drops = readFileSync(join(REPO, 'deploy/README.md'), 'utf8').split('\n').filter((line) => /DROP\s+DATABASE|dropdb/i.test(line));
    assert.deepEqual(drops, ["kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -c 'DROP DATABASE genesysbrain_<the rest of its name>'"]);
    const [closes, opens] = [guideBlock('iptables-restore'), guideBlock('iptables -t raw -D PREROUTING -m')];
    const rule = (block: string, op: string): string | undefined => new RegExp(`iptables -t raw ${op} PREROUTING (.*?-j \\S+?)(?: 2> /dev/null.*|;.*)?$`, 'm').exec(block)?.[1];
    assert.deepEqual([rule(closes, '-C'), rule(closes, '-I')], [rule(opens, '-D'), rule(opens, '-D')]);
    assert.match(String(rule(opens, '-D')), / -j genesysbrain-back$/);
    assert.deepEqual([...new Set(`${closes}${opens}`.match(/genesysbrain-\w+/g))], ['genesysbrain-back']);
    assert.ok(!/ -i |route/.test(`${closes}${opens}`), 'no interface is named, and no route read');
});
