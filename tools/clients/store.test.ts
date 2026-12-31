// The system tools the CLI's stores run (apps/cli/src/store.ts, runTool): a tool that ends before it reads its stdin leaves the write of
// its input a broken pipe, which is the tool's answer and never an error that ends the CLI with nothing printed -- `security
// find-generic-password` on an item that is not there --; and a tool is handed the CLI's environment without a credential (children.ts).
//
// THE PROFILE'S KEYCHAIN IS HANDED TO `security` ONLY WHEN IT IS ONE: given a file that is there and is no keychain, `security -i` exits 0
// and writes the item into the person's login keychain. So no suite here lets `security` meet such a file: the check is proved on itself,
// against a keychain `security create-keychain` made in the suite's own folder, and the CLI's refusal through a seam that records every
// `security` the CLI would start and starts none of them -- but a read of that keychain, the seam's control.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { PassThrough } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { logout, rotateKey } from '../../apps/cli/src/commands/auth.ts';
import { CredentialNotStored, recoveryFile, type CommandRun, type Context } from '../../apps/cli/src/context.ts';
import { main } from '../../apps/cli/src/main.ts';
import { EXIT, PRINTED_TEXT_MAX } from '../../apps/cli/src/output.ts';
import {
    PROFILE_KEYCHAIN, keychainFileProblem, readFromKeychain, reserveSecretFile, runTool, sessionAccount, storeInKeychain, systemKeychain, type Keychain, type StoredCredential,
} from '../../apps/cli/src/store.ts';
import { CREDENTIAL_VARIABLES } from '../../apps/cli/src/children.ts';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { GenesysBrainError, exportClientKey, generateClientKey, refusedHere } from '../../packages/sdk/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { within } from '../tests/testing/within.ts';

test('a tool that ends before it reads its stdin: the broken pipe is its answer, its status read, the CLI not ended', async () => {
    // Four MiB on a pipe of some sixty-four KiB to a process that reads none and ends: the write cannot finish, EPIPE.
    const ran = await runTool('/bin/sh', ['-c', 'exit 3'], 'TEST'.repeat(1 << 20));
    assert.equal(ran.status, 3);
    // The control: a tool that reads its stdin gets it whole.
    const read = await runTool('/bin/sh', ['-c', 'wc -c'], 'TEST'.repeat(1024));
    assert.equal(read.stdout.trim(), String(4 * 1024));
});

// @lesson -- red with ENOTCONN taken for a failure of the CLI's own (apps/cli/src/store.ts, runTool): macOS answers so, at times, a write to a
// program that is just ending, and EPIPE the rest of the times, and `gb` then ended with `internal`. Which of the two comes is the moment's:
// the pipe's error is given here, beside the tool's own end.
test('@lesson the pipe of a tool that is gone breaks by either of its two names, and the tool\'s status is its answer; any other error of the pipe is refused', async (t) => {
    const { end } = Socket.prototype;
    t.mock.method(Socket.prototype, 'end', function (this: Socket, ...given: readonly unknown[]) {
        const code = /^TEST-(E[A-Z]+)$/.exec(String(given[0]))?.[1];
        if (code !== undefined) queueMicrotask(() => this.emit('error', Object.assign(new Error(`write ${code}`), { code })));
        return Reflect.apply(end, this, given) as Socket;
    });
    const run = (code: string) => runTool('/bin/sh', ['-c', 'exit 3'], `TEST-${code}`).then(({ status }) => status, (error: NodeJS.ErrnoException) => `refused: ${error.code}`);
    assert.deepEqual([await run('EPIPE'), await run('ENOTCONN'), await run('EIO')], [3, 3, 'refused: EIO']);
});

test('a tool is handed no credential of the CLI\'s environment, and the rest as it is', async (t) => {
    const given = Object.fromEntries(CREDENTIAL_VARIABLES.map((name) => [name, `TEST-${name}`]));
    for (const [name, value] of Object.entries(given)) process.env[name] = value;
    process.env.GB_TEST_HANDED = 'TEST-handed';
    t.after(() => { for (const name of [...CREDENTIAL_VARIABLES, 'GB_TEST_HANDED']) delete process.env[name]; });
    const ran = await runTool('/usr/bin/env', []);
    assert.equal(ran.status, 0);
    for (const name of CREDENTIAL_VARIABLES) assert.doesNotMatch(ran.stdout, new RegExp(`^${name}=`, 'm'), `${name} handed to a tool`);
    assert.match(ran.stdout, /^GB_TEST_HANDED=TEST-handed$/m, 'the control: the rest handed');
});

/** Whether a store's refusal leaves it unconfirmed, as the CLI says it of a credential the core made: what that store holds not known. */
const unconfirmedBy = (error: unknown): boolean =>
    new CredentialNotStored({ credential: { kind: 'apiKey' }, replaced: null, recovery: null }, { kind: 'keychain', location: 'TEST' }, error).outcome.store.held === 'unconfirmed';

/** What a refusal of a keychain tool's run past its bound says: its code, its title, the way its detail names, and whether its outcome is known. */
const pastBound = (error: unknown) => (error instanceof GenesysBrainError ? {
    code: error.code, action: error.action, title: error.title, unknown: unconfirmedBy(error),
    ways: ['security unlock-keychain', "Secret Service's collection"].filter((way) => String(error.detail).includes(way)),
} : String(error));

/** The refusal of a run of the keychain's tool that had not ended at its bound, its outcome not known; and the way each keychain is readied first. */
const NOT_ENDED = { code: 'keychain_unavailable', action: 'fix_request', title: 'The keychain\'s tool did not end within 5 s', unknown: true, ways: [] as string[] };
const NOT_ENDED_MACOS = { ...NOT_ENDED, ways: ['security unlock-keychain'] };
const NOT_ENDED_SECRET_SERVICE = { ...NOT_ENDED, ways: ["Secret Service's collection"] };

