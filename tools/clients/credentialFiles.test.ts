// The files of the CLI's that hold a credential, read and made (apps/cli/src/store.ts). The file of GB_CREDENTIALS is opened once, and
// its type, its owner, its mode and, on macOS, its ACL checked on the very file opened and read, never another the name names: a file at 0600
// whose ACL lets everyone read it, a mode widened between the check and the read, a link, each with its control, a private file read; the
// same rule for the local secret, made like --out's file with no ACL a folder would hand it; the file read once for a call that looks for
// a key and then a session. A refusal of one names it by its setting and why, never its path nor an account's name. A run killed while it
// makes the local secret leaves its file of the moment, which the next run removes, never one a live run is making. Time is the test's:
// a barrier on the reader's own call, never a clock.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { GenesysBrainError, OPERATIONS, exportClientKey, generateClientKey, type ClientOperation } from '../../packages/sdk/src/index.ts';
import { credentialFor, type Context } from '../../apps/cli/src/context.ts';
import { CREDENTIALS_FILE, aclEntriesOf, localSecret, readCredentialFile, writeStateFile } from '../../apps/cli/src/store.ts';
import { unwritable } from '../../apps/cli/src/text.ts';
import { REPO } from './testing/world.ts';

const DARWIN = process.platform === 'darwin';

/** A private folder of the test's, at its real path, removed at its end. */
function folder(t: TestContext, name: string): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), `gb-${name}-`)));
    chmodSync(dir, 0o700);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

/** The refusal `call` throws, its code; null when it returns. */
function refusalOf(call: () => unknown): string | null {
    try {
        call();
        return null;
    } catch (error) {
        if (error instanceof GenesysBrainError) return error.code;
        throw error;
    }
}

/** An ACL entry added on macOS, which the control reads back as `ls -le` lists it. */
function addAcl(path: string, entry: string): void {
    const set = spawnSync('/bin/chmod', ['+a', entry, path], { encoding: 'utf8' });
    assert.equal(set.status, 0, set.stderr);
}

test('GB_CREDENTIALS read through one open: a private file read, through a link too; at 0644 refused; on macOS a file at 0600 whose ACL lets everyone read it refused, directly and through a link', (t) => {
    const dir = folder(t, 'credentials');
    const canary = `TEST${randomBytes(24).toString('hex')}`;
    const file = join(dir, 'credentials.env');
    writeFileSync(file, `GB_API_KEY=${canary}\n`, { mode: 0o600 });
    const link = join(dir, 'link.env');
    symlinkSync(file, link);
    // The controls: a private file read, directly and through a link -- the file the link reaches is the one checked.
    assert.equal(readCredentialFile(file, CREDENTIALS_FILE).GB_API_KEY, canary);
    assert.equal(readCredentialFile(link, CREDENTIALS_FILE).GB_API_KEY, canary);
    chmodSync(file, 0o644);
    assert.equal(refusalOf(() => readCredentialFile(file, CREDENTIALS_FILE)), 'credential_file_exposed', 'at 0644');
    assert.equal(refusalOf(() => readCredentialFile(link, CREDENTIALS_FILE)), 'credential_file_exposed', 'at 0644, through a link');
    chmodSync(file, 0o600);
    if (!DARWIN) return;
    // At 0600, an ACL that lets everyone read it. The control: the ACL is there, the mode still 0600.
    addAcl(file, 'everyone allow read,readattr,readextattr,readsecurity');
    assert.ok(aclEntriesOf(file).some((entry) => /allow read,readattr/.test(entry)), aclEntriesOf(file).join('\n'));
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(refusalOf(() => readCredentialFile(file, CREDENTIALS_FILE)), 'credential_file_exposed', 'an ACL that lets everyone read');
    assert.equal(refusalOf(() => readCredentialFile(link, CREDENTIALS_FILE)), 'credential_file_exposed', 'an ACL that lets everyone read, through a link: the ACL of the file reached');
    // The ACL removed, the file is the user's alone again: read.
    assert.equal(spawnSync('/bin/chmod', ['-N', file]).status, 0);
    assert.equal(readCredentialFile(link, CREDENTIALS_FILE).GB_API_KEY, canary);
});

/**
 * Node's readFileSync wrapped for the reader's read of `file`, by its path or by a descriptor of it: `before` runs first, `after` once
 * it is read -- the barrier is the reader's own call, never a clock --, restored when `call` returns.
 */
