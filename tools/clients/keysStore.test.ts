// The destination of `--out` reserved before the request, and a store that fails after the core has made the mutation said, structured
// and with no secret. On the real core, the CLI a process of its own whose profile connects through a loopback front (testing/front.ts),
// which acts between the two where a person's machine would:
//   - THE DESTINATION RESERVED: while the request that answers a secret is in flight, the destination is already an empty file at 0600
//     made from nothing, removed when that request fails -- the core refuses it, the transport fails, a signal ends the run --, so that a
//     name made between the check and the store meets the reservation and not the secret.
//   - A STORE THAT FAILS AFTER THE CORE'S COMMIT: once the core answered 201 and before the CLI reads it, the front puts another file at
//     the destination (or, on macOS, removes the profile's keychain); the CLI answers `credential_not_stored`, exit 1, the credential
//     made, what it replaced and in what state, the command that recovers, where the store was refused and why -- the secret, the front's
//     canary, on neither stream. The recovery, run as printed, rotates the key into the destination.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import childProcess, { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { instantOf } from '../../apps/cli/src/context.ts';
import { main } from '../../apps/cli/src/main.ts';
import { PRINTED_TEXT_MAX } from '../../apps/cli/src/output.ts';
import { keyAccount, readFromKeychain, sessionAccount, systemKeychain } from '../../apps/cli/src/store.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { loopbackFront, profileThrough, type FrontStep } from './testing/front.ts';
import { keychainItem, ok, personMakesWorkspace } from './testing/person.ts';
import { KEYCHAIN_HERE, PERSON, clientsWorld, type CliRun, type ClientsWorld } from './testing/world.ts';
import { within } from '../tests/testing/within.ts';

/** Every token of a secret's forms: a bearer, an API key, an edge token. */
const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;

/** What another hand writes at the destination once the core committed: never written over. */
const TAKEN = 'TEST: a file made at the destination between the core\'s answer and the store\n';

type KeyRow = { readonly key_id: string; readonly created_at: Date; readonly expires_at: Date; readonly revoked_at: Date | null; readonly replaces: string | null };
const keyRows = (world: ClientsWorld) => world.h.scratch.sql<KeyRow[]>`SELECT key_id, created_at, expires_at, revoked_at, replaces FROM core.api_keys ORDER BY created_at`;

const isIssue = (method: string, path: string) => method === 'POST' && /\/keys$/.test(path);
const isAdoption = (method: string, path: string) => method === 'POST' && /\/keys\/[^/]+\/adoptions$/.test(path);
const isExchange = (method: string, path: string) => method === 'POST' && path === '/v1/sessions';

/**
 * The barrier once the core answered: the secret it answered kept as the canary (`member` of the answer's body), and the destination
 * taken -- the CLI's reservation removed if there is one, and another file made there from nothing.
 */
function takeTheDestination(target: string, member: 'apiKey' | 'bearer', canaries: string[]) {
    return (status: number, body: Buffer): void => {
        if (status !== 201) return;
        canaries.push(String((JSON.parse(body.toString('utf8')) as Record<string, unknown>)[member]));
        if (existsSync(target)) rmSync(target);
        writeFileSync(target, TAKEN, { flag: 'wx', mode: 0o600 });
    };
}

type NotStored = {
    readonly code: string; readonly action: string; readonly retryable: boolean; readonly status: number | null; readonly title: string; readonly detail: string; readonly nextStep: string;
    readonly credential: Record<string, unknown>; readonly replaced: Record<string, unknown> | null; readonly recovery: string | null; readonly recoveryTemplate?: string;
    readonly store: { readonly kind: string; readonly location: string; readonly code: string; readonly title: string; readonly held: string };
};

/** The CLI's state folder in a world, where a recovery's file goes: `<name>-<profile>-<12 hex>`. */
const stateOf = (world: ClientsWorld): string => join(world.home, '.local', 'state', 'genesysbrain');

/** A recovery's command, its file's fresh name said `<hex>` and the state folder `<state>`. */
const fresh = (world: ClientsWorld, recovery: string | null): string | null => recovery?.replace(/-[0-9a-f]{12}$/u, '-<hex>').replace(stateOf(world), '<state>') ?? null;

/** A command line's words as a shell reads them: the recovery a program runs as printed. */
function wordsOf(line: string): string[] {
    const read = spawnSync('/bin/sh', ['-c', `set -- ${line}; printf '%s\\0' "$@"`], { encoding: 'utf8' });
    assert.equal(read.status, 0, `the line a shell reads: ${read.stderr}`);
    return read.stdout.split('\0').slice(0, -1);
}

/** The outcome of a store refused after the core's commit: exit 1, its problem on the stdout and its line on the stderr, no secret. */
function notStored(run: CliRun, canaries: readonly string[]): NotStored {
    assert.equal(run.status, 1, `the outcome's class: ${run.stdout}${run.stderr}`);
    const both = `${run.stdout}\n${run.stderr}`;
    assert.ok(canaries.length === 1 && canaries[0]!.length >= 32, 'the control: the canary is the secret the core answered');
    assert.ok(!both.includes(canaries[0]!), 'the secret on an output');
    assert.doesNotMatch(both, SECRET_FORMS, 'a token of a secret\'s form on an output');
    const problem = JSON.parse(run.stdout) as NotStored;
    assert.deepEqual([problem.code, problem.action, problem.retryable, problem.status], ['credential_not_stored', 'none', false, null]);
    assert.match(run.stderr, /^gb: credential_not_stored: /m);
    return problem;
}

/** A path's state as a reservation's: there or not, a file of its own, its size and mode. */
function look(path: string): Readonly<Record<string, unknown>> {
    try {
        const stat = lstatSync(path);
        return { exists: true, file: stat.isFile(), size: stat.size, mode: stat.mode & 0o777, links: stat.nlink };
    } catch {
        return { exists: false };
    }
}
const RESERVED = Object.freeze({ exists: true, file: true, size: 0, mode: 0o600, links: 1 });

/** No folder of the CLI's left beside the destinations of `folder`. */
const stagingLeft = (folder: string) => readdirSync(folder).filter((name) => name.startsWith('.gb-secret-'));

/**
 * `gb argv` in this process, in the world's app folder, macOS's `security -i` run as `tool`, a shell's line handed the item on its stdin:
 * the exit status, or 'waiting' past a minute, and each stream. A process the line leaves is the lesson's to stop.
 */
async function withTool(t: TestContext, world: ClientsWorld, tool: string, argv: readonly string[]): Promise<{ readonly status: number | string; readonly out: string; readonly err: string }> {
    const { spawn } = childProcess;
    const spawned = t.mock.method(childProcess, 'spawn', ((command: string, args: string[], options: object) =>
        (command === '/usr/bin/security' && args[0] === '-i' ? spawn('/bin/sh', ['-c', tool], options) : spawn(command, args, options))) as never);
    syncBuiltinESMExports();
    let [out, err] = ['', ''];
    try {
        const status = await within(main({
            argv: [...argv], env: world.env(), cwd: world.workdir, platform: process.platform, signal: new AbortController().signal,
            streams: { out: (text) => { out += text; }, err: (text) => { err += text; } },
            stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (path) => readFileSync(path),
        }), 60_000, 'waiting');
        return { status, out, err };
    } finally {
        spawned.mock.restore();
        syncBuiltinESMExports();
    }
}