// @lesson -- red with a run of the keychain's tool that waits with no bound (apps/cli/src/store.ts, runTool), that is refused past it and
// left running, or whose refusal is not one of an outcome the CLI does not know (pastBound): a write it stopped may have stored its item.
test('@lesson a run of the keychain\'s tool that has not ended at its bound is sent SIGKILL, the CLI\'s ends of its streams closed, and refused, its outcome not known; one that ends within it is read as it answered', async (t) => {
    const dir = folder(t);
    const pidFile = join(dir, 'TEST.pid');
    const running = runTool('/bin/sh', ['-c', `echo $$ > '${pidFile}'; exec sleep 30`], '', 300).then(() => 'answered', (error: unknown) => error);
    const outcome = await within(running, 5_000, 'waiting');
    const pid = Number(readFileSync(pidFile, 'utf8'));
    const alive = () => { try { process.kill(pid, 0); return true; } catch { return false; } };
    t.after(() => { if (alive()) process.kill(pid, 'SIGKILL'); });
    assert.deepEqual(pastBound(outcome), { ...NOT_ENDED, title: 'The keychain\'s tool did not end within 0.3 s' }, 'refused at its bound, its outcome not known');
    assert.match(String((outcome as GenesysBrainError).detail),
        /^sh had not ended at 0\.3 s, waiting perhaps on a locked keychain or a dialog: the CLI stopped waiting, sent it SIGKILL and closed its own ends of its streams, so what it did is not known$/u);
    assert.equal(alive(), false, 'the tool stopped');
    // The control: a tool that answers within its bound is read as it answered.
    assert.equal((await runTool('/bin/sh', ['-c', 'exit 3'], '', 300)).status, 3);
});

// @lesson -- red with a bound held until the tool exits rather than until its streams close, left armed once it has answered, or with a run
// that ended said as one that had not, or read as an answer (store.ts, runTool, pastBound): what the CLI holds is the tool's status, not what
// it did; and a process the tool left is the tool's, which the CLI does not stop.
test('@lesson the bound holds until the tool\'s streams close: a tool that ends, a process it left holding its output, is refused at its bound, its status said and its outcome not known, that process left running; one that answers leaves no timer of its bound', async (t) => {
    const dir = folder(t);
    const pidFile = join(dir, 'TEST-left.pid');
    const leftPid = () => Number(readFileSync(pidFile, 'utf8'));
    t.after(() => { try { process.kill(leftPid(), 'SIGKILL'); } catch { /* ended */ } });
    const said: Record<string, unknown> = {};
    for (const status of [0, 3]) {
        const started = performance.now();
        const outcome = await within(runTool('/bin/sh', ['-c', `sleep 4 & echo $! > '${pidFile}'; exit ${status}`], '', 300).then(() => 'answered', (error: unknown) => error), 10_000, 'waiting');
        const waited = performance.now() - started;
        const left = (() => { try { process.kill(leftPid(), 0); return true; } catch { return false; } })();
        said[`status ${status}`] = { ...(pastBound(outcome) as object), detail: outcome instanceof GenesysBrainError ? outcome.detail : null, atItsBound: waited < 2_000, left };
        if (left) process.kill(leftPid(), 'SIGKILL');
    }
    const ended = (status: number) => ({
        code: 'keychain_unavailable', action: 'fix_request', title: `The keychain's tool ended with status ${status} and its output stayed open past 0.3 s`, unknown: true, ways: [],
        detail: `sh ended with status ${status}, and a process it left held its output open past 0.3 s: the CLI stopped waiting and closed its own ends of the streams, so what it did is not confirmed`,
        atItsBound: true, left: true,
    });
    assert.deepEqual(said, { 'status 0': ended(0), 'status 3': ended(3) }, 'refused at its bound, not when the process it left ends, that process going on');
    const timers = () => process.getActiveResourcesInfo().filter((resource) => resource === 'Timeout').length;
    const before = timers();
    assert.equal((await runTool('/bin/sh', ['-c', 'exit 3'], '', 60_000)).status, 3, 'the control: read as it answered');
    assert.equal(timers(), before, 'no timer of its bound left armed');
});

// @lesson -- red with a keychain's call that runs its tool with no bound, or past it leaves the tool running (apps/cli/src/store.ts,
// macosKeychain, secretServiceKeychain): a sign-in whose keychain does not answer waits there in silence, its session already made.
test('@lesson every call of a keychain -- macOS\'s security and the Secret Service\'s secret-tool, a write, a read and a removal alike -- is refused once its tool has not ended within 5 s, the tool stopped, its outcome not known, its keychain unlocked before the command the way it names', async (t) => {
    const stopped: string[] = [];
    const { spawn } = childProcess;
    const spawned = t.mock.method(childProcess, 'spawn', ((command: string, args: string[], options: object) => {
        if (command !== '/usr/bin/security' && command !== 'secret-tool') return spawn(command, args, options);
        // A tool that never answers: its streams open, nothing read or written, until it is killed.
        const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
        return Object.assign(child, {
            kill: (signal: string) => {
                stopped.push(`${command} ${args[0]}: ${signal}`);
                setImmediate(() => { child.emit('exit', null, signal); child.emit('close', null, signal); });
                return true;
            },
        });
    }) as never);
    syncBuiltinESMExports();
    t.after(() => { spawned.mock.restore(); syncBuiltinESMExports(); });
    // A file of a keychain's signature, which the macOS keychain checks before its tool: no security reads it here.
    const file = join(folder(t), 'TEST.keychain-db');
    writeFileSync(file, 'kychTEST');
    const [macos, login, service] = [systemKeychain('darwin', file)!, systemKeychain('darwin', null)!, systemKeychain('linux', null)!];
    const calls = [macos.write('TEST/session', 'TEST'), macos.read('TEST/session'), macos.remove('TEST/session'), login.write('TEST/session', 'TEST'),
        service.write('TEST/session', 'TEST'), service.read('TEST/session'), service.remove('TEST/session')].map((call) => call.then(() => 'answered', (error: unknown) => error));
    const started = performance.now();
    const outcomes = await within(Promise.all(calls), 10_000, 'waiting');
    const waited = performance.now() - started;
    assert.notEqual(outcomes, 'waiting', 'every call ends');
    assert.deepEqual((outcomes as unknown[]).map(pastBound), [NOT_ENDED_MACOS, NOT_ENDED_MACOS, NOT_ENDED_MACOS, NOT_ENDED_MACOS,
        NOT_ENDED_SECRET_SERVICE, NOT_ENDED_SECRET_SERVICE, NOT_ENDED_SECRET_SERVICE]);
    assert.ok(waited >= 4_900 && waited < 8_000, `refused at the bound, not before: ${waited} ms`);
    // The step printed after each detail is its code's, the same on every system and true of every command it meets before a change: nothing
    // changed, a run again where the tool did not answer, a file the way every system takes, a keychain file of the profile's macOS's alone.
    assert.match(String(((outcomes as unknown[])[4] as GenesysBrainError).nextStep),
        /^Nothing was changed\. Where the keychain's tool did not answer, .* On macOS a keychain file of the profile's own is another way: give its whole gb profile add line again, its --keychain that file, and --force\.$/u,
        'the Secret Service\'s refusal names a keychain file as macOS\'s');
    await sleep(10);
    assert.deepEqual(stopped.sort(), ['/usr/bin/security -i: SIGKILL', '/usr/bin/security -i: SIGKILL', '/usr/bin/security delete-generic-password: SIGKILL',
        '/usr/bin/security find-generic-password: SIGKILL', 'secret-tool clear: SIGKILL', 'secret-tool lookup: SIGKILL', 'secret-tool store: SIGKILL'], 'each tool stopped');
});

