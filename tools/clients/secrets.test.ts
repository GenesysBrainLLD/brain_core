// A secret never on the stdout through the CLI: `gb auth login`, `gb keys create` -- an issue and a rotation with --replaces
// -- and `gb keys adopt`, on the real core, each run with and without a pseudo-terminal, the secret each one gets never on the stdout or the
// stderr, in the keychain or in the file of `--out` at 0600, created new; each printed output the projection the CLI's view declares. And
// the destinations refused before any request, each named by --out and never by its path: a file that exists, a link to one, a dangling
// link, `-`, /dev/stdout, a folder that is not there; on macOS, in a folder whose ACL is inherited, a file that carries none; a handle opened
// on the destination before the secret is written, which holds an empty file the name no longer names; and the reservation's open itself,
// the check before the request, a new name written its control.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs, { chmodSync, closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLI_COMMANDS, GenesysBrainError, type CliOutput } from '../../packages/sdk/src/index.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { aclEntriesOf, folderProblem, localSecret, reserveSecretFile, systemKeychain } from '../../apps/cli/src/store.ts';
import { keychainItem, ok, personMakesWorkspace } from './testing/person.ts';
import { REPO, clientsWorld, type CliRun, type ClientsWorld } from './testing/world.ts';

/** Every token of a secret's forms: a bearer, an API key, an edge token. */
const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;

/** The declared stdout of a command's output of `status`. */
function declaredStdout(command: string, status: string): CliOutput {
    const view = CLI_COMMANDS.find((c) => c.command === command);
    const output = view?.outputs.find((o) => o.status === status);
    assert.ok(output !== undefined && output.kind === 'projection' && output.stdout !== undefined, `${command} ${status} is a projection`);
    return output;
}

/**
 * The JSON a run printed: its stdout, or under a terminal the transcript's line that holds it, from its first brace -- script(1) echoes
 * the end of its stdin, `^D`, before the first line.
 */
function printed(run: CliRun, terminal: boolean): Record<string, unknown> {
    const line = terminal ? run.stdout.split(/\r?\n/).find((l) => l.includes('{')) ?? '' : run.stdout;
    return JSON.parse(terminal ? line.slice(line.indexOf('{')) : line) as Record<string, unknown>;
}

/** The run printed the projection the view declares, and none of `secrets` -- nor any token of a secret's form -- on either stream. */
function heldR4(run: CliRun, terminal: boolean, command: string, secrets: readonly string[]): Record<string, unknown> {
    assert.equal(run.status, 0, `${command}: ${run.stdout}\n${run.stderr}`);
    const both = `${run.stdout}\n${run.stderr}`;
    assert.ok(secrets.length > 0 && secrets.every((s) => s.length >= 32), 'the control: the canaries are the secrets themselves, read back');
    for (const secret of secrets) assert.ok(!both.includes(secret), `${command}${terminal ? ' under a terminal' : ''}: a secret on its output`);
    assert.doesNotMatch(both, SECRET_FORMS, `${command}: a token of a secret's form on its output`);
    const projection = printed(run, terminal);
    const output = declaredStdout(command, '201');
    assert.deepEqual(validate(projection as Json, output.stdout as Json, resolverOf(output.stdout as Json)), [], `${command}: the projection holds its declared stdout`);
    for (const omitted of output.omit ?? []) assert.equal(projection[omitted], undefined);
    return projection;
}

/** The secrets a credential's file holds, and the file's state: a regular file of its own at 0600. */
function fileSecrets(path: string): string[] {
    const stat = lstatSync(path);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1, `${path} is a file of its own`);
    assert.equal(stat.mode & 0o777, 0o600, `${path} is at 0600`);
    const values = Object.fromEntries(readFileSync(path, 'utf8').split('\n').map((l) => /^([A-Z_]+)=(.*)$/.exec(l)).filter((m) => m !== null).map((m) => [m[1]!, m[2]!]));
    return [values.GB_API_KEY ?? values.GB_SESSION, values.GB_CLIENT_KEY].filter((v): v is string => typeof v === 'string');
}

/** The secrets of a keychain's item the CLI stored. */
function itemSecrets(world: ClientsWorld, account: string): string[] {
    const item = keychainItem(world, account);
    assert.ok(item !== null, `the keychain holds ${account}`);
    return [String(item.bearer), String(item.clientKey)];
}