/**
 * `gb argv` in this process, in `cwd`, on a host whose browser does not open (BROWSER a command that fails): the address a sign-in under
 * --no-browser prints visited by the world's browser, as a person would. Without the flag the sign-in prints none and the run waits.
 */
async function noBrowser(world: ClientsWorld, argv: readonly string[], cwd: string): Promise<CliRun> {
    let [stdout, stderr] = ['', ''];
    let visited: Promise<unknown> | null = null;
    const status = await within(main({
        argv: [...argv], env: world.env({ BROWSER: '/usr/bin/false' }), cwd, platform: process.platform, signal: new AbortController().signal,
        streams: {
            out: (text) => { stdout += text; },
            err: (text) => {
                stderr += text;
                const address = /^gb: open this address in a browser to sign in:\n(\S+)$/mu.exec(stderr)?.[1];
                if (address !== undefined && visited === null) {
                    visited = new Promise((resolve) => { childProcess.spawn(join(world.home, 'browser'), [address], { env: world.env(), stdio: 'ignore' }).on('exit', resolve); });
                }
            },
        },
        stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (path) => readFileSync(path),
    }), 60_000, 'waiting');
    await visited;
    return { status: typeof status === 'number' ? status : null, signal: null, stdout, stderr: typeof status === 'number' ? stderr : `${stderr}\n(still waiting at a minute)` };
}

test('a rotation with overlap 0 whose destination is taken once the core committed is said -- the new key\'s id, the old one expired, the command that recovers --, no secret; the recovery, run as printed, rotates the key into the destination', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId } = await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    // The control: an issue to a file, stored.
    const good = join(world.home, 'TEST-original-key.env');
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', good]), 'the old key, stored');
    assert.match(readFileSync(good, 'utf8'), /^GB_API_KEY=gbk_/m);

    // The destination's path is long enough that the command that recovers passes the bound on a peer's text whatever the machine's
    // temporary folder (48 characters on macOS, 4 on Linux): folders of a long name until the path below the home alone passes it. The
    // recovery is the CLI's own member, printed whole (its control below).
    let deep = world.home;
    while (deep.length - world.home.length <= PRINTED_TEXT_MAX) {
        deep = join(deep, `TEST-${'a-folder-of-a-long-name-'.repeat(8)}`);
        mkdirSync(deep, { mode: 0o700 });
    }
    const target = join(deep, 'TEST-replacement.env');
    const canaries: string[] = [];
    front.arm(isIssue, { after: takeTheDestination(target, 'apiKey', canaries) });
    const run = await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--replaces', old.keyId, '--overlap', '0', '--operations', 'ingest', '--out', target]);
    assert.equal(front.met(), 1, 'the barrier ran once the core committed');
    const rows = await keyRows(world);
    const oldRow = rows.find((k) => k.key_id === old.keyId)!;
    const heir = rows.find((k) => k.replaces === old.keyId)!;
    assert.ok(heir !== undefined && heir.revoked_at === null && heir.expires_at.getTime() > world.h.clock.now(), 'the replacement lives at the core');
    assert.equal(oldRow.expires_at.getTime(), heir.created_at.getTime(), 'the old key ended at the rotation\'s instant');

    const problem = notStored(run, canaries);
    assert.deepEqual(problem.credential, { kind: 'apiKey', keyId: heir.key_id, projectId, appId });
    assert.deepEqual(problem.replaced, { keyId: old.keyId, replaceKind: 'rotation', state: 'expired', at: problem.replaced?.at });
    assert.equal(Date.parse(String(problem.replaced?.at)), oldRow.expires_at.getTime(), 'the instant the old key ended');
    assert.deepEqual([problem.store.kind, problem.store.location, problem.store.code], ['file-0600', target, 'out_replaced']);
    assert.equal(problem.recovery,
        `gb --profile front --admin keys create --project ${projectId} --replaces ${heir.key_id} --overlap 0 --app ${appId} --spaces ${spaceId} --operations ingest --clear on_request --out ${target}`);
    assert.ok(problem.recovery.length > PRINTED_TEXT_MAX, `the control: the recovery passes the bound, ${problem.recovery.length} characters`);
    for (const named of [heir.key_id, old.keyId]) assert.ok(problem.detail.includes(named) && run.stderr.includes(named), `the line names ${named}`);
    assert.ok(run.stderr.split('\n').includes(`gb: to recover: ${problem.recovery}`), 'the command that recovers, whole, on a line of its own');
    assert.equal(readFileSync(target, 'utf8'), TAKEN, 'the file made there never written over');
    assert.deepEqual(stagingLeft(deep), [], 'no folder of the CLI\'s left beside it');

    // The recovery, run as printed, through the harness's own connection once the destination is free: the key that reached no store
    // ended at once, its heir in the destination.
    rmSync(target);
    const printed = problem.recovery.split(' ').slice(1).map((word) => (word === 'front' ? 'default' : word));
    const rotation = ok<{ keyId: string; replaces: string; stored: { kind: string; location: string } }>(await world.gb(printed), 'the recovery, run as printed');
    assert.equal(rotation.replaces, heir.key_id);
    assert.deepEqual(rotation.stored, { kind: 'file-0600', location: target });
    assert.match(readFileSync(target, 'utf8'), /^GB_API_KEY=gbk_/m);
    const after = await keyRows(world);
    assert.equal(after.find((k) => k.key_id === heir.key_id)!.expires_at.getTime(), after.find((k) => k.key_id === rotation.keyId)!.created_at.getTime(), 'the lost key ended');
});

// @lesson -- red with the command that recovers a rotation composed of the read cone the command sent (apps/cli/src/commands/keys.ts,
// madeKey): a Space gone since, which the heir's read cone dropped, named again, and the recovery refused 400 scope_changed.
test('@lesson a rotation whose heir dropped a read Space gone since, its destination taken once the core committed: the command that recovers names the heir\'s cones as the core answered them, and run as printed rotates the heir into the destination', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId } = await personMakesWorkspace(world);
    const gone = spaceIdOf('TEST-gone');
    await rows(world.h).space(projectId, gone);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--read-spaces', gone, '--out', join(world.home, 'TEST-old.env')]), 'the old key, stored');
    await world.h.scratch.sql`UPDATE core.clusters SET deleted_at = created_at WHERE project_id = ${projectId} AND cluster_id = ${gone}`;
    const target = join(world.home, 'TEST-heir.env');
    const canaries: string[] = [];
    let answered: unknown = null;
    const take = takeTheDestination(target, 'apiKey', canaries);
    front.arm(isIssue, { after: (status: number, body: Buffer) => { if (status === 201) answered = (JSON.parse(body.toString('utf8')) as { readSpaces?: unknown }).readSpaces; take(status, body); } });
    const run = await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--replaces', old.keyId, '--overlap', '0', '--operations', 'ingest', '--read-spaces', gone, '--out', target]);
    assert.deepEqual(answered, [], 'the heir\'s read cone, as the core answered it, without the Space gone');
    const problem = notStored(run, canaries);
    const heir = (await keyRows(world)).find((k) => k.replaces === old.keyId)!;
    assert.equal(problem.recovery, `gb --profile front --admin keys create --project ${projectId} --replaces ${heir.key_id} --overlap 0 --app ${appId} --spaces ${spaceId} --operations ingest --clear on_request --out ${target}`);
    rmSync(target);
    const printed = problem.recovery!.split(' ').slice(1).map((word) => (word === 'front' ? 'default' : word));
    const rotation = ok<{ keyId: string; replaces: string; stored: { kind: string; location: string } }>(await world.gb(printed), 'the recovery, run as printed');
    assert.deepEqual([rotation.replaces, rotation.stored], [heir.key_id, { kind: 'file-0600', location: target }]);
});