// @lesson -- red with a read of the keychain its caller gave up left running, or rejected before its tool has ended (apps/cli/src/store.ts, runTool): the
// process that gave it up goes, and the tool stays, for a dialog perhaps; or with a tool started for a caller gone already.
test('@lesson a read of a keychain -- macOS\'s and the Secret Service\'s -- given up by its signal: its tool sent SIGKILL, the read rejected with the signal\'s reason once the tool has ended and not before; under a signal already aborted no tool is started; one that answered leaves the signal nothing to stop, and a write takes none', async (t) => {
    const stopped: string[] = [];
    let ends: Array<(status: number | null) => void> = [];
    const spawned = t.mock.method(childProcess, 'spawn', ((command: string, args: string[]) => {
        const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
        ends.push((status) => { child.emit('exit', status); child.emit('close', status); });
        return Object.assign(child, { kill: (signal: string) => { stopped.push(`${command} ${args[0]}: ${signal}`); return true; } });
    }) as never);
    syncBuiltinESMExports();
    t.after(() => { spawned.mock.restore(); syncBuiltinESMExports(); });
    const turns = async () => { for (let turn = 0; turn < 5; turn += 1) await new Promise((resolve) => { setImmediate(resolve); }); };
    for (const [platform, reader] of [['darwin', '/usr/bin/security find-generic-password'], ['linux', 'secret-tool lookup']] as const) {
        const keychain = systemKeychain(platform, null)!;
        [stopped.length, ends] = [0, []];
        const given = new AbortController();
        let outcome: unknown = 'waiting';
        const read = keychain.read('TEST/key', given.signal).then(() => { outcome = 'answered'; }, (error: unknown) => { outcome = error; });
        const reason = new Error('TEST: the list was given up');
        given.abort(reason);
        await turns();
        assert.deepEqual([stopped, outcome], [[`${reader}: SIGKILL`], 'waiting'], `${platform}: told to end, and waited for`);
        ends[0]!(null);
        await read;
        assert.equal(outcome, reason, `${platform}: rejected with the signal's reason, its tool ended`);
        assert.equal(await keychain.read('TEST/key', given.signal).then(() => 'answered', (error: unknown) => error), reason);
        assert.equal(ends.length, 1, `${platform}: no tool started for who is gone`);
        // The controls: a tool that answered, its caller given up after; and a write, of a signal that aborts nothing.
        const later = new AbortController();
        const answered = keychain.read('TEST/key', later.signal);
        ends[1]!(platform === 'darwin' ? 44 : 1);
        assert.equal(await answered, null, `${platform}: no item`);
        const write = (keychain.write as (account: string, value: string, signal?: AbortSignal) => Promise<void>)('TEST/key', 'TEST', later.signal);
        later.abort(reason);
        await turns();
        assert.deepEqual(stopped, [`${reader}: SIGKILL`], `${platform}: nothing more to stop, the write goes on`);
        ends[2]!(0);
        await write;
    }
});

/** Why a suite here makes no keychain: the files are macOS's, and `security` is. */
const NO_KEYCHAIN = process.platform !== 'darwin' && 'the keychain files are macOS\'s';

/** A folder of the test's own at 0700, removed at its end. */
function folder(t: TestContext): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-keychain-file-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

/** A TEST keychain `security create-keychain` makes in `dir`, unlocked, deleted at the test's end: the one keychain a suite hands `security`. */
function testKeychain(t: TestContext, dir: string): string {
    const path = join(dir, 'TEST-suite.keychain-db');
    const password = `TEST-${process.pid}-${Date.now()}`;
    for (const args of [['create-keychain', '-p', password, path], ['set-keychain-settings', path], ['unlock-keychain', '-p', password, path]]) {
        assert.equal(childProcess.spawnSync('/usr/bin/security', args, { encoding: 'utf8' }).status, 0, `security ${args[0]}`);
    }
    t.after(() => { childProcess.spawnSync('/usr/bin/security', ['delete-keychain', path], { encoding: 'utf8' }); });
    return path;
}

/** Whether a tool's command is `security`. */
const isSecurity = (command: unknown): boolean => typeof command === 'string' && basename(command) === 'security';

/**
 * Every `security` the CLI would start while `run` runs, recorded and not started -- but a read of `allowed`, a keychain the test made,
 * the seam's control: child_process's spawn and spawnSync replaced while it runs, which the CLI's own named imports of them follow
 * (module.syncBuiltinESMExports), and put back after. A `security` the seam refuses is refused by a throw, as a tool that cannot start.
 */
async function securityStarts(t: TestContext, allowed: string, run: () => Promise<void>): Promise<string[][]> {
    const started: string[][] = [];
    const { spawn, spawnSync } = childProcess;
    const refused = (command: string, args: readonly string[]): boolean => {
        if (!isSecurity(command)) return false;
        started.push([command, ...args]);
        return !(args[0] === 'find-generic-password' && args.at(-1) === allowed);
    };
    const spawned = t.mock.method(childProcess, 'spawn', ((command: string, args: string[], options: object) => {
        if (refused(command, args)) throw new Error('TEST: the seam starts no security');
        return spawn(command, args, options);
    }) as never);
    const ran = t.mock.method(childProcess, 'spawnSync', ((command: string, args: string[], options: object) => {
        if (refused(command, args)) throw new Error('TEST: the seam starts no security');
        return spawnSync(command, args, options);
    }) as never);
    syncBuiltinESMExports();
    try {
        await run();
    } finally {
        spawned.mock.restore();
        ran.mock.restore();
        syncBuiltinESMExports();
    }
    return started;
}