function atTheRead<T>(file: string, steps: { readonly before?: () => void; readonly after?: () => void }, call: () => T): T {
    const { ino } = statSync(file);
    const real = fs.readFileSync;
    const isTheFile = (target: unknown): boolean => (typeof target === 'number' ? fs.fstatSync(target).ino === ino : String(target) === file);
    let met = false;
    const wrapped = (target: unknown, ...rest: unknown[]): unknown => {
        const ours = !met && isTheFile(target);
        if (ours) {
            met = true;
            steps.before?.();
        }
        const read = (real as (...args: unknown[]) => unknown)(target, ...rest);
        if (ours) steps.after?.();
        return read;
    };
    Object.assign(fs, { readFileSync: wrapped });
    syncBuiltinESMExports();
    try {
        return call();
    } finally {
        Object.assign(fs, { readFileSync: real });
        syncBuiltinESMExports();
    }
}

test('GB_CREDENTIALS is read once for a call that looks for a key, then a session: a session\'s file opened once, on macOS its ACL listed once', async (t) => {
    const dir = folder(t, 'credentials-once');
    const file = join(dir, 'session.env');
    const clientKey = await exportClientKey(await generateClientKey({ extractable: true }));
    writeFileSync(file, `GB_SESSION=gbs_TEST${randomBytes(24).toString('hex')}\nGB_CLIENT_KEY=${clientKey}\n`, { mode: 0o600 });
    const realOpen = fs.openSync;
    const realSpawn = childProcess.spawnSync;
    let opens = 0;
    let listings = 0;
    Object.assign(fs, {
        openSync: (path: unknown, ...rest: unknown[]) => {
            if (String(path) === file) opens += 1;
            return (realOpen as (...args: unknown[]) => number)(path, ...rest);
        },
    });
    Object.assign(childProcess, {
        spawnSync: (command: unknown, args: unknown, ...rest: unknown[]) => {
            if (command === '/bin/ls' && Array.isArray(args) && args.includes(file)) listings += 1;
            return (realSpawn as (...all: unknown[]) => unknown)(command, args, ...rest);
        },
    });
    syncBuiltinESMExports();
    let found;
    try {
        // ingestMemory takes a key or a session: the key looked for first, in the file; then the session, in the same reading.
        found = await credentialFor({ io: { env: { GB_CREDENTIALS: file } }, admin: null, manifest: null } as unknown as Context, OPERATIONS.ingestMemory as ClientOperation);
    } finally {
        Object.assign(fs, { openSync: realOpen });
        Object.assign(childProcess, { spawnSync: realSpawn });
        syncBuiltinESMExports();
    }
    assert.equal(found?.kind, 'session', 'the control: the file\'s session, found where no key is');
    assert.equal(opens, 1, 'the file opened once');
    assert.equal(listings, DARWIN ? 1 : 0, 'its ACL listed once, on macOS');
});

test('the owner and the mode, each alone: a file at 0600 another user owns is refused, and one of the user\'s at 0640', (t) => {
    const dir = folder(t, 'credentials-owner');
    const file = join(dir, 'credentials.env');
    const canary = `TEST${randomBytes(24).toString('hex')}`;
    writeFileSync(file, `GB_API_KEY=${canary}\n`, { mode: 0o600 });
    // Another user cannot be made here: the reader's own fstat of the file it read answers the file as another uid's, all else kept.
    const real = fs.fstatSync;
    Object.assign(fs, {
        fstatSync: (fd: number, options?: { readonly bigint?: boolean }) => {
            const stat = (real as unknown as (fd: number, options?: unknown) => Record<string, unknown>)(fd, options);
            if (options?.bigint !== true) return stat;
            return Object.assign(Object.create(Object.getPrototypeOf(stat) as object) as object, stat, { uid: (stat.uid as bigint) + 1n });
        },
    });
    syncBuiltinESMExports();
    let refused: string | null;
    try {
        refused = refusalOf(() => readCredentialFile(file, CREDENTIALS_FILE));
    } finally {
        Object.assign(fs, { fstatSync: real });
        syncBuiltinESMExports();
    }
    assert.equal(refused, 'credential_file_exposed', 'another user\'s file, at 0600');
    assert.equal(readCredentialFile(file, CREDENTIALS_FILE).GB_API_KEY, canary, 'the control: the same file, the user\'s, read');
    chmodSync(file, 0o640);
    assert.equal(refusalOf(() => readCredentialFile(file, CREDENTIALS_FILE)), 'credential_file_exposed', 'the user\'s file, at 0640');
});