test('a plain issue and an adoption whose store fails after the core\'s commit are said -- the key\'s id, nothing replaced or the old key revoked, the recovery --; and on macOS a keychain gone once the core answered', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId } = await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');

    // A plain issue: no key replaced; the recovery is the new key's rotation with overlap 0, which ends it and stores its heir.
    const issued = join(world.home, 'TEST-issued.env');
    const issueCanaries: string[] = [];
    front.arm(isIssue, { after: takeTheDestination(issued, 'apiKey', issueCanaries) });
    const issue = notStored(await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--operations', 'ingest', '--out', issued]), issueCanaries);
    const lost = (await keyRows(world)).at(-1)!;
    assert.deepEqual(issue.credential, { kind: 'apiKey', keyId: lost.key_id, projectId, appId });
    assert.equal(issue.replaced, null);
    assert.equal(issue.recovery, `gb --profile front --admin keys create --project ${projectId} --replaces ${lost.key_id} --overlap 0 --app ${appId} --spaces ${spaceId} --operations ingest --clear on_request --out ${issued}`);
    assert.equal(readFileSync(issued, 'utf8'), TAKEN);

    // An adoption: the old key revoked in the same statement, the heir's rotation with overlap 0 the recovery.
    const adopted = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-to-adopt.env')]), 'a key to adopt');
    const heirFile = join(world.home, 'TEST-heir.env');
    const adoptionCanaries: string[] = [];
    front.arm(isAdoption, { after: takeTheDestination(heirFile, 'apiKey', adoptionCanaries) });
    const adoption = notStored(await world.gb(['--profile', 'front', '--admin', 'keys', 'adopt', adopted.keyId, '--out', heirFile]), adoptionCanaries);
    const rows = await keyRows(world);
    const oldRow = rows.find((k) => k.key_id === adopted.keyId)!;
    const heir = rows.find((k) => k.replaces === adopted.keyId)!;
    assert.ok(oldRow.revoked_at !== null && heir.revoked_at === null, 'the old key revoked, its heir live');
    assert.deepEqual(adoption.credential, { kind: 'apiKey', keyId: heir.key_id, projectId, appId });
    assert.deepEqual(adoption.replaced, { keyId: adopted.keyId, replaceKind: 'adoption', state: 'revoked', at: adoption.replaced?.at });
    assert.equal(Date.parse(String(adoption.replaced?.at)), oldRow.revoked_at!.getTime(), 'the instant the old key was revoked');
    assert.equal(adoption.recovery, `gb --profile front --admin keys create --project ${projectId} --replaces ${heir.key_id} --overlap 0 --app ${appId} --spaces ${spaceId} --operations ingest --clear on_request --expires-at ${heir.expires_at.toISOString()} --out ${heirFile}`,
        'with the end the heir took of the old key, which no rotation takes by itself');

    if (!KEYCHAIN_HERE) return;
    // On macOS, the keychain's store: the profile's keychain removed once the core answered, the store refused there, said alike.
    const keychain = join(world.home, 'TEST-front.keychain-db');
    for (const args of [['create-keychain', '-p', 'TEST-front', keychain], ['set-keychain-settings', keychain], ['unlock-keychain', '-p', 'TEST-front', keychain]]) {
        assert.equal(spawnSync('security', args, { encoding: 'utf8' }).status, 0, args[0]);
    }
    t.after(() => { spawnSync('security', ['delete-keychain', keychain], { encoding: 'utf8' }); });
    const profile = profileThrough(world, 'front-keychain', front.url);
    profile[profile.indexOf('--keychain') + 1] = keychain;
    ok(await world.gb(profile), 'gb profile add front-keychain, its own keychain');
    const keychainCanaries: string[] = [];
    front.arm(isIssue, {
        after: (status, body) => {
            if (status !== 201) return;
            keychainCanaries.push(String((JSON.parse(body.toString('utf8')) as { apiKey: string }).apiKey));
            assert.equal(spawnSync('security', ['delete-keychain', keychain], { encoding: 'utf8' }).status, 0);
        },
    });
    const toKeychain = notStored(await world.gb(['--profile', 'front-keychain', '--admin', 'keys', 'create', '--operations', 'ingest']), keychainCanaries);
    const kept = (await keyRows(world)).at(-1)!;
    assert.deepEqual([toKeychain.store.kind, toKeychain.store.location, toKeychain.store.code], ['keychain', `genesysbrain/front-keychain/key/${projectId}/${appId}`, 'keychain_missing']);
    assert.equal(toKeychain.recovery, `gb --profile front-keychain --admin keys create --project ${projectId} --replaces ${kept.key_id} --overlap 0 --app ${appId} --spaces ${spaceId} --operations ingest --clear on_request`);
});

test('the destination is reserved before the request -- an empty file at 0600 made from nothing while it is in flight -- and removed when it fails: the core refuses it, the transport fails, a signal ends the run', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    const keys = async () => (await keyRows(world)).length;

    // The core refuses it: a rotation of a key that does not exist.
    const refusedAt = join(world.home, 'TEST-refused.env');
    let seen: Readonly<Record<string, unknown>> = {};
    front.arm(isIssue, { before: () => { seen = look(refusedAt); } });
    const refused = await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--replaces', 'key_000000000000000000000000', '--overlap', '0', '--operations', 'ingest', '--out', refusedAt]);
    assert.deepEqual(seen, RESERVED, 'reserved while the request was in flight');
    assert.notEqual(refused.status, 0, refused.stdout + refused.stderr);
    assert.notEqual((JSON.parse(refused.stdout) as { status: number | null }).status, null, 'the core\'s refusal');
    assert.deepEqual(look(refusedAt), { exists: false }, 'the reservation removed');

    // The transport fails: the request dropped by the front, never sent on, and no retry asked for.
    const droppedAt = join(world.home, 'TEST-dropped.env');
    const before = await keys();
    seen = {};
    front.arm(isIssue, { before: () => { seen = look(droppedAt); }, drop: true });
    const dropped = await world.gb(['--profile', 'front', '--no-retry', '--admin', 'keys', 'create', '--operations', 'ingest', '--out', droppedAt]);
    assert.deepEqual(seen, RESERVED, 'reserved while the request was in flight');
    assert.notEqual(dropped.status, 0, dropped.stdout + dropped.stderr);
    assert.deepEqual(look(droppedAt), { exists: false }, 'the reservation removed');
    assert.equal(await keys(), before, 'no key issued');

    // A signal: the request held at the front until the run has ended by SIGTERM, then dropped.
    const signalledAt = join(world.home, 'TEST-signalled.env');
    seen = {};
    let arrived!: () => void;
    const reached = new Promise<void>((resolve) => { arrived = resolve; });
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    front.arm(isIssue, { before: async () => { seen = look(signalledAt); arrived(); await released; }, drop: true });
    const started = world.start(['--profile', 'front', '--admin', 'keys', 'create', '--operations', 'ingest', '--out', signalledAt]);
    await reached;
    started.child.kill('SIGTERM');
    const ended = await started.done;
    release();
    assert.deepEqual(seen, RESERVED, 'reserved while the request was in flight');
    assert.equal(ended.status, 143, ended.stdout + ended.stderr);
    assert.deepEqual(look(signalledAt), { exists: false }, 'the reservation removed');
    assert.equal(await keys(), before, 'no key issued');
    assert.deepEqual(stagingLeft(world.home), []);
});