test('the profile\'s keychain is one by its file\'s signature, read without security: a keychain security made passes, through a link too; a file that is no keychain, an empty one, a folder, a FIFO, a dangling link and a name that is not there are refused, no FIFO waited on', { skip: NO_KEYCHAIN }, (t) => {
    const dir = folder(t);
    const keychain = testKeychain(t, dir);
    // The control: what `security create-keychain` writes begins `kych` (measured on the run's own), and passes.
    assert.equal(readFileSync(keychain).subarray(0, 4).toString('latin1'), 'kych', 'a keychain\'s file begins kych');
    const linked = join(dir, 'TEST-link.keychain-db');
    symlinkSync(keychain, linked);
    assert.deepEqual([keychainFileProblem(keychain, PROFILE_KEYCHAIN), keychainFileProblem(linked, PROFILE_KEYCHAIN)], [null, null], 'the control: a keychain, and a link to it');
    const notOne = join(dir, 'TEST-not-a.keychain-db');
    writeFileSync(notOne, 'TEST: a file of the person\'s, no keychain\n');
    const empty = join(dir, 'TEST-empty.keychain-db');
    writeFileSync(empty, '');
    const inside = join(dir, 'TEST-folder.keychain-db');
    mkdirSync(inside);
    const fifo = join(dir, 'TEST-fifo.keychain-db');
    assert.equal(childProcess.spawnSync('/usr/bin/mkfifo', [fifo]).status, 0);
    const dangling = join(dir, 'TEST-dangling.keychain-db');
    symlinkSync(join(dir, 'TEST-nowhere'), dangling);
    const refused = Object.fromEntries(([
        ['a file that is no keychain', notOne], ['an empty file', empty], ['a folder', inside], ['a FIFO', fifo], ['a dangling link', dangling],
        ['a name that is not there', join(dir, 'TEST-missing.keychain-db')],
    ] as const).map(([what, path]) => {
        // Named by what names it, never by its path, which a person's name may stand in.
        const problem = keychainFileProblem(path, PROFILE_KEYCHAIN);
        return [what, problem !== null && problem.startsWith(PROFILE_KEYCHAIN) && !problem.includes(dir)];
    }));
    assert.deepEqual(refused, {
        'a file that is no keychain': true, 'an empty file': true, 'a folder': true, 'a FIFO': true, 'a dangling link': true, 'a name that is not there': true,
    });
});

test('a profile naming a file that is no keychain is refused before security runs: at gb profile add, and by the store, the read and the removal, a command of the CLI\'s among them; the seam\'s control, a read of a keychain the test made, starts security once', { skip: NO_KEYCHAIN }, async (t) => {
    const dir = folder(t);
    const keychain = testKeychain(t, dir);
    const notOne = join(dir, 'TEST-not-a.keychain-db');
    writeFileSync(notOne, 'TEST: a file of the person\'s, no keychain\n');
    const anchor = join(dir, 'TEST-anchor.json');
    writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
    const work = join(dir, 'work');
    mkdirSync(work);
    const env = { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC' };
    /** The CLI run once in this process, on the test's home: its status and its stdout's problem's code. */
    const gb = async (argv: readonly string[]) => {
        let out = '';
        const status = await main({
            argv, env, cwd: work, platform: 'darwin', signal: new AbortController().signal,
            streams: { out: (text) => { out += text; }, err: () => {} },
            stdin: () => Promise.resolve(''),
            read: (path: string) => readFileSync(path),
            lines: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.resolve({ done: true as const, value: undefined }) }) }),
            input: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.resolve({ done: true as const, value: undefined }) }) }),
        } as Parameters<typeof main>[0]);
        return { status, code: out === '' ? null : (JSON.parse(out) as { code?: string }).code ?? 'result' };
    };
    const profile = (name: string, path: string) => ['profile', 'add', name, '--endpoint', 'https://test.example', '--environment', 'dev',
        '--issuer', 'https://idp.test.example', '--client-id', 'TEST', '--anchor', anchor, '--keychain', path];
    const codes: Record<string, unknown> = {};
    const started = await securityStarts(t, keychain, async () => {
        // The seam's control: a read of the test's own keychain starts security, and answers no item.
        codes.control = await systemKeychain('darwin', keychain)!.read('TEST/none');
        // gb profile add: a keychain taken (the control), a file that is no keychain refused, nothing written.
        codes['profile add, a keychain'] = await gb(profile('TEST-keychain', keychain));
        codes['profile add, no keychain'] = await gb(profile('TEST-not-one', notOne));
        // The store, the read, the removal, each refused before its tool.
        for (const [what, call] of [
            ['write', () => systemKeychain('darwin', notOne)!.write('TEST/session', 'TEST')],
            ['read', () => systemKeychain('darwin', notOne)!.read('TEST/session')],
            ['remove', () => systemKeychain('darwin', notOne)!.remove('TEST/session')],
        ] as const) {
            const error: unknown = await call().then(() => null, (e: unknown) => e);
            codes[what] = error instanceof GenesysBrainError ? error.code : String(error);
        }
        // A command of the CLI's that reads the profile's keychain -- an agent's ingest, its app's key looked for there --, the profile
        // written as a configuration from before the check would have it.
        mkdirSync(join(dir, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
        writeFileSync(join(dir, 'config', 'genesysbrain', 'config.json'), JSON.stringify({
            format: 'gb-config/1', default: 'TEST',
            profiles: { TEST: { endpoint: 'https://test.example', environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor, keychain: notOne } },
        }));
        writeFileSync(join(work, 'genesysbrain.json'), JSON.stringify({ format: 'gb-manifest/1', project: projectIdOf('TEST-project'), app: `app_${'0'.repeat(24)}`, spaces: [spaceIdOf('notes')] }));
        codes['memories ingest'] = await gb(['memories', 'ingest', '--content', 'TEST content']);
    });
    assert.deepEqual(started, [['/usr/bin/security', 'find-generic-password', '-a', 'TEST/none', '-s', 'genesysbrain', '-w', keychain]], 'security started by the control alone');
    assert.deepEqual(codes, {
        control: null,
        'profile add, a keychain': { status: 0, code: 'result' },
        'profile add, no keychain': { status: 2, code: 'invalid_request' },
        write: 'keychain_missing', read: 'keychain_missing', remove: 'keychain_missing',
        'memories ingest': { status: 2, code: 'keychain_missing' },
    });
});