test('a mode widened between the check and the read is refused, the check holding the file as it was read', (t) => {
    const dir = folder(t, 'credentials-widened');
    const canary = `TEST${randomBytes(24).toString('hex')}`;
    const file = join(dir, 'credentials.env');
    writeFileSync(file, `GB_API_KEY=${canary}\n`, { mode: 0o600 });
    // The barrier at the read itself: the file widened to 0644 just before the reader reads it, after whatever it checked first.
    let widened = false;
    const refused = atTheRead(file, { before: () => { widened = true; chmodSync(file, 0o644); } }, () => refusalOf(() => readCredentialFile(file, CREDENTIALS_FILE)));
    assert.ok(widened && (statSync(file).mode & 0o777) === 0o644, 'the control: the barrier widened the file before the read');
    assert.equal(refused, 'credential_file_exposed', 'a file others could read when it was read');
    chmodSync(file, 0o600);
    assert.equal(readCredentialFile(file, CREDENTIALS_FILE).GB_API_KEY, canary, 'the control: the same file, private, read');
});

test('the ACL read is the file read\'s, tied by its inode: a name that names another file once the file is read is refused', { skip: !DARWIN && 'an ACL is macOS\'s' }, (t) => {
    const dir = folder(t, 'credentials-swapped');
    const file = join(dir, 'credentials.env');
    writeFileSync(file, `GB_API_KEY=TEST${randomBytes(24).toString('hex')}\n`, { mode: 0o600 });
    addAcl(file, 'group:everyone allow read');
    // The barrier, once the reader has read the file: its name moved aside and a private file with no ACL made in its place, which a
    // listing of the name alone would take for the file read.
    let swapped = false;
    const refused = atTheRead(file, {
        after: () => {
            swapped = true;
            renameSync(file, `${file}.aside`);
            writeFileSync(file, 'GB_API_KEY=TEST-another-file\n', { mode: 0o600 });
        },
    }, () => refusalOf(() => readCredentialFile(file, CREDENTIALS_FILE)));
    assert.ok(swapped, 'the control: the name was swapped once the file was read');
    assert.deepEqual(aclEntriesOf(file), [], 'the name now names a file with no ACL');
    assert.match(aclEntriesOf(`${file}.aside`).join('\n'), /group:everyone allow read/, 'and the file read carries the ACL');
    assert.equal(refused, 'credential_file_exposed');
});

test('a credentials file that is no regular file -- a FIFO, a folder -- is refused before a byte is read, no writer waited for', (t) => {
    const dir = folder(t, 'credentials-kind');
    const fifo = join(dir, 'fifo');
    assert.equal(spawnSync('/usr/bin/mkfifo', ['-m', '600', fifo]).status, 0);
    const sub = join(dir, 'folder');
    mkdirSync(sub, { mode: 0o700 });
    assert.equal(refusalOf(() => readCredentialFile(fifo, CREDENTIALS_FILE)), 'file_unreadable', 'a FIFO with no writer');
    assert.equal(refusalOf(() => readCredentialFile(sub, CREDENTIALS_FILE)), 'file_unreadable', 'a folder');
    assert.equal(refusalOf(() => readCredentialFile(join(dir, 'missing.env'), CREDENTIALS_FILE)), 'file_unreadable', 'the control: a name that is not there');
});

test('the same rule for the local secret: made in a folder whose ACL is inherited, it carries none of it and reads back', { skip: !DARWIN && 'an inherited ACL is macOS\'s' }, (t) => {
    const dir = folder(t, 'local-acl');
    const state = join(dir, 'state');
    mkdirSync(state, { mode: 0o700 });
    addAcl(state, 'group:everyone allow read,readattr,file_inherit,directory_inherit');
    // The control: a file made there by another hand inherits the ACL, readable by everyone though at 0600.
    const control = join(state, 'control.txt');
    writeFileSync(control, 'TEST\n', { mode: 0o600 });
    assert.match(aclEntriesOf(control).join('\n'), /group:everyone inherited allow read/);
    rmSync(control);
    const path = join(state, 'local.secret');
    const secret = localSecret(path, process.platform);
    assert.equal(secret.length, 32);
    assert.deepEqual(aclEntriesOf(path), [], 'the local secret carries no ACL');
    assert.equal(statSync(path).mode & 0o777, 0o600);
    assert.deepEqual(localSecret(path, process.platform), secret, 'read back, the same');
    assert.deepEqual(readdirSync(state), ['local.secret'], 'nothing of the run\'s left beside it');
});

test('the same rule for the local secret: one whose ACL lets another read it is refused, the user\'s to fix', { skip: !DARWIN && 'an ACL is macOS\'s' }, (t) => {
    const dir = folder(t, 'local-exposed');
    const path = join(dir, 'local.secret');
    assert.equal(localSecret(path, process.platform).length, 32, 'made');
    addAcl(path, 'group:everyone allow read');
    assert.equal(refusalOf(() => localSecret(path, process.platform)), 'credential_file_exposed');
    assert.equal(spawnSync('/bin/chmod', ['-N', path]).status, 0);
    assert.equal(localSecret(path, process.platform).length, 32, 'the control: the ACL removed, read');
});