test('login, an issue, a rotation and an adoption: the secret never on the stdout or the stderr, with or without a terminal; in the keychain or a new file at 0600; the declared projection', async (t) => {
    const world = await clientsWorld(t);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    const keychain = world.keychain !== null;

    // gb auth login, without and with a terminal: the session in the keychain, or in a file at 0600 where the system has no keychain.
    for (const terminal of [false, true]) {
        const out = join(world.home, `session-${String(terminal)}.env`);
        const login = await world.gb(['auth', 'login', ...(keychain ? [] : ['--out', out])], { terminal });
        const secrets = keychain ? itemSecrets(world, 'default/session') : fileSecrets(out);
        const projection = heldR4(login, terminal, 'gb auth login', secrets);
        assert.deepEqual(projection.stored, keychain ? { kind: 'keychain', location: 'genesysbrain/default/session' } : { kind: 'file-0600', location: out });
    }

    const { projectId } = ok<{ projectId: string }>(await world.gb(['--admin', 'projects', 'create', 'TEST-project']), 'projects create');
    const { spaceId } = ok<{ spaceId: string }>(await world.gb(['--admin', 'spaces', 'create', 'notes', '--project', projectId]), 'spaces create');
    const { appId } = ok<{ appId: string }>(await world.gb(['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId]), 'apps create');
    ok(await world.gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]), 'gb init');
    const account = `default/key/${projectId}/${appId}`;

    // An issue to the keychain (or a file), then its rotation under a terminal.
    const first = join(world.home, 'first.env');
    const issue = await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', ...(keychain ? [] : ['--out', first])]);
    const issued = heldR4(issue, false, 'gb keys create', keychain ? itemSecrets(world, account) : fileSecrets(first));
    const second = join(world.home, 'second.env');
    const rotation = await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--replaces', String(issued.keyId), '--overlap', '1h', ...(keychain ? [] : ['--out', second])], { terminal: true });
    const rotated = heldR4(rotation, true, 'gb keys create', keychain ? itemSecrets(world, account) : fileSecrets(second));
    assert.equal(rotated.replaces, issued.keyId);
    assert.equal(rotated.replaceKind, 'rotation');

    // An issue to a file at 0600 created new, then the adoption of the rotated key to another, under a terminal.
    const third = join(world.home, 'third.env');
    assert.ok(!existsSync(third));
    const toFile = heldR4(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', third]), false, 'gb keys create', fileSecrets(third));
    assert.deepEqual(toFile.stored, { kind: 'file-0600', location: third });
    const adopted = join(world.home, 'adopted.env');
    const adoption = await world.gb(['--admin', 'keys', 'adopt', String(rotated.keyId), '--out', adopted], { terminal: true });
    const adoptedProjection = heldR4(adoption, true, 'gb keys adopt <keyId>', fileSecrets(adopted));
    assert.deepEqual((adoptedProjection.replaced as { keyId: string }).keyId, rotated.keyId);
});

test('a destination refused before any request -- a file that exists, a link to one, a dangling link, -, /dev/stdout, a folder that is not there -- and no key issued at the core', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const there = join(world.home, 'there.env');
    writeFileSync(there, 'TEST\n', { mode: 0o600 });
    const link = join(world.home, 'link.env');
    symlinkSync(there, link);
    const dangling = join(world.home, 'dangling.env');
    symlinkSync(join(world.home, 'nowhere.env'), dangling);
    const isIssue = (a: { readonly method: string; readonly path: string | null }) => a.method === 'POST' && a.path !== null && /\/keys$/.test(a.path);
    const keys = async () => Number((await world.h.scratch.sql<Array<{ n: string }>>`SELECT count(*)::text AS n FROM core.api_keys`)[0]!.n);
    const issuedBefore = await keys();
    for (const [out, code] of [[there, 'out_exists'], [link, 'out_exists'], [dangling, 'out_exists'], ['-', 'out_refused'], ['/dev/stdout', 'out_exists'], [join(world.home, 'missing', 'k.env'), 'out_refused']] as const) {
        const createKeys = world.h.answered.filter(isIssue).length;
        const run = await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', out]);
        assert.equal(run.status, 2, `${out}: ${run.stdout}`);
        assert.equal((JSON.parse(run.stdout) as { code: string }).code, code, out);
        assert.equal(world.h.answered.filter(isIssue).length, createKeys, `${out}: refused before the request`);
    }
    assert.equal(await keys(), issuedBefore, 'no key issued');
    assert.equal(readFileSync(there, 'utf8'), 'TEST\n', 'the file that was there untouched');
    assert.ok(!existsSync(join(world.home, 'nowhere.env')), 'nothing made through the dangling link');
});

test('on macOS: in a folder whose ACL is inherited the key\'s file carries no ACL, where a file made there otherwise inherits it', { skip: process.platform !== 'darwin' && 'the inherited ACL is macOS\'s' }, async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const folder = join(world.home, 'acl');
    mkdirSync(folder, { mode: 0o700 });
    const set = spawnSync('/bin/chmod', ['+a', 'group:everyone allow read,readattr,readextattr,readsecurity,file_inherit', folder], { encoding: 'utf8' });
    assert.equal(set.status, 0, set.stderr);
    // The control: a file made in the folder by another hand inherits the ACL, readable by everyone though at 0600.
    const control = join(folder, 'control.txt');
    writeFileSync(control, 'TEST\n', { mode: 0o600 });
    assert.match(aclEntriesOf(control).join('\n'), /group:everyone inherited allow read/);
    const out = join(folder, 'key.env');
    const run = await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', out]);
    assert.equal(run.status, 0, run.stdout + run.stderr);
    assert.deepEqual(aclEntriesOf(out), [], 'the key\'s file carries no ACL');
    fileSecrets(out);
});