// @lesson -- red with gb auth logout removing the profile's keychain item by its account whatever it held then (apps/cli/src/commands/auth.ts,
// logout): a session a sign-in stores while the logout's request is with the core is removed, alive at the core and kept nowhere.
test('@lesson gb auth logout removes the profile\'s keychain item only while it holds the session the logout ended: one a sign-in stored at the logout\'s request is kept, and said; the same one removed; one another logout removed meanwhile left so', async () => {
    const items = new Map<string, string>();
    const keychain: Keychain = { write: async (account, value) => { items.set(account, value); }, read: async (account) => items.get(account) ?? null, remove: async (account) => items.delete(account) };
    const account = sessionAccount('TEST');
    const session = async (bearer: string): Promise<StoredCredential> => ({
        format: 'gb-credential/1', kind: 'session', bearer, clientKey: await exportClientKey(await generateClientKey({ extractable: true })), use: 'data',
    });
    for (const [what, meanwhile] of [['a sign-in\'s store at the logout\'s request', 'stored'], ['no store meanwhile', null], ['another logout\'s removal at its request', 'removed']] as const) {
        await storeInKeychain(keychain, account, await session(`gbs_${'A'.repeat(43)}`));
        const newer = await session(`gbs_${'B'.repeat(43)}`);
        let err = '';
        const ctx = { io: { env: {}, streams: { out: () => {}, err: (text: string) => { err += text; } } }, profileName: 'TEST', keychain, adminKeychain: null, globals: new Map() } as unknown as Context;
        // The logout's request with the core: the moment a sign-in of the same profile stores its session, or another logout removes it.
        const run = {
            client: { deleteCurrentSession: async () => { if (meanwhile === 'stored') await storeInKeychain(keychain, account, newer); else if (meanwhile === 'removed') await keychain.remove(account); } },
            options: {},
        } as unknown as CommandRun;
        assert.equal(await logout.run(ctx, run, undefined), EXIT.ok, what);
        const left = await readFromKeychain(keychain, account);
        assert.deepEqual(left?.bearer ?? null, meanwhile === 'stored' ? newer.bearer : null, `${what}: the item ${meanwhile === 'stored' ? 'kept' : 'gone'}`);
        const said = meanwhile === 'stored' ? 'gb: the session is ended; the profile\'s keychain item holds another, stored since: it is kept\n' : 'gb: the session is ended, and the keychain keeps it no more\n';
        assert.equal(err, said, `${what}: said`);
    }
});

/** A context and a run of a command of the profile's keychain session, the stubs `client` names, what it says on the stderr kept in `err`. */
function sessionCommand(t: TestContext, keychain: Keychain, client: Record<string, () => Promise<void>>) {
    const said = { err: '' };
    const state = join(folder(t), 'state');
    const ctx = {
        io: { env: {}, cwd: state, platform: process.platform, streams: { out: () => {}, err: (text: string) => { said.err += text; } } }, profileName: 'TEST', keychain, adminKeychain: null,
        globals: new Map([['no-browser', true]]), places: { config: join(state, 'config'), state },
    } as unknown as Context;
    return { ctx, run: { client, options: {} } as unknown as CommandRun, said, state };
}

/** A session as the profile's keychain item holds it. */
const keptSession = async (): Promise<StoredCredential> => ({
    format: 'gb-credential/1', kind: 'session', bearer: `gbs_${'A'.repeat(43)}`, clientKey: await exportClientKey(await generateClientKey({ extractable: true })), use: 'data',
});

/** A keychain's call past its bound: the refusal a run of its tool that has not ended at it comes to, its outcome not known. */
const pastItsBound = () => runTool('/bin/sleep', ['3'], '', 100).then(() => { throw new Error('TEST: the tool answered'); });

// @lesson -- red with gb auth logout's refusal before its request said as the outcome after it, or the reverse (apps/cli/src/commands/auth.ts,
// logout): a keychain past its bound before the request changes nothing, the session live; past it once the core ended the session -- its read
// again or the removal of its item -- the session is ended, which the command says, asking the core nothing more.
test('@lesson gb auth logout: a keychain past its bound before the request refuses the command, nothing sent and nothing changed; past it once the core ended the session, its item read again or removed, the session said ended and its item perhaps left, exit 0, no request more', async (t) => {
    const session = await keptSession();
    const said: Record<string, unknown> = {};
    for (const phase of ['the read before the request', 'the read again after the answer', 'the removal after the answer', 'the removal refused after the answer'] as const) {
        let reads = 0;
        const keychain: Keychain = {
            write: async () => {},
            read: async () => {
                reads += 1;
                if (phase === 'the read before the request' || (phase === 'the read again after the answer' && reads === 2)) return pastItsBound();
                return Buffer.from(JSON.stringify(session), 'utf8').toString('base64url');
            },
            remove: async () => (phase === 'the removal after the answer' ? pastItsBound() : phase !== 'the removal refused after the answer'),
        };
        let ended = 0;
        const { ctx, run, said: stderr } = sessionCommand(t, keychain, { deleteCurrentSession: async () => { ended += 1; } });
        const outcome = await logout.run(ctx, run, undefined).then((status: number) => status, (error: unknown) => error);
        said[phase] = {
            outcome: outcome instanceof GenesysBrainError ? { code: outcome.code, unknown: unconfirmedBy(outcome), nothingChanged: String(outcome.nextStep).startsWith('Nothing was changed. ') } : outcome,
            requests: ended, stderr: stderr.err.replace(/: keychain_unavailable: sleep had not ended at 0\.1 s, .*$/su, ': <the keychain\'s refusal>'),
        };
    }
    const after = { outcome: 0, requests: 1, stderr: 'gb: the session is ended; its keychain item may still hold its bearer, of no use now, which a sign-in into the keychain writes over: <the keychain\'s refusal>' };
    assert.deepEqual(said, {
        'the read before the request': { outcome: { code: 'keychain_unavailable', unknown: true, nothingChanged: true }, requests: 0, stderr: '' },
        'the read again after the answer': after, 'the removal after the answer': after,
        'the removal refused after the answer': { ...after, stderr: after.stderr.replace('<the keychain\'s refusal>', 'the keychain\'s tool did not remove it\n') },
    });
});