// @lesson -- red with a sign-in whose store refused naming as its recovery the command that failed, or a template a program cannot run as
// printed (apps/cli/src/commands/auth.ts, login; context.ts, recoveryFile); or with the session it made, live and held by nothing, not said.
test('@lesson gb auth login whose store fails once the session is minted is said -- --out\'s file holding none of it, the session live and held by nothing once the command ends, its use and expiry --, its recovery a sign-in into a new file the CLI chose in its state folder, which run as printed stores the session there; no secret; its destination reserved before the exchange', async (t) => {
    const world = await clientsWorld(t);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    const target = join(world.home, 'TEST-session.env');
    const canaries: string[] = [];
    let seen: Readonly<Record<string, unknown>> = {};
    const barrier = takeTheDestination(target, 'bearer', canaries);
    front.arm(isExchange, { before: () => { seen = look(target); }, after: barrier });
    const run = await world.gb(['--profile', 'front', 'auth', 'login', '--out', target]);
    assert.deepEqual(seen, RESERVED, 'reserved before the exchange');
    const problem = notStored(run, canaries);
    const [row] = await world.h.scratch.sql<Array<{ expires_at: Date; revoked_at: Date | null }>>`
        SELECT expires_at, revoked_at FROM core.authentication_sessions WHERE subject = ${PERSON} AND session_use = 'data'`;
    assert.ok(row !== undefined && row.revoked_at === null, 'the session minted, which the CLI holds and stores nowhere: it ends at its expiry');
    assert.deepEqual(problem.credential, { kind: 'session', use: 'data', expiresAt: problem.credential.expiresAt });
    assert.equal(Date.parse(String(problem.credential.expiresAt)), row.expires_at.getTime());
    assert.equal(problem.replaced, null);
    assert.deepEqual([problem.title, problem.store.held], ['The core made the credential and its store did not take it', 'none']);
    assert.equal(fresh(world, problem.recovery), 'gb --profile front auth login --out <state>/credentials-front-<hex>', 'a new file the CLI chose, never the command that failed');
    assert.ok(run.stderr.split('\n').includes(`gb: to recover: ${problem.recovery}`), run.stderr);
    assert.match(problem.detail, /--out's file does not hold its secret: it stays live until its expiry, and nothing holds it once this command ends\./, 'the session left live said');
    assert.deepEqual([problem.detail.includes('GB_CREDENTIALS'), String(problem.nextStep).includes('whole gb profile add line again, its --keychain that file, and --force')], [true, true],
        'both other ways named, a file in the detail and the profile\'s keychain file, its whole line given again, in the step');
    assert.equal(readFileSync(target, 'utf8'), TAKEN);

    // The recovery, run as a shell reads it: a second, real sign-in, its session in the file the recovery named, made then from nothing.
    const file = wordsOf(problem.recovery!).at(-1)!;
    assert.equal(existsSync(file), false, 'the recovery\'s file made by its run alone');
    const second = ok<{ stored: { kind: string; location: string } }>(await world.gb(wordsOf(problem.recovery!).slice(1)), 'the recovery, run as printed');
    assert.deepEqual(second.stored, { kind: 'file-0600', location: file });
    assert.deepEqual([/^GB_SESSION=gbs_/m.test(readFileSync(file, 'utf8')), lstatSync(file).mode & 0o777], [true, 0o600], 'a session\'s file at 0600');
    ok(await world.gb(['--profile', 'front', 'auth', 'status'], { env: { GB_CREDENTIALS: file } }), 'gb auth status, the file the recovery wrote named');

    // A sign-in whose exchange fails -- the request dropped by the front, no retry asked for --: its reservation removed.
    const dropped = join(world.home, 'TEST-session-dropped.env');
    seen = {};
    front.arm(isExchange, { before: () => { seen = look(dropped); }, drop: true });
    const failed = await world.gb(['--profile', 'front', '--no-retry', 'auth', 'login', '--out', dropped]);
    assert.deepEqual(seen, RESERVED, 'reserved before the exchange');
    assert.notEqual(failed.status, 0, failed.stdout + failed.stderr);
    assert.deepEqual(look(dropped), { exists: false }, 'the reservation removed');
});

// @lesson -- red with a recovery printed as a command with a parameter in it (apps/cli/src/commands/auth.ts, recoveryInto): where the CLI's
// state folder cannot take the recovery's file, a program would run a template; it gets none, the template a member and a line of its own.
test('@lesson gb auth login whose store fails where the CLI\'s state folder cannot take a file of a secret names no command to run: recovery null, its template with <path> a parameter, printed as such and why', async (t) => {
    const world = await clientsWorld(t);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    // The state folder writable by its group, as a umask of 002 makes it: a file of a secret is never made there.
    mkdirSync(stateOf(world), { recursive: true, mode: 0o700 });
    chmodSync(stateOf(world), 0o770);
    const target = join(world.home, 'TEST-session.env');
    const canaries: string[] = [];
    front.arm(isExchange, { after: takeTheDestination(target, 'bearer', canaries) });
    const run = await world.gb(['--profile', 'front', 'auth', 'login', '--out', target]);
    const problem = notStored(run, canaries);
    assert.deepEqual([problem.recovery, problem.recoveryTemplate], [null, 'gb --profile front auth login --out <path>']);
    assert.match(problem.detail, /No ready command recovers it: the CLI's state folder cannot take a file \(--out's folder is writable by other users\)\.$/);
    const lines = run.stderr.split('\n');
    assert.deepEqual([lines.some((line) => line.startsWith('gb: to recover: ')), lines.includes('gb: to recover, <path> a new file of yours: gb --profile front auth login --out <path>')], [false, true],
        'no command to run printed, the template on a line of its own');
    assert.deepEqual(readdirSync(stateOf(world)).filter((name) => name.startsWith('credentials-')), [], 'no file made there');
});