test('on macOS: a handle opened on the destination before the secret is written holds an empty file; the name names the secret', { skip: process.platform !== 'darwin' && 'an inherited ACL is macOS\'s' }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-r4-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const secret = 'GB_API_KEY=TEST-canary-of-the-early-handle\n';
    const early = (path: string, platform: string) => {
        const reservation = reserveSecretFile(path, { cwd: dir, platform });
        // A handle opened on the reservation, between the request it is made before and the secret's write.
        const fd = openSync(reservation.path, 'r');
        try {
            reservation.write(secret);
            return readFileSync(fd, 'utf8');
        } finally {
            closeSync(fd);
        }
    };
    const out = join(dir, 'key.env');
    assert.equal(early(out, 'darwin'), '', 'the handle opened on the reservation reads nothing');
    assert.equal(readFileSync(out, 'utf8'), secret, 'the name names the secret');
    assert.equal(statSync(out).mode & 0o777, 0o600);
    assert.deepEqual(aclEntriesOf(out), []);
    assert.deepEqual(readdirSync(dir).sort(), ['key.env'], 'no folder of the CLI\'s left beside it');
    // The control: the path that writes through the reservation lets a handle opened early read what is written.
    assert.equal(early(join(dir, 'through.env'), 'linux'), secret, 'the control: a handle on a file written through reads it');
});

test('the reservation\'s open refuses by itself a name that is there -- a file, a link to one, a dangling link, /dev/stdout --, on each system\'s path', { skip: process.platform === 'win32' && 'no file at 0600 there' }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-r4-open-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const secret = 'GB_API_KEY=TEST-canary-of-the-open\n';
    const target = join(dir, 'target.txt');
    writeFileSync(target, 'TEST: the file a link names\n');
    for (const platform of ['darwin', 'linux'] as const) {
        if (platform === 'darwin' && process.platform !== 'darwin') continue;
        const there = join(dir, `there-${platform}.env`);
        writeFileSync(there, 'TEST: a file made between the check and the open\n');
        const link = join(dir, `link-${platform}.env`);
        symlinkSync(target, link);
        const dangling = join(dir, `dangling-${platform}.env`);
        symlinkSync(join(dir, `nowhere-${platform}`), dangling);
        for (const [what, path] of [['a file', there], ['a link to a file', link], ['a dangling link', dangling], ['/dev/stdout', '/dev/stdout']] as const) {
            const error = (() => {
                try {
                    reserveSecretFile(path, { cwd: dir, platform }).write(secret);
                    return null;
                } catch (refused) {
                    return refused;
                }
            })();
            assert.ok(error instanceof GenesysBrainError && error.code === 'out_exists', `${platform}, ${what}: ${String(error)}`);
        }
        assert.equal(readFileSync(there, 'utf8'), 'TEST: a file made between the check and the open\n', `${platform}: the file left as it was`);
        assert.ok(lstatSync(link).isSymbolicLink() && lstatSync(dangling).isSymbolicLink(), `${platform}: the links left as they were`);
        assert.ok(!existsSync(join(dir, `nowhere-${platform}`)), `${platform}: nothing made where the dangling link points`);
        // The control: a new name, written, at 0600.
        const fresh = join(dir, `fresh-${platform}.env`);
        reserveSecretFile(fresh, { cwd: dir, platform }).write(secret);
        assert.equal(readFileSync(fresh, 'utf8'), secret);
        assert.equal(statSync(fresh).mode & 0o777, 0o600);
    }
    assert.equal(readFileSync(target, 'utf8'), 'TEST: the file a link names\n', 'the file the link names left as it was');
});