// @lesson -- red with a session's item read whatever its use says (apps/cli/src/store.ts, readFromKeychain): an item no sign-in wrote is called
// with, under a use the CLI then holds no call to.
test('@lesson a session the keychain keeps is for data or for admin, or its item is refused by its place before any request, its words quoted nowhere and a new sign-in its next step: by a read, and by the commands that act on it; an API key\'s item says no use', async (t) => {
    const session = await keptSession();
    const holding = (item: object): Keychain => ({ read: async () => Buffer.from(JSON.stringify(item), 'utf8').toString('base64url'), write: async () => {}, remove: async () => true });
    const refusal = ['keychain_failed', 'the item genesysbrain/<profile>/session is for neither data nor admin', 'Sign in again: gb auth login writes the item anew.'];
    for (const use of [undefined, null, '', 'TEST-use', 'Data', 'admin ', 7, ['data']]) {
        const item = { ...session, use };
        const read = await readFromKeychain(holding(item), sessionAccount('TEST')).then(() => null, (error: unknown) => error) as GenesysBrainError;
        assert.deepEqual([read?.code, read?.detail, read?.nextStep], refusal, JSON.stringify(use));
        for (const command of [logout, rotateKey]) {
            let asked = 0;
            const { ctx, run } = sessionCommand(t, holding(item), { deleteCurrentSession: async () => { asked += 1; }, rotateClientKey: async () => { asked += 1; } });
            const refused = await command.run(ctx, run, undefined).then(() => null, (error: unknown) => error) as GenesysBrainError;
            assert.deepEqual([[refused?.code, refused?.detail, refused?.nextStep], asked], [refusal, 0], JSON.stringify(use));
        }
    }
    for (const use of ['data', 'admin']) assert.equal((await readFromKeychain(holding({ ...session, use }), sessionAccount('TEST')))?.use, use);
    const key = { format: 'gb-credential/1', kind: 'apiKey', bearer: `gbk_${'K'.repeat(43)}`, clientKey: session.clientKey };
    assert.deepEqual(await readFromKeychain(holding(key), 'TEST/key/TEST/TEST'), key, 'the control: a key\'s');
});

// @lesson -- red with gb auth rotate-key's refusal before its request said as a store after it, a store refused or not confirmed after the
// core bound the session to the new key thrown as the keychain's own refusal, or with no new sign-in named (apps/cli/src/commands/auth.ts,
// rotateKey): its step would have the person rotate again a session the core already moved to a key no one holds.
test('@lesson gb auth rotate-key: a keychain past its bound before the request refuses the command, nothing sent; a store of the new key refused or not confirmed once the core bound it is credential_not_stored, held none or unconfirmed, a new sign-in into a file of the CLI\'s the recovery, no request more', async (t) => {
    const session = await keptSession();
    const said: Record<string, unknown> = {};
    const states: string[] = [];
    for (const phase of ['the read before the request', 'a store refused after the answer', 'a store past its bound after the answer'] as const) {
        const keychain: Keychain = {
            read: async () => (phase === 'the read before the request' ? pastItsBound() : Buffer.from(JSON.stringify(session), 'utf8').toString('base64url')),
            write: async () => {
                if (phase === 'a store refused after the answer') throw refusedHere('keychain_failed', 'none', 'The keychain did not take the item', 'security ended with status 1');
                await pastItsBound();
            },
            remove: async () => true,
        };
        let rotated = 0;
        const { ctx, run, state } = sessionCommand(t, keychain, { rotateClientKey: async () => { rotated += 1; } });
        states.push(state);
        const error = await rotateKey.run(ctx, run, undefined).then(() => null, (e: unknown) => e) as GenesysBrainError & { outcome?: Record<string, unknown> & { store: Record<string, unknown> } };
        said[phase] = {
            code: error?.code, requests: rotated, title: error?.title, held: error?.outcome?.store.held ?? null,
            recovery: typeof error?.outcome?.recovery === 'string' ? error.outcome.recovery.replace(/[0-9a-f]{12}$/u, '<hex>').replace(state, '<state>') : null,
            says: ['Nothing was changed. ', 'proves the session no more', 'A new sign-in recovers it', 'gb auth status says which, run under this command\'s profile outside an app\'s folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset']
                .filter((words) => String(error?.detail).includes(words) || String(error?.nextStep).startsWith(words)),
        };
    }
    // The command's global flags kept: a sign-in that recovers on a host with no browser runs as printed there.
    const recovery = 'gb --profile TEST --no-browser auth login --out <state>/credentials-TEST-<hex>';
    assert.deepEqual(said, {
        'the read before the request': { code: 'keychain_unavailable', requests: 0, title: 'The keychain\'s tool did not end within 0.1 s', held: null, recovery: null, says: ['Nothing was changed. '] },
        'a store refused after the answer': {
            code: 'credential_not_stored', requests: 1, title: 'The core bound the session to a new key and its store did not take it', held: 'none', recovery,
            says: ['proves the session no more', 'A new sign-in recovers it'],
        },
        'a store past its bound after the answer': {
            code: 'credential_not_stored', requests: 1, title: 'The core bound the session to a new key and its store did not confirm it', held: 'unconfirmed', recovery,
            says: ['proves the session no more', 'gb auth status says which, run under this command\'s profile outside an app\'s folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset'],
        },
    });
    // Nothing made before the request; after it the recovery's file is a new one, made nowhere yet: the sign-in that recovers reserves it as
    // --out reserves any.
    assert.deepEqual(states.map((state) => (existsSync(state) ? readdirSync(state).filter((name) => name.startsWith('credentials-')) : null)), [null, [], []]);
});

