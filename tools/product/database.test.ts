// Which database a start opens for its folder, and what it refuses of the server's (database.ts), asked as the command asks it, on folders as a
// start leaves them (testing/startedFolder.ts), but for what each says of a database; and by its own program, its disk full or itself killed
// at each file it writes (testing/cutShort.ts). The command is other suites' (up.test.ts, up.refused.test.ts). Needs a server: DATABASE_URL,
// or the pinned one (tools/db-up). TEST MATERIAL ONLY.
//
// @lesson -- red where a folder that has come up on no database comes up on one that holds what other keys than its own have wrapped, or is
// kept from its own; where one whose database's name or address is lost comes up on another; where what is refused is left changed; or where
// a full disk, or a file that cannot be read, is told as another's refusal or by a stack, or a run cut short keeps the next one from its end.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { DELIVERED_ROLES, clusterLock, createScratchDatabase, maintenanceUrl, type ScratchDatabase } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import { DATABASE_NAME_VARIABLE, DatabaseRefused, ensureDatabase, type EnsuredDatabase } from './database.ts';
import { certifiedIn } from './folder.ts';
import { CUT_SHORT, type CutShort } from './testing/cutShort.ts';
import { takeDown } from './testing/productDatabase.ts';
import { filesOf, startedFolders, type StartedFolders } from './testing/startedFolder.ts';

const WAITS = { timeout: 60_000 };
const NOW = Math.floor(Date.now() / 1000);
/** The kid of a key that no folder here holds. */
const ANOTHERS = createHash('sha256').update('TEST the key of another folder').digest('base64url');

let rolesHeld: (() => Promise<void>) | undefined;
let scratch: ScratchDatabase;
/** A second database of the suite's, by a name of its own, which each lesson finds not there. */
let elsewhere: string;
let folders: StartedFolders;
before(async () => {
    rolesHeld = await clusterLock(DELIVERED_ROLES, 'beside');
    scratch = await createScratchDatabase({ install: false });
    elsewhere = `${scratch.name.slice(0, -8)}${'1'.repeat(8)}`;
    folders = startedFolders();
});
after(async () => {
    folders?.close();
    if (scratch !== undefined) await takeDown(scratch);
    await rolesHeld?.();
});

const dropElsewhere = () => scratch.sql.unsafe(`DROP DATABASE IF EXISTS "${elsewhere}" WITH (FORCE)`);

/** A folder whose material is made, and what it holds of a database: each of its two files, by its text, or none. */
function folderWith(texts: { readonly database?: string; readonly 'database-url'?: string }): string {
    const folder = folders.startedAt(NOW);
    rmSync(join(folder, 'database'));
    for (const [name, text] of Object.entries(texts)) writeFileSync(join(folder, name), text, { mode: 0o600 });
    return folder;
}

/** What a folder says of a database: each of its two files, its text and its permissions, and whatever else is there beside its material. */
const saysOf = (folder: string) => Object.fromEntries(filesOf(folder).filter((file) => !file.startsWith('material/'))
    .map((file) => [file, [readFileSync(join(folder, file), 'utf8'), statSync(join(folder, file)).mode & 0o777]]));

/** The step as the command asks it, in an environment that names the suite's database, or as it is given. */
async function ensured(folder: string, given: Readonly<Record<string, string>> = {}): Promise<EnsuredDatabase['how']> {
    const kept = { ...process.env };
    Object.assign(process.env, { DATABASE_URL: maintenanceUrl(), [DATABASE_NAME_VARIABLE]: scratch.name, ...given });
    try {
        const { name, server, how } = await ensureDatabase(folder, join(folder, 'database-url'));
        const address = new URL(readFileSync(join(folder, 'database-url'), 'utf8').trim());
        assert.deepEqual(saysOf(folder), { database: [`${name}\n`, 0o600], 'database-url': [`${address}\n`, 0o600] });
        assert.deepEqual([address.pathname, address.host, address.username], [`/${name}`, server, 'svc_core']);
        return how;
    } finally {
        delete process.env[DATABASE_NAME_VARIABLE];
        Object.assign(process.env, kept);
    }
}