// @lesson -- red with a sign-in whose keychain's tool stored the session and ended, a process it left holding its output past the bound, said
// as a store that took nothing (apps/cli/src/store.ts, runTool; context.ts, CredentialNotStored): its session usable from the keychain while
// the CLI said that nothing held it.
test('@lesson gb auth login whose keychain\'s tool stores the session and ends 0, a process it left holding its output past the bound: a store not confirmed -- the tool\'s status said, gb auth status named to show the session the keychain holds, this one only if it ends as said, gb auth logout to end that one, with where they read it --; the keychain holds it, and those two, run as the detail says, show it by its end and end it, never the session another file holds', async (t) => {
    const world = await clientsWorld(t);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    // A session of a file GB_CREDENTIALS names beside it, as the recovery of a sign-in has a person do.
    const first = join(world.home, 'TEST-first.env');
    ok(await world.gb(['auth', 'login', '--out', first]), 'a first session, into a file');
    const firstBearer = /^GB_SESSION=(\S+)$/m.exec(readFileSync(first, 'utf8'))![1]!;
    const pidFile = join(world.home, 'TEST-left.pid');
    // The store of this system as it runs -- macOS's security on the world's own keychain; on Linux, where no Secret Service runs here, a
    // store of the suite's that keeps what it is handed --, then a process it leaves holding its output past the bound, and its end, status 0.
    const kept = join(world.home, 'TEST-secret-service.txt');
    const { spawn } = childProcess;
    const spawned = t.mock.method(childProcess, 'spawn', ((command: string, args: string[], options: object) => {
        const tool = command === '/usr/bin/security' && args[0] === '-i' ? '/usr/bin/security -i' : command === 'secret-tool' && args[0] === 'store' ? `cat > '${kept}'` : null;
        if (tool === null) return spawn(command, args, options);
        return spawn('/bin/sh', ['-c', `${tool} || exit 1; sleep 30 & echo $! > '${pidFile}'; exit 0`], options);
    }) as never);
    syncBuiltinESMExports();
    t.after(() => { spawned.mock.restore(); syncBuiltinESMExports(); });
    let [out, err] = ['', ''];
    const status = await within(main({
        argv: ['auth', 'login'], env: world.env({ GB_CREDENTIALS: first }), cwd: world.workdir, platform: process.platform, signal: new AbortController().signal,
        streams: { out: (text) => { out += text; }, err: (text) => { err += text; } },
        stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (path) => readFileSync(path),
    }), 30_000, 'waiting');
    spawned.mock.restore();
    syncBuiltinESMExports();
    // The process the tool left is the tool's, which the CLI leaves running: the lesson stops it here, its home gone at the world's end.
    try { process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch { /* ended */ }
    assert.equal(status, 1, `the outcome's class: ${out}${err}`);
    assert.doesNotMatch(`${out}\n${err}`, SECRET_FORMS, 'no secret on an output');
    const problem = JSON.parse(out) as NotStored;
    assert.deepEqual([problem.code, problem.title, problem.store.kind, problem.store.code, problem.store.title, problem.store.held], ['credential_not_stored',
        'The core made the credential and its store did not confirm it', 'keychain', 'keychain_unavailable', 'The keychain\'s tool ended with status 0 and its output stayed open past 5 s', 'unconfirmed']);
    assert.match(problem.detail, /handed to the keychain, which did not confirm the store: gb auth status shows the one it holds, this one only if it ends then, and gb auth logout ends that one, each run under this command's profile outside an app's folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset\./);
    assert.doesNotMatch(problem.detail, /nothing holds it|did not take/, 'never that the store took nothing');
    assert.equal(fresh(world, problem.recovery), 'gb --profile default auth login --out <state>/credentials-default-<hex>');
    // What the store holds: the session the CLI could not confirm, which a process of its own reads and calls with.
    if (KEYCHAIN_HERE) {
        const held = await readFromKeychain(systemKeychain('darwin', world.keychain), sessionAccount('default'));
        assert.equal(held?.kind, 'session', 'the keychain holds the session');
        const ended = async (bearer: string) => (await world.h.scratch.sql<Array<{ revoked_at: Date | null }>>`
            SELECT revoked_at FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(bearer)}`)[0]?.revoked_at !== null;
        // With GB_CREDENTIALS naming the other session's file, the logout acts on that one: the keychain's left as it was.
        ok(await world.gb(['auth', 'logout'], { env: { GB_CREDENTIALS: first } }), 'gb auth logout, GB_CREDENTIALS set');
        assert.deepEqual([await ended(firstBearer), await ended(held!.bearer)], [true, false], 'the file\'s session ended, never the keychain\'s');
        // As the detail says -- no credential the environment names, outside an app's folder --, both read the keychain's.
        const shown = ok<{ kind: string; expiresAt: string }>(await world.gb(['auth', 'status']), 'gb auth status, as the detail says, with the keychain\'s session');
        assert.deepEqual([shown.kind, shown.expiresAt], ['session', problem.credential.expiresAt], 'the session shown ends as the detail said: this one');
        ok(await world.gb(['auth', 'logout']), 'gb auth logout, as the detail says');
        assert.equal(await ended(held!.bearer), true, 'the keychain\'s session ended');
    } else {
        assert.equal((JSON.parse(Buffer.from(readFileSync(kept, 'utf8').trim(), 'base64url').toString('utf8')) as { kind?: unknown }).kind, 'session', 'the store holds the session');
    }
});

// @lesson -- red with an unconfirmed sign-in's check and end said of its own session (apps/cli/src/context.ts, CredentialNotStored): the item
// kept the session before, which gb auth status shows and gb auth logout ends, while the one the refusal named lives on, held by nothing.
test('@lesson gb auth login over the session the keychain holds, its tool past the bound having written nothing: gb auth status, run as the detail says, shows the session before, ending otherwise than said; gb auth logout ends that one; the one made lives on, held by nothing, and the recovery runs as printed', { skip: !KEYCHAIN_HERE && 'the keychain is macOS\'s' }, async (t) => {
    const world = await clientsWorld(t);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    ok(await world.gb(['auth', 'login']), 'a sign-in, into the keychain');
    const keychain = systemKeychain('darwin', world.keychain);
    const before = (await readFromKeychain(keychain, sessionAccount('default')))!;
    // A second later another sign-in, its tool waiting past the bound and writing nothing, as one waits on a dialog no one answers.
    world.h.clock.advance(1_000);
    const run = await withTool(t, world, 'cat > /dev/null; exec sleep 30', ['auth', 'login']);
    assert.equal(run.status, 1, `the outcome's class: ${run.out}${run.err}`);
    const problem = JSON.parse(run.out) as NotStored;
    assert.deepEqual([problem.store.held, problem.store.title], ['unconfirmed', 'The keychain\'s tool did not end within 5 s']);
    assert.match(problem.detail, /: gb auth status shows the one it holds, this one only if it ends then, and gb auth logout ends that one, each run under this command's profile outside an app's folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset\. Where the keychain holds another or none, the recovery signs in again /u);
    assert.equal((await readFromKeychain(keychain, sessionAccount('default')))?.bearer, before.bearer, 'the control: the item holds the session before');
    // As the detail says: the session shown ends otherwise than said, so it is not this one, and the logout ends it, this one left live.
    const shown = ok<{ expiresAt: string }>(await world.gb(['auth', 'status']), 'gb auth status, as the detail says');
    assert.notEqual(shown.expiresAt, problem.credential.expiresAt, 'the session shown ends otherwise than said');
    ok(await world.gb(['auth', 'logout']), 'gb auth logout, as the detail says');
    const [first, made] = await world.h.scratch.sql<Array<{ token_hash: string; revoked_at: Date | null }>>`
        SELECT token_hash, revoked_at FROM core.authentication_sessions WHERE subject = ${PERSON} AND session_use = 'data' ORDER BY created_at`;
    assert.equal(first!.token_hash, bearerSecretHash(before.bearer), 'the control: the first is the session before');
    assert.deepEqual([first!.revoked_at !== null, made!.revoked_at], [true, null], 'the one shown ended, the one made live, held by nothing');
    // The keychain holds none now: the recovery, as a shell reads it, signs in again into the file it names.
    const words = wordsOf(problem.recovery!);
    ok(await world.gb(words.slice(1)), 'the recovery, run as printed');
    assert.match(readFileSync(words.at(-1)!, 'utf8'), /^GB_SESSION=gbs_/m);
});

// @lesson -- red with a sign-in that waits with no bound on a keychain that does not answer (apps/cli/src/store.ts, runTool): its session made
// at the core, the command silent until someone kills it, as a tool waiting on a dialog no one answers, or on a locked collection, holds it.
test('@lesson gb auth login whose keychain does not answer is refused once its tool has run 5 s, the tool stopped: the session made and live, its store not confirmed and said so, the recovery a new file the CLI chose', async (t) => {
    const world = await clientsWorld(t);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    const stopped: string[] = [];
    const { spawn } = childProcess;
    const spawned = t.mock.method(childProcess, 'spawn', ((command: string, args: string[], options: object) => {
        if (command !== '/usr/bin/security' && command !== 'secret-tool') return spawn(command, args, options);
        // The keychain's tool of this system, never answering: its streams open, until it is killed.
        const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough() });
        return Object.assign(child, {
            kill: (signal: string) => {
                stopped.push(`${command}: ${signal}`);
                setImmediate(() => { child.emit('exit', null, signal); child.emit('close', null, signal); });
                return true;
            },
        });
    }) as never);
    syncBuiltinESMExports();
    t.after(() => { spawned.mock.restore(); syncBuiltinESMExports(); });
    let [out, err] = ['', ''];
    const started = performance.now();
    const status = await within(main({
        argv: ['auth', 'login'], env: world.env(), cwd: world.workdir, platform: process.platform, signal: new AbortController().signal,
        streams: { out: (text) => { out += text; }, err: (text) => { err += text; } },
        stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (path) => readFileSync(path),
    }), 30_000, 'waiting');
    const waited = performance.now() - started;
    assert.equal(status, 1, `the outcome's class: ${out}${err}`);
    assert.ok(waited >= 5_000, `the tool's 5 s run before it: ${waited} ms`);
    assert.deepEqual(stopped, [`${process.platform === 'darwin' ? '/usr/bin/security' : 'secret-tool'}: SIGKILL`], 'the tool stopped');
    assert.doesNotMatch(`${out}\n${err}`, SECRET_FORMS, 'no secret on an output');
    // What is certain alone: the tool stopped and what it did is not known, so the store is said unconfirmed; the session made and live.
    const problem = JSON.parse(out) as NotStored;
    assert.deepEqual([problem.code, problem.title, problem.store.kind, problem.store.code, problem.store.title, problem.store.held, fresh(world, problem.recovery)], ['credential_not_stored',
        'The core made the credential and its store did not confirm it', 'keychain', 'keychain_unavailable', 'The keychain\'s tool did not end within 5 s', 'unconfirmed',
        'gb --profile default auth login --out <state>/credentials-default-<hex>']);
    assert.match(problem.detail, /did not confirm the store: gb auth status shows the one it holds, this one only if it ends then, and gb auth logout ends that one/, 'the session perhaps held, how to check and end it said');
    const [row] = await world.h.scratch.sql<Array<{ revoked_at: Date | null }>>`SELECT revoked_at FROM core.authentication_sessions WHERE subject = ${PERSON} AND session_use = 'data'`;
    assert.ok(row !== undefined && row.revoked_at === null, 'the session made, and live');
});