/** The refusal `call` throws, its code; or null. */
const refusalOf = (call: () => unknown): string | null => {
    try {
        call();
        return null;
    } catch (error) {
        if (error instanceof GenesysBrainError) return error.code;
        throw error;
    }
};

test('the reservation\'s write refuses a name that no longer names it -- another file put there once the request was made --, on each system\'s path, the file there untouched', { skip: process.platform === 'win32' && 'no file at 0600 there' }, (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-r4-taken-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const platform of ['darwin', 'linux'] as const) {
        if (platform === 'darwin' && process.platform !== 'darwin') continue;
        const reservation = reserveSecretFile(join(dir, `taken-${platform}.env`), { cwd: dir, platform });
        // Another hand takes the name between the request and the store: the reservation removed, another file made there.
        rmSync(reservation.path);
        writeFileSync(reservation.path, 'TEST: another file\n', { flag: 'wx', mode: 0o600 });
        let taken: unknown = null;
        try {
            reservation.write('GB_API_KEY=TEST-canary-of-the-taken-name\n');
        } catch (error) {
            taken = error;
        }
        // --out's file by its flag, never by the path it was given.
        assert.deepEqual([(taken as GenesysBrainError).code, (taken as GenesysBrainError).detail], ['out_replaced', '--out\'s file: another process removed or replaced it'], platform);
        assert.equal(readFileSync(reservation.path, 'utf8'), 'TEST: another file\n', `${platform}: the file there untouched`);
        assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('.gb-secret-')), [], `${platform}: no folder of the CLI's left`);
        // The control: a reservation the name still names is written.
        const kept = reserveSecretFile(join(dir, `kept-${platform}.env`), { cwd: dir, platform });
        kept.write('GB_API_KEY=TEST-canary-of-the-kept-name\n');
        assert.equal(readFileSync(kept.path, 'utf8'), 'GB_API_KEY=TEST-canary-of-the-kept-name\n', `${platform}: the control`);
    }
});

/**
 * A file system that gives a freed inode's number to the next file it makes, as ext4 does, for `target`: node:fs's lstat of the name answering
 * that number for a file another process puts there once the reservation's file is removed and no descriptor holds it -- the moment
 * `act` runs, the first look at the name `armed` lets through. The calls given back by the restore.
 */
function reusingNumbers(target: string, armed: () => boolean, act: () => void): () => void {
    const real = { openSync: fs.openSync, closeSync: fs.closeSync, lstatSync: fs.lstatSync };
    // The descriptors the CLI holds of the reservation's file: those it opened making it, until each is closed.
    const holding = new Set<number>();
    let acted = false;
    let reused: { readonly dev: bigint; readonly ino: bigint } | null = null;
    const openSync = (path: fs.PathLike, flags?: fs.OpenMode, mode?: fs.Mode | null): number => {
        const fd = real.openSync(path, flags ?? 'r', mode);
        if (path === target && typeof flags === 'number' && (flags & fs.constants.O_EXCL) !== 0) holding.add(fd);
        return fd;
    };
    const closeSync = (fd: number): void => {
        real.closeSync(fd);
        holding.delete(fd);
    };
    const lstatSync = (path: fs.PathLike, options?: fs.StatSyncOptions): unknown => {
        if (path === target && !acted && armed()) {
            acted = true;
            const freed = real.lstatSync(target, { bigint: true })!;
            act();
            if (holding.size === 0) reused = { dev: freed.dev, ino: freed.ino };
        }
        const stat = real.lstatSync(path, options as fs.StatSyncOptions & { bigint?: false });
        if (path === target && reused !== null && stat !== undefined) {
            const big = typeof (stat as unknown as { ino: unknown }).ino === 'bigint';
            Object.assign(stat, { dev: big ? reused.dev : Number(reused.dev), ino: big ? reused.ino : Number(reused.ino) });
        }
        return stat;
    };
    Object.assign(fs, { openSync, closeSync, lstatSync });
    syncBuiltinESMExports();
    return () => {
        Object.assign(fs, real);
        syncBuiltinESMExports();
    };
}