/** The step refused, by its words, no secret of the server's or of the folder's among them, and nothing of the folder or of the suite's database changed. */
async function refused(folder: string, said: string | RegExp, given: Readonly<Record<string, string>> = {}): Promise<void> {
    const was = [saysOf(folder), await wrapped()];
    await assert.rejects(ensured(folder, given), (error: unknown) => {
        assert.ok(error instanceof DatabaseRefused, String(error));
        if (typeof said === 'string') assert.equal(error.message, said);
        else assert.match(error.message, said);
        assert.ok(!error.message.includes('TEST the password'), error.message);
        return true;
    });
    assert.deepEqual([saysOf(folder), await wrapped()], was);
}

/** The keys that have wrapped what the suite's database holds, by their kids; null where it has no schema. */
const wrapped = async (): Promise<readonly string[] | null> => {
    const [table] = await scratch.sql<Array<{ there: boolean }>>`SELECT to_regclass('core.enclave_wraps') IS NOT NULL AS there`;
    return table?.there ? (await scratch.sql<Array<{ key_id: string }>>`SELECT key_id FROM core.enclave_wraps ORDER BY key_id`).map(({ key_id: kid }) => kid) : null;
};
/** The suite's database holds one wrap by each of these keys, and no other. */
const wrappedBy = (...kids: readonly string[]) => scratch.sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = replica`;
    await tx`DELETE FROM core.enclave_wraps`;
    for (const kid of kids) await tx`INSERT INTO core.enclave_wraps (project_id, purpose, scope, counter, key_id, ciphertext) VALUES ('prj_TEST', 1, '', 0, ${kid}, ${Buffer.alloc(60)})`;
});
const kidOf = (folder: string) => certifiedIn(folder).secrets.wrapKeys.keys[0]!.kid;

test('a folder that has come up on no database takes one that is empty, or that holds nothing wrapped, and refuses one that holds what other keys than its own have wrapped, neither of the two changed', WAITS, async () => {
    assert.equal(await ensured(folderWith({})), 'made');
    assert.deepEqual(await wrapped(), []);
    assert.equal(await ensured(folderWith({})), 'found');
    await wrappedBy(ANOTHERS);
    // One whose first run left the file that names its database empty is told the same: that file does not name this one.
    for (const folder of [folderWith({}), folderWith({ database: '\n' })]) {
        await refused(folder, `the database ${scratch.name} holds what the keys of another folder have wrapped, and this one's open none of it; nothing of it is changed. `
            + `Its own folder starts it. For this one, give ${DATABASE_NAME_VARIABLE} the name of an empty one, or none, and one is made`);
    }
});

test('after a first run cut short: its database not made yet, or its schema made, it goes on; the name of one that holds another\'s kept, it is refused, by what to do of that name, until it does it', WAITS, async (t) => {
    t.after(dropElsewhere);
    assert.equal(await ensured(folderWith({ database: `${elsewhere}\n` })), 'made');
    assert.equal(await ensured(folderWith({ database: `${elsewhere}\n` })), 'found');
    await wrappedBy(ANOTHERS);
    // Its address not written yet, or cut short as it was, so that it names no database.
    for (const address of [{}, { 'database-url': '' }, { 'database-url': 'postgresql://svc_core:TEST@127.0.0.1:1/\n' }]) {
        const folder = folderWith({ database: `${scratch.name}\n`, ...address });
        const file = join(folder, 'database');
        for (const time of ['', 'again']) {
            await refused(folder, `the database ${scratch.name} holds what the keys of another folder have wrapped, and this one's open none of it; nothing of it is changed. Where this folder came up on it before, `
                + `put its material back from its latest copy. Where it never did, '${file}' names the wrong one: write in it the name of this folder's own or, where it never had one, remove it, and one is made; `
                + 'then run this again', time === '' ? {} : { [DATABASE_NAME_VARIABLE]: elsewhere });
        }
        writeFileSync(file, `${elsewhere}\n`);
        assert.equal(await ensured(folder), 'found', 'its own written there');
    }
    const never = folderWith({ database: `${scratch.name}\n` });
    rmSync(join(never, 'database'));
    assert.equal(await ensured(never, { [DATABASE_NAME_VARIABLE]: elsewhere }), 'found', 'the wrong one removed');
});