test('a date of an answer is taken where it is the declaration\'s date-time (RFC 3339) alone, written as the CLI writes the instant, bounded; a day or an hour the calendar does not have, no zone, an HTTP-date -- each of which Date.parse reads -- is none', () => {
    const read = (values: readonly unknown[]) => values.map((value) => instantOf(value));
    // The controls: the core's own form, a lowercase T and Z, an offset, a fraction past the millisecond and one of 50,000 digits.
    assert.deepEqual(read(['2026-11-11T05:10:00.000Z', '2026-11-11t05:10:00z', '2026-11-11T05:10:00+02:00', '2026-11-11T05:10:00.123456789Z', `2026-11-11T05:10:00.${'1'.repeat(50_000)}Z`]),
        ['2026-11-11T05:10:00.000Z', '2026-11-11T05:10:00.000Z', '2026-11-11T03:10:00.000Z', '2026-11-11T05:10:00.123Z', '2026-11-11T05:10:00.111Z']);
    assert.deepEqual(read(['2026-02-30T00:00:00Z', '2026-11-11T24:00:00Z', '2026-11-11T23:59:60Z', '2026-11-11T05:10:00', 'Tue, 01 Jan 2030 00:00:00 GMT', '2026-11-11', 'TEST', 1794373800000, null, undefined]),
        [null, null, null, null, null, null, null, null, null, null], 'none of them a date-time');
});

/** A peer's text of no grammar the declaration gives: a mark, and 50,000 characters. */
const PEER = `TEST-peer-${'z'.repeat(50_000)}`;

/** The barrier of takeTheDestination, once the core answered, and that answer handed back changed by `change`: a peer's, of the declared form. */
function peerAnswers(target: string, member: 'apiKey' | 'bearer', canaries: string[], change: (answer: Record<string, unknown>) => Record<string, unknown>): FrontStep {
    return {
        after: takeTheDestination(target, member, canaries),
        rewrite: (status, body) => (status === 201 ? { status, body: JSON.stringify(change(JSON.parse(body.toString('utf8')) as Record<string, unknown>)) } : undefined),
    };
}