// @lesson -- red with the reservation's descriptor let go before its name is compared (apps/cli/src/store.ts, reserveSecretFile): on macOS
// at once, elsewhere once the secret is written through it; on a file system that gives a freed inode's number again, another file put at
// the name takes the reservation's number, and the secret is put over that file, or said written where it is.
test('@lesson the reservation\'s name is compared while its descriptor holds the file: another file put at the name just before, on a file system that gives a freed inode\'s number again, is never taken for the reservation, on each system\'s path, that file untouched', { skip: process.platform === 'win32' && 'no file at 0600 there' }, (t) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-r4-reused-')));
    chmodSync(dir, 0o700);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const platform of process.platform === 'darwin' ? ['darwin', 'linux'] as const : ['linux'] as const) {
        const target = join(dir, `reused-${platform}.env`);
        let writing = false;
        // Another process removes the reservation and makes its own file at the name, the moment before the CLI looks at it after its write.
        const restore = reusingNumbers(target, () => writing, () => {
            rmSync(target);
            writeFileSync(target, 'TEST: another file\n', { flag: 'wx', mode: 0o600 });
        });
        let error: unknown = null;
        try {
            const reservation = reserveSecretFile(target, { cwd: dir, platform });
            writing = true;
            try {
                reservation.write('GB_API_KEY=TEST-canary-of-a-reused-number\n');
            } catch (thrown) {
                error = thrown;
            }
        } finally {
            restore();
        }
        assert.ok(error instanceof GenesysBrainError, `${platform}: the write refused: ${String(error)}`);
        assert.deepEqual([error.code, error.detail], ['out_replaced', '--out\'s file: another process removed or replaced it'], platform);
        assert.equal(readFileSync(target, 'utf8'), 'TEST: another file\n', `${platform}: the file another process put there untouched`);
        assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('.gb-secret-')), [], `${platform}: no folder of the CLI's left`);
    }
    // The control: with no other file put there, the reservation is written, its descriptor let go once the name is compared.
    for (const platform of process.platform === 'darwin' ? ['darwin', 'linux'] as const : ['linux'] as const) {
        const kept = reserveSecretFile(join(dir, `kept-${platform}.env`), { cwd: dir, platform });
        kept.write('GB_API_KEY=TEST-canary-of-the-kept-name\n');
        assert.equal(readFileSync(kept.path, 'utf8'), 'GB_API_KEY=TEST-canary-of-the-kept-name\n', `${platform}: the control`);
    }
});

test('a destination\'s folder another may write is refused, by its mode, by an ACL, above it or through a link; a sticky or private folder taken', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-r4-folder-'));
    t.after(() => {
        spawnSync('/bin/chmod', ['-R', 'u+rwx', dir]);
        rmSync(dir, { recursive: true, force: true });
    });
    const made = (name: string, mode: number) => {
        const path = join(dir, name);
        mkdirSync(path);
        chmodSync(path, mode);
        return path;
    };
    // The reservation before the request, given back as a request that failed gives it; and the reservation written.
    const check = (folder: string) => refusalOf(() => reserveSecretFile(join(folder, 'key.env'), { cwd: dir, platform: process.platform }).release());
    const open = (folder: string) => refusalOf(() => reserveSecretFile(join(folder, 'key.env'), { cwd: dir, platform: process.platform }).write('GB_API_KEY=TEST\n'));
    // The controls: the private folder, and a world-writable folder whose sticky bit keeps others off what is not theirs, as /tmp.
    assert.equal(check(made('private', 0o700)), null);
    assert.equal(check(made('sticky', 0o1777)), null);
    for (const [what, folder] of [['writable by all', made('everyone', 0o777)], ['writable by its group', made('group', 0o775)]] as const) {
        assert.equal(check(folder), 'out_folder_not_private', `${what}: the check before the request`);
        assert.equal(open(folder), 'out_folder_not_private', `${what}: the open`);
        assert.ok(!existsSync(join(folder, 'key.env')), `${what}: nothing written`);
    }
    // Above it: a private folder in a folder another may write is not private.
    const above = join(made('above', 0o777), 'inner');
    mkdirSync(above, { mode: 0o700 });
    assert.equal(check(above), 'out_folder_not_private', 'a folder above the destination\'s writable by all');
    // Through a link: the folder is read at its real path.
    symlinkSync(join(dir, 'private'), join(dir, 'to-private'));
    symlinkSync(join(dir, 'everyone'), join(dir, 'to-everyone'));
    assert.equal(check(join(dir, 'to-private')), null, 'a link to a private folder');
    assert.equal(check(join(dir, 'to-everyone')), 'out_folder_not_private', 'a link to a folder writable by all');
    if (process.platform === 'darwin') {
        // An ACL that lets another add, remove or rename an entry is refused; one that lets it read alone is taken (the control),
        // the CLI's own file carrying none of it (the test above).
        const writable = made('acl-write', 0o700);
        const set = spawnSync('/bin/chmod', ['+a', 'group:everyone allow list,add_file,add_subdirectory,delete_child,file_inherit,directory_inherit', writable], { encoding: 'utf8' });
        assert.equal(set.status, 0, set.stderr);
        // The folder by its place and the entry by whom it names, never the account's name nor the folder's path.
        assert.match(folderProblem(writable) ?? '', /^--out's folder lets (a group|an account) write it, by its ACL$/);
        assert.equal(open(writable), 'out_folder_not_private', 'an ACL that lets everyone add and remove');
        const readable = made('acl-read', 0o700);
        assert.equal(spawnSync('/bin/chmod', ['+a', 'group:everyone allow read,readattr,file_inherit', readable], { encoding: 'utf8' }).status, 0);
        assert.equal(open(readable), null, 'an ACL that lets everyone read alone');
        assert.deepEqual(aclEntriesOf(join(readable, 'key.env')), [], 'and the file carries none of it');
    }
});