// @lesson -- red with a store's outcome said otherwise than the CLI knows it (apps/cli/src/context.ts, CredentialNotStored): a store not
// confirmed said as one that took nothing, or the reverse; a check, an end, a recovery or an expiry unsaid; a detail past what is printed.
test('@lesson a credential the core made is said as the CLI knows its store: refused, its secret then the process\'s alone; not confirmed -- a keychain past its bound, --out\'s file moved --, the store perhaps holding it, a session\'s check and end named where they read the keychain, the check showing the one it holds, this one only if it ends as said, a key ended by its rotation either way, an edge credential until its expiry; a rotation\'s key apart; a template never a command; each form within what the CLI prints of a detail', async (t) => {
    const refused = refusedHere('keychain_failed', 'none', 'The keychain did not take the item', 'security ended with status 1');
    const unconfirmed = await pastItsBound().then(() => null, (error: unknown) => error);
    const taken = refusedHere('out_replaced', 'none', 'The destination changed while the secret was written', "--out's file: another process removed or replaced it");
    const moved = outMoved(t, 'moved');
    const until = '2026-12-21T10:00:00.000Z';
    const session = { kind: 'session', use: 'data', expiresAt: until };
    const credentials: Readonly<Record<string, Record<string, unknown>>> = {
        session, edgeToken: { kind: 'edgeToken', audience: 'edge-rest', expiresAt: until }, apiKey: { kind: 'apiKey', keyId: 'key_000000000000000000000001' },
    };
    // A key replaced and still live, its recovery into a file the CLI chose where the store was the keychain's.
    const live = { keyId: 'key_000000000000000000000000', replaceKind: 'rotation', state: 'live', until };
    const said: Record<string, { readonly title: string; readonly held: string; readonly detail: string | null }> = {};
    const say = (name: string, made: CredentialNotStored) => { said[name] = { title: made.title, held: made.outcome.store.held, detail: made.detail }; };
    for (const [kind, credential] of Object.entries(credentials)) {
        for (const [store, error, where] of [['keychain refused', refused, 'keychain'], ['keychain unconfirmed', unconfirmed, 'keychain'], ['file refused', taken, 'file-0600'],
            ['file moved', moved, 'file-0600']] as const) {
            say(`${kind}, ${store}`, new CredentialNotStored({ credential, replaced: kind === 'apiKey' ? live : null, recovery: 'TEST-recovery' }, { kind: where, location: 'TEST' }, error,
                kind === 'apiKey' && where === 'keychain' ? { intoFile: true } : {}));
        }
    }
    for (const [store, error] of [['refused', refused], ['unconfirmed', unconfirmed]] as const) {
        say(`rotation, ${store}`, new CredentialNotStored({ credential: session, replaced: null, recovery: 'TEST-recovery' }, { kind: 'keychain', location: 'TEST' }, error, { rotation: true }));
    }
    for (const [store, error] of [['file refused', taken], ['file moved', moved]] as const) {
        say(`rotation, ${store}`, new CredentialNotStored({ credential: { ...session, expiresAt: null }, replaced: null, recovery: 'TEST-recovery' }, { kind: 'file-0600', location: 'TEST' }, error, { rotation: true }));
    }
    // The longest reason a state folder refuses a file -- folderProblem's longest, of a folder three digits above --, and a key's members all of
    // no form: what keeps each form within its bound. A session of no expiry said has no check by its end.
    const longest = "the CLI's state folder cannot take a file (the folder 999 above --out's carries an ACL entry the CLI cannot read)";
    say('session, unconfirmed, a template', new CredentialNotStored({ credential: session, replaced: null, recovery: null, recoveryTemplate: 'gb --profile TEST auth login --out <path>' },
        { kind: 'keychain', location: 'TEST' }, unconfirmed, { unrecovered: longest }));
    say('rotation, unconfirmed, a template', new CredentialNotStored({ credential: session, replaced: null, recovery: null, recoveryTemplate: 'gb --profile TEST auth login --out <path>' },
        { kind: 'keychain', location: 'TEST' }, unconfirmed, { rotation: true, unrecovered: longest }));
    say('session, unconfirmed, no expiry', new CredentialNotStored({ credential: { ...session, expiresAt: null }, replaced: null, recovery: 'TEST-recovery' },
        { kind: 'keychain', location: 'TEST' }, unconfirmed));
    say('apiKey, unconfirmed, no id', new CredentialNotStored({ credential: { kind: 'apiKey', keyId: null }, replaced: live, recovery: null }, { kind: 'keychain', location: 'TEST' }, unconfirmed,
        { unrecovered: 'the answer named its id, app, Spaces, read Spaces, operations, clear, read clear in no form the declaration gives' }));
    assert.deepEqual(said, {
        "session, keychain refused": { title: "The core made the credential and its store did not take it", held: "none",
            detail: "a session (data, until 2026-12-21T10:00:00.000Z) was made at the core, and the keychain did not take its secret: it stays live until its expiry, and nothing holds it once this command ends. The recovery signs in again into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "session, keychain unconfirmed": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "a session (data, until 2026-12-21T10:00:00.000Z) was made at the core and handed to the keychain, which did not confirm the store: gb auth status shows the one it holds, this one only if it ends then, and gb auth logout ends that one, each run under this command's profile outside an app's folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset. Where the keychain holds another or none, the recovery signs in again into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "session, file refused": { title: "The core made the credential and its store did not take it", held: "none",
            detail: "a session (data, until 2026-12-21T10:00:00.000Z) was made at the core, and --out's file does not hold its secret: it stays live until its expiry, and nothing holds it once this command ends. The recovery signs in again into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "session, file moved": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "a session (data, until 2026-12-21T10:00:00.000Z) was made at the core and written into --out's file, which another process then moved: that file may hold it until its expiry. The recovery signs in again into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "edgeToken, keychain refused": { title: "The core made the credential and its store did not take it", held: "none",
            detail: "an edge credential (edge-rest, until 2026-12-21T10:00:00.000Z) was made at the core, and the keychain did not take its secret: it ends unused at its expiry. The recovery mints another into a new file the CLI chose, one line for curl -H @<path>." },
        "edgeToken, keychain unconfirmed": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "an edge credential (edge-rest, until 2026-12-21T10:00:00.000Z) was made at the core and handed to the keychain, which did not confirm the store and may hold it until its expiry. The recovery mints another into a new file the CLI chose, one line for curl -H @<path>." },
        "edgeToken, file refused": { title: "The core made the credential and its store did not take it", held: "none",
            detail: "an edge credential (edge-rest, until 2026-12-21T10:00:00.000Z) was made at the core, and --out's file does not hold its secret: it ends unused at its expiry. The recovery mints another into a new file the CLI chose, one line for curl -H @<path>." },
        "edgeToken, file moved": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "an edge credential (edge-rest, until 2026-12-21T10:00:00.000Z) was made at the core and written into --out's file, which another process then moved: that file may hold it until its expiry. The recovery mints another into a new file the CLI chose, one line for curl -H @<path>." },
        "apiKey, keychain refused": { title: "The core made the credential and its store did not take it", held: "none",
            detail: "the key key_000000000000000000000001 was made at the core, and the keychain did not take its secret. key_000000000000000000000000 still holds until 2026-12-21T10:00:00.000Z at most. The recovery rotates it with no overlap into a new file the CLI chose, the keychain's item perhaps holding the key it replaced until that one ends." },
        "apiKey, keychain unconfirmed": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "the key key_000000000000000000000001 was made at the core and handed to the keychain, which did not confirm the store and may hold it; the rotation that recovers ends it either way. key_000000000000000000000000 still holds until 2026-12-21T10:00:00.000Z at most. The recovery rotates it with no overlap into a new file the CLI chose, the keychain's item perhaps holding the key it replaced until that one ends." },
        "apiKey, file refused": { title: "The core made the credential and its store did not take it", held: "none",
            detail: "the key key_000000000000000000000001 was made at the core, and --out's file does not hold its secret. key_000000000000000000000000 still holds until 2026-12-21T10:00:00.000Z at most. The recovery is the command the refusal names, run once what failed the store is resolved: a destination taken is freed first." },
        "apiKey, file moved": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "the key key_000000000000000000000001 was made at the core and written into --out's file, which another process then moved: that file may hold it. key_000000000000000000000000 still holds until 2026-12-21T10:00:00.000Z at most. The recovery is the command the refusal names, run once what failed the store is resolved: a destination taken is freed first." },
        "rotation, refused": { title: "The core bound the session to a new key and its store did not take it", held: "none",
            detail: "a session (data, until 2026-12-21T10:00:00.000Z) was bound to a new key at the core, and the keychain did not take that key: the key it holds proves the session no more, and nothing holds the new one once this command ends. A new sign-in recovers it into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "rotation, unconfirmed": { title: "The core bound the session to a new key and its store did not confirm it", held: "unconfirmed",
            detail: "a session (data, until 2026-12-21T10:00:00.000Z) was bound to a new key at the core, handed to the keychain, which did not confirm the store: it may hold that key or the one before, which proves the session no more; gb auth status says which, run under this command's profile outside an app's folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset. Where the session is refused, a new sign-in recovers it into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "rotation, file refused": { title: "The core bound the session to a new key and its store did not take it", held: "none",
            detail: "a session (data) was bound to a new key at the core, and --out's file does not hold that key: the key of the file GB_CREDENTIALS names proves the session no more, and nothing holds the new one once this command ends. A new sign-in recovers it into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "rotation, file moved": { title: "The core bound the session to a new key and its store did not confirm it", held: "unconfirmed",
            detail: "a session (data) was bound to a new key at the core and written into --out's file, which another process then moved: that file may hold it until its expiry. Where the session is refused, a new sign-in recovers it into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "session, unconfirmed, a template": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "a session (data, until 2026-12-21T10:00:00.000Z) was made at the core and handed to the keychain, which did not confirm the store: gb auth status shows the one it holds, this one only if it ends then, and gb auth logout ends that one, each run under this command's profile outside an app's folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset. No ready command recovers it: the CLI's state folder cannot take a file (the folder 999 above --out's carries an ACL entry the CLI cannot read)." },
        "rotation, unconfirmed, a template": { title: "The core bound the session to a new key and its store did not confirm it", held: "unconfirmed",
            detail: "a session (data, until 2026-12-21T10:00:00.000Z) was bound to a new key at the core, handed to the keychain, which did not confirm the store: it may hold that key or the one before, which proves the session no more; gb auth status says which, run under this command's profile outside an app's folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset. No ready command recovers it: the CLI's state folder cannot take a file (the folder 999 above --out's carries an ACL entry the CLI cannot read)." },
        "session, unconfirmed, no expiry": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "a session (data) was made at the core and handed to the keychain, which did not confirm the store: gb auth status shows the one it holds and gb auth logout ends that one, each run under this command's profile outside an app's folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset. Where the keychain holds another or none, the recovery signs in again into a new file the CLI chose, which GB_CREDENTIALS then names." },
        "apiKey, unconfirmed, no id": { title: "The core made the credential and its store did not confirm it", held: "unconfirmed",
            detail: "a key was made at the core and handed to the keychain, which did not confirm the store and may hold it. key_000000000000000000000000 still holds until 2026-12-21T10:00:00.000Z at most. No command recovers it from here: the answer named its id, app, Spaces, read Spaces, operations, clear, read clear in no form the declaration gives." }
    });
    assert.deepEqual(Object.entries(said).filter(([, one]) => (one.detail ?? '').length > PRINTED_TEXT_MAX).map(([name]) => name), [], 'every form within what the CLI prints');
});