test('credential_not_stored names the credential by what the command sent, and of the answer only what holds its grammar -- a key\'s id of no key\'s form, a date of no date-time\'s, the key an adoption replaced named otherwise, none printed --; with no key\'s id held it names no recovery, and says why', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId } = await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    const said: Record<string, unknown> = {};
    const streams: Record<string, string> = {};

    // An issue whose answer names the key by an id of no key's form, 50,000 characters of it.
    const issued = join(world.home, 'TEST-issued.env');
    const issueCanaries: string[] = [];
    front.arm(isIssue, peerAnswers(issued, 'apiKey', issueCanaries, (answer) => ({ ...answer, keyId: `key_${PEER}` })));
    const issueRun = await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--operations', 'ingest', '--out', issued]);
    const issue = notStored(issueRun, issueCanaries);
    Object.assign(streams, { 'issue stdout': issueRun.stdout, 'issue stderr': issueRun.stderr });
    said.issue = {
        credential: issue.credential, replaced: issue.replaced, recovery: issue.recovery, line: /^gb: to recover: /m.test(issueRun.stderr),
        why: /No command recovers it from here: the answer named its id in no form the declaration gives/.test(issue.detail),
    };

    // A rotation whose answer's createdAt is an HTTP-date, which Date.parse reads and which is no date-time of the declaration's.
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-old.env')]), 'a key to rotate');
    const rotated = join(world.home, 'TEST-rotated.env');
    const rotationCanaries: string[] = [];
    front.arm(isIssue, peerAnswers(rotated, 'apiKey', rotationCanaries, (answer) => ({ ...answer, createdAt: 'Tue, 01 Jan 2030 00:00:00 GMT' })));
    const rotationRun = await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--replaces', old.keyId, '--overlap', '0', '--operations', 'ingest', '--out', rotated]);
    const rotation = notStored(rotationRun, rotationCanaries);
    const heir = (await keyRows(world)).find((k) => k.replaces === old.keyId)!;
    Object.assign(streams, { 'rotation stdout': rotationRun.stdout, 'rotation stderr': rotationRun.stderr });
    said.rotation = { credential: rotation.credential, replaced: rotation.replaced, recovery: rotation.recovery };

    // An adoption whose answer names another live key of the project's as the one it replaced, revoked at no date-time.
    const adopted = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-adopted.env')]), 'a key to adopt');
    const other = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-other.env')]), 'another live key');
    const heirFile = join(world.home, 'TEST-heir.env');
    const adoptionCanaries: string[] = [];
    front.arm(isAdoption, peerAnswers(heirFile, 'apiKey', adoptionCanaries, (answer) => ({ ...answer, replaced: { keyId: other.keyId, revokedAt: `TEST-${PEER}` } })));
    const adoptionRun = await world.gb(['--profile', 'front', '--admin', 'keys', 'adopt', adopted.keyId, '--out', heirFile]);
    const adoption = notStored(adoptionRun, adoptionCanaries);
    const adoptionHeir = (await keyRows(world)).find((k) => k.replaces === adopted.keyId)!;
    Object.assign(streams, { 'adoption stdout': adoptionRun.stdout, 'adoption stderr': adoptionRun.stderr });
    said.adoption = { credential: adoption.credential, replaced: adoption.replaced, recovery: adoption.recovery };

    // A sign-in whose exchange answers the session's expiry as no date-time.
    const session = join(world.home, 'TEST-session.env');
    const loginCanaries: string[] = [];
    front.arm(isExchange, peerAnswers(session, 'bearer', loginCanaries, (answer) => ({ ...answer, expiresAt: `TEST-${PEER}` })));
    const loginRun = await world.gb(['--profile', 'front', 'auth', 'login', '--out', session]);
    const login = notStored(loginRun, loginCanaries);
    Object.assign(streams, { 'login stdout': loginRun.stdout, 'login stderr': loginRun.stderr });
    said.login = { credential: login.credential, recovery: fresh(world, login.recovery) };

    const rotationOf = (key: string, out: string, ends = '') => `gb --profile front --admin keys create --project ${projectId} --replaces ${key} --overlap 0 --app ${appId} --spaces ${spaceId} --operations ingest --clear on_request${ends} --out ${out}`;
    assert.deepEqual(said, {
        issue: { credential: { kind: 'apiKey', keyId: null, projectId, appId }, replaced: null, recovery: null, line: false, why: true },
        rotation: { credential: { kind: 'apiKey', keyId: heir.key_id, projectId, appId }, replaced: { keyId: old.keyId, replaceKind: 'rotation', state: 'expired', at: null }, recovery: rotationOf(heir.key_id, rotated) },
        adoption: {
            credential: { kind: 'apiKey', keyId: adoptionHeir.key_id, projectId, appId }, replaced: { keyId: adopted.keyId, replaceKind: 'adoption', state: 'revoked', at: null },
            recovery: rotationOf(adoptionHeir.key_id, heirFile, ` --expires-at ${adoptionHeir.expires_at.toISOString()}`),
        },
        login: { credential: { kind: 'session', use: 'data', expiresAt: null }, recovery: 'gb --profile front auth login --out <state>/credentials-front-<hex>' },
    }, 'the outcome\'s members: what the command sent, and of the answer what holds its grammar');
    // The peer's text on no stream, and every stream bounded: its members bounded by their grammars, never cut.
    assert.deepEqual(Object.entries(streams).filter(([, text]) => text.includes(PEER) || text.length > 5_000).map(([name, text]) => `${name}: ${text.length} characters`), []);
});

test('the outcome says the step its recovery waits for -- a destination taken is freed first --, the line a program reads keeping its form; and the recovery, run as printed once that step alone is done, recovers', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    const target = join(world.home, 'TEST-taken.env');
    const canaries: string[] = [];
    front.arm(isIssue, { after: takeTheDestination(target, 'apiKey', canaries) });
    const run = await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--operations', 'ingest', '--out', target]);
    const problem = notStored(run, canaries);
    assert.ok(problem.recovery !== null && run.stderr.split('\n').includes(`gb: to recover: ${problem.recovery}`), 'the command that recovers, whole, on a line of its own');
    // What the outcome says to do before its recovery, in its detail and on its line of the stderr, done -- and nothing else: the file
    // another hand made there moved away, kept whole.
    const step = /a destination taken is freed first/;
    const says = { detail: step.test(problem.detail), line: step.test(run.stderr.split('\n').find((line) => line.startsWith('gb: credential_not_stored: ')) ?? '') };
    const moved = `${target}.TEST-moved`;
    if (says.detail) renameSync(target, moved);
    const recovered = await world.gb(problem.recovery.split(' ').slice(1));
    assert.deepEqual({ says, status: recovered.status }, { says: { detail: true, line: true }, status: 0 }, `the recovery as printed: ${recovered.stdout}${recovered.stderr}`);
    const rotation = JSON.parse(recovered.stdout) as { replaces: string; stored: { kind: string; location: string } };
    assert.deepEqual([rotation.replaces, rotation.stored], [problem.credential.keyId, { kind: 'file-0600', location: target }], 'the key that reached no store rotated into the destination');
    assert.equal(readFileSync(moved, 'utf8'), TAKEN, 'the file that took the destination, moved and kept whole');
});

// @lesson -- red with a key's recovery into the keychain while a key it replaced still holds the item (apps/cli/src/commands/keys.ts,
// issueTo): run as printed, the keychain's check refuses it before its request, and the key made lives on, stored nowhere.
test('@lesson a rotation with an overlap into the keychain whose store is not confirmed recovers into a new file the CLI chose: run as printed, it ends the key made at once and stores its heir there, the key it replaced holding until its overlap ends', { skip: !KEYCHAIN_HERE && 'the keychain is macOS\'s' }, async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId } = await personMakesWorkspace(world);
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest']), 'a key into the keychain');
    // The rotation with an hour's overlap, its heir handed to a tool that writes nothing, ends 0 and leaves its output held past the bound.
    const pidFile = join(world.home, 'TEST-left.pid');
    const { spawn } = childProcess;
    const spawned = t.mock.method(childProcess, 'spawn', ((command: string, args: string[], options: object) => {
        if (!(command === '/usr/bin/security' && args[0] === '-i')) return spawn(command, args, options);
        return spawn('/bin/sh', ['-c', `cat > /dev/null; sleep 30 & echo $! > '${pidFile}'; exit 0`], options);
    }) as never);
    syncBuiltinESMExports();
    t.after(() => { spawned.mock.restore(); syncBuiltinESMExports(); });
    let [out, err] = ['', ''];
    const status = await within(main({
        argv: ['--admin', 'keys', 'create', '--replaces', old.keyId, '--overlap', '1h', '--operations', 'ingest'], env: world.env(), cwd: world.workdir, platform: process.platform,
        signal: new AbortController().signal, streams: { out: (text) => { out += text; }, err: (text) => { err += text; } },
        stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (path) => readFileSync(path),
    }), 60_000, 'waiting');
    spawned.mock.restore();
    syncBuiltinESMExports();
    try { process.kill(Number(readFileSync(pidFile, 'utf8')), 'SIGKILL'); } catch { /* ended */ }
    assert.equal(status, 1, `the outcome's class: ${out}${err}`);
    const problem = JSON.parse(out) as NotStored;
    const heir = (await keyRows(world)).find((k) => k.replaces === old.keyId)!;
    assert.equal(problem.store.held, 'unconfirmed');
    assert.equal(fresh(world, problem.recovery), `gb --profile default --admin keys create --project ${projectId} --replaces ${heir.key_id} --overlap 0 --app ${appId} --spaces ${problem.recovery!.split('--spaces ')[1]!.split(' ')[0]} --operations ingest --clear on_request --out <state>/credentials-default-<hex>`);
    assert.equal(keychainItem(world, keyAccount('default', projectId, appId))?.keyId, old.keyId, 'the control: the item holds the key replaced, the heir never written');
    // The recovery as a shell reads it: the heir ended at once, its own heir in the file named.
    const words = wordsOf(problem.recovery!);
    const recovered = ok<{ keyId: string; stored: { kind: string; location: string } }>(await world.gb(words.slice(1)), 'the recovery, run as printed');
    assert.deepEqual(recovered.stored, { kind: 'file-0600', location: words.at(-1) });
    const rows = await keyRows(world);
    const after = (id: string) => rows.find((k) => k.key_id === id)!;
    assert.equal(after(heir.key_id).expires_at.getTime(), after(recovered.keyId).created_at.getTime(), 'the key made ended at once');
    assert.ok(after(old.keyId).revoked_at === null && after(old.keyId).expires_at.getTime() > world.h.clock.now(), 'the key it replaced holds until its overlap ends');
});