test('a folder that has come up finds the database it came up on: by its address where the file that names it is lost or empty, whatever the environment names; and by its keys where the address is, or both are and the environment names it, those of others beside them or not', WAITS, async (t) => {
    t.after(dropElsewhere);
    const folder = folderWith({});
    await wrappedBy();
    await ensured(folder);
    const said = saysOf(folder);
    // It holds the folder's own, another's beside them, and at last another's alone: whatever it holds, an address in the folder is of the one it came up on.
    for (const kids of [[kidOf(folder)], [kidOf(folder), ANOTHERS], [ANOTHERS]]) {
        await wrappedBy(...kids);
        for (const lose of [rmSync, (file: string) => writeFileSync(file, '\n')]) {
            lose(join(folder, 'database'));
            assert.equal(await ensured(folder, { [DATABASE_NAME_VARIABLE]: elsewhere }), 'found');
            assert.deepEqual(saysOf(folder), said);
        }
        if (!kids.includes(kidOf(folder))) continue;
        for (const lost of [['database-url'], ['database-url', 'database']]) {
            for (const name of lost) rmSync(join(folder, name));
            assert.equal(await ensured(folder), 'found', lost.join(' and '));
            assert.deepEqual(saysOf(folder), said);
        }
        writeFileSync(join(folder, 'database-url'), '');
        assert.equal(await ensured(folder), 'found', 'its address emptied');
        assert.deepEqual(saysOf(folder), said);
    }
});

test('refused by the name it is given, by what gives it, no secret said, and where to write the right one: the folder\'s file, an address that names no database or is none; and the environment, whose name the folder does not keep', WAITS, async () => {
    const is = (by: string, name: string) => `the database's name is lower case letters, digits and _, 63 at most, and ${by} gives ${JSON.stringify(name)}`;
    const inFile = (folder: string) => `: write the name of this folder's own in '${join(folder, 'database')}', and run this again`;
    for (const name of ['No-Name', '1st', 'x'.repeat(64)]) {
        const folder = folderWith({ database: `${name}\n` });
        await refused(folder, is(join(folder, 'database'), name) + inFile(folder));
    }
    for (const [address, name] of [['postgresql://svc_core:TEST the password@127.0.0.1:1/', ''], ['postgresql://svc_core:TEST the password', ''], ['', ''], ['postgresql://svc_core:TEST@127.0.0.1:1/No-Name', 'No-Name']] as const) {
        const folder = folderWith({ 'database-url': `${address}\n` });
        await refused(folder, is(join(folder, 'database-url'), name) + inFile(folder));
    }
    await refused(folderWith({}), is(DATABASE_NAME_VARIABLE, 'No-Name'), { [DATABASE_NAME_VARIABLE]: 'No-Name' });
});

test('its disk full, or itself killed, at any file it writes, a run leaves of each file what was there or the whole of its line, a full disk said as that, and a file it may not read by its path and what opens it; and the next run goes on to its end', WAITS, async () => {
    await wrappedBy();
    const at = (folder: string, given: Omit<CutShort, 'log'>) => {
        const log = join(folders.root, `${basename(folder)}-${given.how}-${given.at}.log`);
        const { status, signal, stderr } = spawnSync(process.execPath, ['--import', join(import.meta.dirname, 'testing', 'cutShort.ts'), join(import.meta.dirname, 'database.ts'), folder, join(folder, 'database-url')],
            { encoding: 'utf8', env: { ...process.env, DATABASE_URL: maintenanceUrl(), [DATABASE_NAME_VARIABLE]: scratch.name, [CUT_SHORT]: JSON.stringify({ ...given, log }) } });
        return { ended: status ?? signal, stderr, changes: readFileSync(log, 'utf8').trimEnd().split('\n').map((line) => line.replace(`${folder}/`, '')) };
    };
    const whole = at(folderWith({}), { at: 0, how: 'full' });
    assert.deepEqual([whole.ended, whole.stderr, whole.changes], [0, '', ['write database.making', 'move database', 'write database-url.making', 'move database-url']]);
    /** One that has come up, and lost its database's name: what it still has is what names it. */
    const cameUp = async () => {
        const folder = folderWith({});
        await ensured(folder);
        writeFileSync(join(folder, 'database'), '');
        return folder;
    };
    for (const [made, one] of [['a first run', async () => folderWith({})], ['one that has come up', cameUp]] as const) {
        for (const [index, change] of whole.changes.entries()) {
            for (const [how, ended, said] of [['full', 1, 'the disk is full, and nothing can be written in the folder: make room, then run this again\n'], ['killed', 'SIGKILL', '']] as const) {
                const folder = await one();
                const there = saysOf(folder);
                const cut = at(folder, { at: index + 1, how });
                assert.deepEqual([cut.ended, cut.stderr], [ended, said], `${made}, ${how}, ${change}`);
                const files = Object.fromEntries(Object.entries(saysOf(folder)).filter(([file]) => how === 'full' || !file.endsWith('.making')));
                assert.deepEqual(files, index < 2 ? there : { ...there, database: [`${scratch.name}\n`, 0o600] }, `${made}, ${how}, ${change}`);
                assert.equal(await ensured(folder), 'found', `${made}, ${how}, ${change}: the next run`);
            }
        }
    }
    if (process.getuid?.() === 0) return;
    for (const file of ['database', 'database-url']) {
        const folder = folderWith({});
        await ensured(folder);
        const there = saysOf(folder);
        chmodSync(join(folder, file), 0);
        const { ended, stderr } = at(folder, { at: 0, how: 'full' });
        assert.deepEqual([ended, stderr], [1, `${join(folder, file)} cannot be read or written: EACCES: chmod -R u+rwX '${folder}', as the folder's owner, then run this again\n`], file);
        chmodSync(join(folder, file), 0o600);
        assert.deepEqual(saysOf(folder), there, file);
    }
});