test('a destination before any request in a folder another may write: refused, no key issued at the core', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const folder = join(world.home, 'shared');
    mkdirSync(folder);
    chmodSync(folder, 0o777);
    const keys = async () => (await world.h.scratch.sql<Array<{ n: string }>>`SELECT count(*)::text AS n FROM core.api_keys`)[0]!.n;
    const before = await keys();
    const run = await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(folder, 'agent.env')]);
    assert.equal(run.status, 2, run.stdout + run.stderr);
    assert.equal((JSON.parse(run.stdout) as { code: string }).code, 'out_folder_not_private');
    assert.equal(await keys(), before, 'no key issued');
    assert.ok(!existsSync(join(folder, 'agent.env')));
});

test('a destination inside a working tree of any of the usual systems is refused, a link into one too; a plain folder taken', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-r4-tree-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    for (const mark of ['.git', '.hg', '.svn', '.jj', '.bzr', '_darcs', '.pijul', '.fslckout']) {
        const root = join(dir, `tree${mark.replace(/\W/g, '-')}`);
        mkdirSync(join(root, 'sub'), { recursive: true, mode: 0o700 });
        mkdirSync(join(root, mark));
        assert.equal(refusalOf(() => reserveSecretFile(join(root, 'sub', 'key.env'), { cwd: dir, platform: process.platform }).release()), 'out_in_working_tree', mark);
        assert.equal(refusalOf(() => reserveSecretFile(join(root, 'sub', 'key.env'), { cwd: dir, platform: process.platform, allowWorkingTree: true }).release()), null, `${mark}, allowed`);
    }
    const plain = join(dir, 'plain');
    mkdirSync(plain, { mode: 0o700 });
    assert.equal(refusalOf(() => reserveSecretFile(join(plain, 'key.env'), { cwd: dir, platform: process.platform }).release()), null, 'the control: a plain folder');
    symlinkSync(join(dir, 'tree-git', 'sub'), join(plain, 'into-tree'));
    assert.equal(refusalOf(() => reserveSecretFile(join(plain, 'into-tree', 'key.env'), { cwd: dir, platform: process.platform }).release()), 'out_in_working_tree', 'a link into a working tree');
});