/**
 * A run of the CLI's store held at its link of the local secret into its name: its file of the moment made and written, the name not
 * yet linked. The barrier is the run's own call -- `linkSync` to the local secret's name, wrapped by a preload of the test's that says
 * so on the stderr and then waits on nothing that ever comes --, so the suite acts on a line, never on a clock.
 */
function heldRun(t: TestContext, preload: string, path: string): { readonly pid: number; readonly held: Promise<void>; readonly ended: Promise<void>; kill(): void } {
    const store = join(REPO, 'apps', 'cli', 'src', 'store.ts');
    const child = spawn(process.execPath, ['--import', preload, '--input-type=module', '-e',
        `const { localSecret } = await import(${JSON.stringify(store)}); localSecret(${JSON.stringify(path)}, process.platform);`],
    { stdio: ['ignore', 'ignore', 'pipe'] });
    t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
    let stderr = '';
    const held = new Promise<void>((resolve, reject) => {
        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString('utf8');
            if (stderr.includes('TEST-BARRIER held\n')) resolve();
        });
        child.on('close', () => reject(new Error(`the run ended before its barrier: ${stderr}`)));
    });
    const ended = new Promise<void>((resolve) => { child.on('close', () => resolve()); });
    return { pid: child.pid!, held, ended, kill: () => { child.kill('SIGKILL'); } };
}

test('a run killed while it makes the local secret leaves its file, which the next run removes; a live run\'s is kept, no timer', async (t) => {
    const dir = folder(t, 'local-leftovers');
    const preload = join(dir, 'barrier.mjs');
    writeFileSync(preload, [
        "import fs from 'node:fs';",
        "import { syncBuiltinESMExports } from 'node:module';",
        'const link = fs.linkSync;',
        'fs.linkSync = function (from, to, ...rest) {',
        "    if (String(to).endsWith('local.secret')) { fs.writeSync(2, 'TEST-BARRIER held\\n'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); }",
        '    return link.call(this, from, to, ...rest);',
        '};',
        'syncBuiltinESMExports();',
        '',
    ].join('\n'), { mode: 0o600 });
    const state = join(dir, 'state');
    const path = join(state, 'local.secret');
    const leftoverOf = (pid: number) => readdirSync(state).filter((name) => name.startsWith(`local.secret.${pid}.`) && name.endsWith('.next'));
    // A run killed at its barrier: its file of the moment left, a dead process's.
    const killed = heldRun(t, preload, path);
    await killed.held;
    killed.kill();
    await killed.ended;
    assert.equal(leftoverOf(killed.pid).length, 1, 'the control: the killed run left its file');
    // A run held at its barrier, alive: its file is one a live run is making.
    const live = heldRun(t, preload, path);
    await live.held;
    assert.equal(leftoverOf(live.pid).length, 1);
    assert.ok(!existsSync(path), 'no local secret yet: neither run linked it');
    // The next run: the dead run's file removed, the live run's kept, the secret made.
    assert.equal(localSecret(path, process.platform).length, 32);
    assert.deepEqual(leftoverOf(killed.pid), [], 'the dead run\'s file removed');
    assert.equal(leftoverOf(live.pid).length, 1, 'the live run\'s file kept');
    live.kill();
    await live.ended;
});