test('refused by the server: its address, its password, which the service\'s role\'s is derived from, a role that takes another password, left as it is, and another schema; a folder whose database is gone is given one again', WAITS, async (t) => {
    const folder = folderWith({});
    await wrappedBy();
    await ensured(folder);
    const server = new URL(maintenanceUrl());
    server.password = '';
    await refused(folder, 'DATABASE_URL is no postgresql:// URL', { DATABASE_URL: 'nowhere' });
    await refused(folder, 'DATABASE_URL is no postgresql:// URL', { DATABASE_URL: server.toString().replace(/^[a-z]+:/, 'https:') });
    await refused(folder, /^DATABASE_URL names no password/, { DATABASE_URL: server.toString() });
    for (const written of ['%', 'TEST%00']) await refused(folder, 'DATABASE_URL\'s password is not as a URL writes one', { DATABASE_URL: server.toString().replace('@', `:${written}@`) });
    const rolePassword = async () => (await scratch.sql<Array<{ rolpassword: string }>>`SELECT rolpassword FROM pg_catalog.pg_authid WHERE rolname = 'svc_core'`)[0]!.rolpassword;
    const whole = await rolePassword();
    const another = `${scratch.name.slice(0, -8)}${'0'.repeat(8)}`;
    await scratch.sql.begin(async (tx) => {
        await tx.unsafe(`CREATE ROLE "${another}" SUPERUSER LOGIN PASSWORD 'TEST${another}'`);
        await tx.unsafe(`CREATE SCHEMA "${another}" AUTHORIZATION "${another}"`);
    });
    Object.assign(server, { username: another, password: `TEST${another}` });
    await refused(folder, /^the server's role svc_core takes another password than this command gives it/, { DATABASE_URL: server.toString() });
    assert.equal(await rolePassword(), whole);
    await scratch.sql.unsafe(`DROP OWNED BY "${another}"; DROP ROLE "${another}"`);
    const [mark] = await scratch.sql<Array<{ said: string }>>`SELECT pg_catalog.shobj_description(oid, 'pg_database') AS said FROM pg_catalog.pg_database WHERE datname = ${scratch.name}`;
    await scratch.sql.unsafe(`COMMENT ON DATABASE "${scratch.name}" IS 'another schema'`);
    await refused(folder, `the database ${scratch.name} holds a schema no step of this tree leads from: give another folder`);
    await scratch.sql.unsafe(`COMMENT ON DATABASE "${scratch.name}" IS '${mark!.said}'`);
    // Its database gone: by the name of another of the suite's, so that the delivered roles never stand without what depends on them, which
    // a suite beside this one would take for another's (scratchDatabase.ts).
    t.after(dropElsewhere);
    writeFileSync(join(folder, 'database'), `${elsewhere}\n`);
    assert.equal(await ensured(folder), 'gone');
});