test('a profile\'s keychain file that does not exist is refused at gb profile add and by the store, before security runs', { skip: process.platform !== 'darwin' && 'the keychain files are macOS\'s' }, async (t) => {
    const world = await clientsWorld(t);
    const missing = join(world.home, 'no-such.keychain-db');
    const args = world.profileArgs('missing');
    if (args.includes('--keychain')) args[args.indexOf('--keychain') + 1] = missing;
    else args.push('--keychain', missing);
    const added = await world.gb(args);
    assert.equal(added.status, 2, added.stdout + added.stderr);
    // Named by its flag, never by its path, which a person's name may stand in.
    assert.match(added.stdout, /the file --keychain names does not exist/);
    assert.ok(!added.stdout.includes(missing) && !added.stderr.includes(missing), added.stdout);
    const keychain = systemKeychain('darwin', missing)!;
    for (const [what, call] of [['write', () => keychain.write('missing/session', 'TEST')], ['read', () => keychain.read('missing/session')], ['remove', () => keychain.remove('missing/session')]] as const) {
        const error = await call().then(() => null, (e: unknown) => e);
        assert.ok(error instanceof GenesysBrainError && error.code === 'keychain_missing', `${what}: ${String(error)}`);
    }
    assert.ok(!existsSync(missing), 'no keychain made');
});

test('the local secret: concurrent first runs all read one whole secret; a file that is not one refused, the user\'s to remove', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-local-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const store = join(REPO, 'apps', 'cli', 'src', 'store.ts');
    const reader = (path: string) => new Promise<{ status: number | null; out: string }>((resolve, reject) => {
        const child = spawn(process.execPath, ['--input-type=module', '-e',
            `const { localSecret } = await import(${JSON.stringify(store)}); process.stdout.write(localSecret(${JSON.stringify(path)}, process.platform).toString('hex'));`],
        { env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '';
        child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        child.stderr.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
        child.on('error', reject);
        child.on('close', (status) => resolve({ status, out }));
        t.after(() => { child.kill('SIGKILL'); });
    });
    for (let round = 0; round < 3; round++) {
        const path = join(dir, `round-${round}`, 'local.secret');
        const runs = await Promise.all(Array.from({ length: 6 }, () => reader(path)));
        for (const run of runs) assert.equal(run.status, 0, run.out);
        assert.equal(new Set(runs.map((r) => r.out)).size, 1, `round ${round}: one secret`);
        assert.match(runs[0]!.out, /^[0-9a-f]{64}$/);
        assert.equal(statSync(path).mode & 0o777, 0o600);
        assert.deepEqual(readdirSync(join(dir, `round-${round}`)), ['local.secret'], 'no file of a run left beside it');
    }
    // A file that is not one -- empty, as a run stopped mid-write left it before -- is refused as the user's to fix, then made again.
    const broken = join(dir, 'broken', 'local.secret');
    mkdirSync(join(dir, 'broken'), { mode: 0o700 });
    writeFileSync(broken, '', { mode: 0o600 });
    const error = (() => { try { localSecret(broken, process.platform); return null; } catch (e) { return e; } })();
    assert.ok(error instanceof GenesysBrainError && error.code === 'local_secret_invalid' && error.action === 'fix_request', String(error));
    rmSync(broken);
    assert.equal(localSecret(broken, process.platform).length, 32, 'the control: made again once removed');
});

test('--out through a link is written in the folder the check verified, whatever the link names after the check', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-r4-link-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const shared = join(dir, 'shared');
    mkdirSync(shared);
    chmodSync(shared, 0o1777);
    const mine = join(dir, 'mine');
    mkdirSync(mine, { mode: 0o700 });
    const theirs = join(dir, 'theirs');
    mkdirSync(theirs);
    chmodSync(theirs, 0o777);
    const link = join(shared, 'x');
    symlinkSync(mine, link);
    const secret = 'GB_API_KEY=TEST-canary-of-the-switched-link\n';
    // Another switches the link to a folder of theirs once the name is reserved, before the secret is written.
    const reservation = reserveSecretFile(join(link, 'key.env'), { cwd: dir, platform: process.platform });
    rmSync(link);
    symlinkSync(theirs, link);
    reservation.write(secret);
    assert.equal(reservation.path, join(realpathSync(mine), 'key.env'), 'the real path the check verified');
    assert.equal(readFileSync(join(mine, 'key.env'), 'utf8'), secret, 'the secret where the check looked');
    assert.deepEqual(readdirSync(theirs), [], 'nothing of the CLI\'s in the other\'s folder');
});

test('the local secret is made in the CLI\'s own folder: a group-writable folder above it, which --out refuses, does not refuse it', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-local-above-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    chmodSync(dir, 0o775);
    assert.match(folderProblem(dir) ?? '', /writable by other users/, 'the control: --out would refuse a destination there');
    assert.equal(localSecret(join(dir, 'state', 'genesysbrain', 'local.secret'), process.platform).length, 32);
});