// @lesson -- red with a key's recovery into a file the CLI chose printed as a command where its state folder can take none (apps/cli/src/
// commands/keys.ts, issueTo): run as it is, <path> would name the file; its template, or why, unsaid.
test('@lesson a rotation with an overlap into the keychain whose store fails, where the CLI\'s state folder cannot take a file, names no command to run: recovery null, its template with <path> a parameter on a line of its own, and why', { skip: !KEYCHAIN_HERE && 'the keychain is macOS\'s' }, async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId } = await personMakesWorkspace(world);
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest']), 'a key into the keychain');
    // The state folder writable by its group, as a umask of 002 makes it: a file of a secret is never made there.
    mkdirSync(stateOf(world), { recursive: true, mode: 0o700 });
    chmodSync(stateOf(world), 0o770);
    // The rotation's heir handed to a tool that refuses it at once: the branch is the store's failure, whatever the keychain answered.
    const run = await withTool(t, world, 'cat > /dev/null; exit 1', ['--admin', 'keys', 'create', '--replaces', old.keyId, '--overlap', '1h', '--operations', 'ingest']);
    assert.equal(run.status, 1, `the outcome's class: ${run.out}${run.err}`);
    const problem = JSON.parse(run.out) as NotStored;
    const heir = (await keyRows(world)).find((k) => k.replaces === old.keyId)!;
    assert.deepEqual([problem.store.held, problem.recovery], ['none', null], 'no command to run');
    assert.match(problem.recoveryTemplate ?? '',
        new RegExp(`^gb --profile default --admin keys create --project ${projectId} --replaces ${heir.key_id} --overlap 0 --app ${appId} --spaces \\S+ --operations ingest --clear on_request --out <path>$`, 'u'));
    assert.match(problem.detail, /No ready command recovers it: the CLI's state folder cannot take a file \(--out's folder is writable by other users\)\.$/u);
    const lines = run.err.split('\n');
    assert.deepEqual([lines.some((line) => line.startsWith('gb: to recover: ')), lines.includes(`gb: to recover, <path> a new file of yours: ${problem.recoveryTemplate}`)], [false, true],
        'no command to run printed, the template on a line of its own');
    assert.deepEqual(readdirSync(stateOf(world)).filter((name) => name.startsWith('credentials-')), [], 'no file made there');
});

// @lesson -- red with a key's recovery taken out of the file --out named once a key it replaced still holds (apps/cli/src/commands/keys.ts,
// issueTo): a file destination meets no keychain's check, and the recovery goes back to it, freed first, never to a file of the CLI's.
test('@lesson a rotation with an overlap to a file whose destination is taken once the core committed recovers into that destination, freed first', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', join(world.home, 'TEST-old.env')]), 'the old key, to a file');
    const target = join(world.home, 'TEST-heir.env');
    const canaries: string[] = [];
    front.arm(isIssue, { after: takeTheDestination(target, 'apiKey', canaries) });
    const problem = notStored(await world.gb(['--profile', 'front', '--admin', 'keys', 'create', '--replaces', old.keyId, '--overlap', '1h', '--operations', 'ingest', '--out', target]), canaries);
    assert.equal(problem.replaced?.state, 'live', 'the control: the key replaced holds through its overlap');
    assert.ok(problem.recovery?.endsWith(` --out ${target}`), `the destination the command named: ${problem.recovery}`);
});

// @lesson -- red with a key's recovery that names neither the project nor the browser the command had (apps/cli/src/commands/keys.ts,
// rotationWords): run as printed where the command ran, outside an app's folder, it is refused for want of a project; on a host whose
// browser does not open, its sign-in prints no address and waits.
test('@lesson a key\'s recovery keeps the command\'s project and its browser left closed: made outside an app\'s folder with --project and --no-browser, its destination taken once the core committed, it runs as printed there, on a host whose browser does not open', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId } = await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.h.server.url);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front, through the front');
    // A folder of no app's: the project, the app and the Spaces named by their flags.
    const elsewhere = join(world.home, 'TEST-elsewhere');
    mkdirSync(elsewhere, { mode: 0o700 });
    const named = ['--project', projectId, '--app', appId, '--spaces', spaceId, '--operations', 'ingest'];
    const old = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', ...named, '--out', join(elsewhere, 'TEST-old.env')], { cwd: elsewhere }), 'the old key, its project named');
    const target = join(elsewhere, 'TEST-heir.env');
    const canaries: string[] = [];
    front.arm(isIssue, { after: takeTheDestination(target, 'apiKey', canaries) });
    const problem = notStored(await noBrowser(world, ['--profile', 'front', '--no-browser', '--admin', 'keys', 'create', ...named, '--replaces', old.keyId, '--overlap', '0', '--out', target], elsewhere), canaries);
    const heir = (await keyRows(world)).find((k) => k.replaces === old.keyId)!;
    assert.equal(problem.recovery,
        `gb --profile front --no-browser --admin keys create --project ${projectId} --replaces ${heir.key_id} --overlap 0 --app ${appId} --spaces ${spaceId} --operations ingest --clear on_request --out ${target}`);
    // The recovery as a shell reads it, in the folder the command ran in, once the destination is free, through the harness's own connection.
    rmSync(target);
    const recovered = await noBrowser(world, wordsOf(problem.recovery!).slice(1).map((word) => (word === 'front' ? 'default' : word)), elsewhere);
    assert.equal(recovered.status, 0, `the recovery, run as printed: ${recovered.stdout}${recovered.stderr}`);
    const rotation = JSON.parse(recovered.stdout) as { keyId: string; replaces: string; stored: { kind: string; location: string } };
    assert.deepEqual([rotation.replaces, rotation.stored], [heir.key_id, { kind: 'file-0600', location: target }]);
    const after = await keyRows(world);
    assert.equal(after.find((k) => k.key_id === heir.key_id)!.expires_at.getTime(), after.find((k) => k.key_id === rotation.keyId)!.created_at.getTime(), 'the key that reached no store ended at once');
});