/** A refusal of --out's file another process moved, or removed, once its reservation was made, its secret written through it then. */
function outMoved(t: TestContext, how: 'moved' | 'removed'): unknown {
    const dir = folder(t);
    const reservation = reserveSecretFile(join(dir, 'TEST-out.env'), { cwd: dir, platform: 'linux' });
    if (how === 'moved') renameSync(join(dir, 'TEST-out.env'), join(dir, 'TEST-moved.env'));
    else rmSync(join(dir, 'TEST-out.env'));
    try {
        reservation.write('GB_SESSION=TEST-secret\n');
        return null;
    } catch (error) {
        return error;
    }
}

// @lesson -- red with --out's file another process moved once the secret was written into it said as holding nothing (apps/cli/src/store.ts,
// reserveSecretFile): a file of the user's holds the secret, which a sign-in's refusal said nothing held.
test('@lesson --out\'s file another process moved once the secret was written through its reservation leaves the store unconfirmed, the moved file holding the secret; one removed leaves none', (t) => {
    const outcome = (error: unknown) => new CredentialNotStored({ credential: { kind: 'session', use: 'data', expiresAt: null }, replaced: null, recovery: 'TEST-recovery' },
        { kind: 'file-0600', location: 'TEST' }, error).outcome.store;
    const moved = outMoved(t, 'moved');
    const removed = outMoved(t, 'removed');
    assert.deepEqual([outcome(moved).code, outcome(moved).held, outcome(removed).code, outcome(removed).held], ['out_replaced', 'unconfirmed', 'out_replaced', 'none']);
});

// @lesson -- red with a recovery's file chosen outside --out's rules, or at a name taken (apps/cli/src/context.ts, recoveryFile): the recovery
// printed as a command to run would be refused by its own run, out_folder_not_private or out_exists.
test('@lesson a recovery\'s file is a name there nowhere in the CLI\'s state folder, held to --out\'s rules: a name taken, a working tree or a folder others may write gives none and why', (t) => {
    const state = join(folder(t), 'state');
    const ctx = { io: { cwd: state, platform: process.platform }, profileName: 'TEST', globals: new Map(), places: { config: join(state, 'config'), state } } as unknown as Context;
    const fixed = t.mock.method(crypto, 'randomBytes', () => Buffer.from('a1b2c3d4e5f6', 'hex'));
    syncBuiltinESMExports();
    t.after(() => { fixed.mock.restore(); syncBuiltinESMExports(); });
    const said: Record<string, unknown> = { fresh: recoveryFile(ctx, 'credentials') };
    writeFileSync(join(state, 'credentials-TEST-a1b2c3d4e5f6'), '');
    said.taken = recoveryFile(ctx, 'credentials');
    mkdirSync(join(state, '.git'));
    said.tree = recoveryFile(ctx, 'edge-token');
    rmSync(join(state, '.git'), { recursive: true });
    chmodSync(state, 0o770);
    said.open = recoveryFile(ctx, 'edge-token');
    assert.deepEqual(said, {
        fresh: { path: join(state, 'credentials-TEST-a1b2c3d4e5f6') }, taken: { why: 'the name it chose is taken' }, tree: { why: 'a working tree holds it, which --allow-working-tree admits' },
        open: { why: "--out's folder is writable by other users" },
    });
});