// A state file of the CLI's -- a document's plan and its stop, the certificates kept, the configuration -- is written through a file of
// the moment renamed over it (writeStateFile), which a run killed at that rename leaves: the next write of it removes a dead run's, named
// as removeLeftovers reads it, and keeps a live run's.
test('a state file\'s write removes what a dead run\'s write of it left, and keeps a live run\'s', (t) => {
    const dir = folder(t, 'state-leftovers');
    const path = join(dir, 'TEST-state.json');
    // A run that ended: its pid no process's now; and this one, alive.
    const ended = spawnSync(process.execPath, ['-e', '0']);
    assert.equal(ended.status, 0);
    const dead = `${path}.${ended.pid}.${randomBytes(6).toString('hex')}.next`;
    const live = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.next`;
    for (const name of [dead, live]) writeFileSync(name, 'TEST', { mode: 0o600 });
    writeStateFile(path, { TEST: true }, unwritable('TEST-state.json'));
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { TEST: true });
    assert.ok(!existsSync(dead), 'the dead run\'s file removed');
    assert.ok(existsSync(live), 'the live run\'s file kept');
    assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith('.next')), [live.slice(dir.length + 1)], 'the write\'s own file renamed, none of its own left');
});

/** The refusal `call` throws, whole. */
function refusalIn(call: () => unknown): GenesysBrainError {
    try {
        call();
    } catch (error) {
        if (error instanceof GenesysBrainError) return error;
        throw error;
    }
    return assert.fail('no refusal');
}

// @lesson -- red with a credentials file refused by its path (apps/cli/src/store.ts, readCredentialFile), by the name of the account its ACL
// lets read it, by an ACL's entry printed back or an account told as a group (aclProblem, whoseEntry), and with a read that fails once it
// is open answered as internal, the system's message and the path in it.
test('@lesson a credentials file refused names it by its setting and why alone -- its mode, whom an ACL entry lets read it, another user, a group or an account, an entry of no form the CLI reads, a name swapped while it was read, a read that fails once it is open by the system\'s code --, never its path nor an account\'s name', (t) => {
    const dir = folder(t, 'velmorande');
    const file = join(dir, 'тевашорн.env');
    writeFileSync(file, `GB_API_KEY=TEST${randomBytes(24).toString('hex')}\n`, { mode: 0o644 });
    const exposedAs = (why: string) => ['credential_file_exposed', `${CREDENTIALS_FILE}: ${why}; it must be a file of the user's at 0600, which no ACL opens to another`];
    const said = (error: GenesysBrainError) => {
        assert.ok(!JSON.stringify(error.toProblem()).includes(dir), `no path: ${error.detail}`);
        return [error.code, error.detail];
    };
    assert.deepEqual(said(refusalIn(() => readCredentialFile(file, CREDENTIALS_FILE))), exposedAs('it is at 644'));
    chmodSync(file, 0o600);
    const failure = () => { throw Object.assign(new Error(`EIO: i/o error, read '${file}'`), { code: 'EIO', syscall: 'read' }); };
    const failed = atTheRead(file, { before: failure }, () => refusalIn(() => readCredentialFile(file, CREDENTIALS_FILE)));
    assert.deepEqual(said(failed), ['file_unreadable', `${CREDENTIALS_FILE} does not open or read: EIO`], 'a read that fails once the file is open');
    if (!DARWIN) return;
    // An entry `ls` resolves no account of is listed by its UUID: an account, its kind unknown.
    for (const [entry, whom] of [['user:nobody allow read', /^(another user|an account)$/], ['group:everyone allow read', /^(a group|an account)$/]] as const) {
        addAcl(file, entry);
        const [code, detail] = said(refusalIn(() => readCredentialFile(file, CREDENTIALS_FILE)));
        const lets = /^the file GB_CREDENTIALS names: its ACL lets (.+) read; it must be a file of the user's at 0600, which no ACL opens to another$/.exec(String(detail))?.[1];
        assert.deepEqual([code, whom.test(String(lets))], ['credential_file_exposed', true], `${entry}: ${String(detail)}`);
        assert.equal(spawnSync('/bin/chmod', ['-N', file]).status, 0);
    }
    // The ACL as ls lists it (a seam): an entry of no form the CLI reads -- a group whose name holds a space --, and an account ls names
    // by its UUID where it resolves no name, each said by that alone.
    for (const [entry, why] of [
        ['group:velmorande тевашорн allow read', 'it carries an ACL entry the CLI cannot read'],
        ['ABCDEFAB-CDEF-ABCD-EFAB-CDEFABCDEF01 allow read', 'its ACL lets an account read'],
    ] as const) {
        const listed = t.mock.method(childProcess, 'spawnSync', ((command: string, args: string[]) => ({
            pid: 0, output: [], signal: null, status: 0, stderr: '',
            stdout: command === '/bin/ls' ? `${statSync(file).ino} -rw-------+ 1 TEST TEST 0 Dec 1 00:00 ${args.at(-1)!}\n 0: ${entry}\n` : '',
        })) as never);
        syncBuiltinESMExports();
        try {
            assert.deepEqual(said(refusalIn(() => readCredentialFile(file, CREDENTIALS_FILE))), exposedAs(why), entry);
        } finally {
            listed.mock.restore();
            syncBuiltinESMExports();
        }
    }
    addAcl(file, 'group:everyone allow read');
    const swapped = atTheRead(file, {
        after: () => {
            renameSync(file, `${file}.aside`);
            writeFileSync(file, 'GB_API_KEY=TEST-another-file\n', { mode: 0o600 });
        },
    }, () => refusalIn(() => readCredentialFile(file, CREDENTIALS_FILE)));
    assert.deepEqual(said(swapped), exposedAs('its name named another file while it was read'));
});
