// The administrator's session no keychain keeps -- under --no-keep, and wherever there is none --, the client's half: `gb --admin` mints
// it for a key made in its process, holds it in memory alone -- in no keychain and no
// file, which these suites search, the data plane's session found there as the search's control -- and closes it with a logout when
// the process ends, at a signal too; a command whose operation wants the administrator's session is refused before any request
// outside `gb --admin`, and runs inside it. The one a keychain keeps is tools/clients/adminKept.test.ts's. And the exchange presented again
// with another use: it mints a session bound to the honest key, of no use without that key's private half. THE DATA PLANE'S SESSION beside
// it: `gb auth rotate-key` acts on the one session the profile stores, never the administrator's, refused before any request under
// `gb --admin`; the rotation leaves the core's row and the keychain's item naming one key; `gb auth logout` ends at the core the session whose
// item it removes; a key the environment names is never what is rotated, and a session a file keeps is rotated into a new file, none written
// over.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exchangeProof, generateClientKey, importClientKeyPkcs8, newNonceSalt, nonceCommitment } from '../../packages/client/src/index.ts';
import { GenesysBrainError, MCP_TOOLS, PROBLEMS, type Credential } from '../../packages/sdk/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { keychainItem, keychainItems, ok, personMakesWorkspace } from './testing/person.ts';
import { KEYCHAIN_HERE, PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

type SessionRow = { readonly session_use: string; readonly client_key_thumbprint: string; readonly token_hash: string; readonly revoked_at: Date | null };

const sessionsOf = (world: ClientsWorld) => world.h.scratch.sql<SessionRow[]>`
    SELECT session_use, client_key_thumbprint, token_hash, revoked_at FROM core.authentication_sessions WHERE subject = ${PERSON} ORDER BY created_at`;

/** Every file below `dir`, its text. */
function filesBelow(dir: string): Array<{ readonly path: string; readonly text: string }> {
    const out: Array<{ readonly path: string; readonly text: string }> = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...filesBelow(path));
        else if (entry.isFile() && statSync(path).size < 4_000_000) out.push({ path, text: readFileSync(path, 'latin1') });
    }
    return out;
}

/** What the world's home and keychain hold of credentials: each bearer's hash, each client key's thumbprint. */
async function heldAnywhere(world: ClientsWorld): Promise<{ readonly bearerHashes: Set<string>; readonly thumbprints: Set<string> }> {
    const texts = filesBelow(world.home).map((f) => f.text);
    for (const { service, account } of keychainItems(world)) texts.push(JSON.stringify(keychainItem(world, account, service)));
    const bearerHashes = new Set<string>();
    const thumbprints = new Set<string>();
    for (const text of texts) {
        for (const [bearer] of text.matchAll(/gbs_[A-Za-z0-9_-]{43}/g)) bearerHashes.add(createHash('sha256').update(bearer).digest('hex'));
        for (const [pkcs8] of text.matchAll(/MIG[A-Za-z0-9+/]{100,}={0,2}/g)) {
            try {
                thumbprints.add((await importClientKeyPkcs8(pkcs8)).thumbprint);
            } catch { /* not a client key */ }
        }
    }
    return { bearerHashes, thumbprints };
}

test('the administrator\'s session under --no-keep: its key in no keychain and no file, closed when the process ends; outside gb --admin a write of the administration is refused before any request', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const sessions = await sessionsOf(world);
    const admins = sessions.filter((s) => s.session_use === 'admin');
    const data = sessions.filter((s) => s.session_use === 'data');
    assert.equal(admins.length, 3, 'the project, the Space and the app, each under a gb --admin of its own');
    for (const admin of admins) assert.ok(admin.revoked_at !== null, 'each administrator\'s session closed by the process that opened it');
    assert.equal(new Set(admins.map((a) => a.client_key_thumbprint)).size, 3, 'a key of its own each time');
    const held = await heldAnywhere(world);
    // The control: the data plane's session, which the CLI stores, is found where it is.
    assert.equal(data.length, 1);
    assert.ok(held.thumbprints.has(data[0]!.client_key_thumbprint), 'the search finds the stored session\'s key');
    assert.ok(held.bearerHashes.has(data[0]!.token_hash), 'the search finds the stored session\'s bearer');
    for (const admin of admins) {
        assert.ok(!held.thumbprints.has(admin.client_key_thumbprint), 'the administrator\'s key in no keychain and no file');
        assert.ok(!held.bearerHashes.has(admin.token_hash), 'the administrator\'s bearer in no keychain and no file');
    }
    if (world.keychain !== null) assert.ok(keychainItems(world).every(({ service, account }) => service === 'genesysbrain' && (account === 'default/session' || account.startsWith('default/key/'))), 'the keychain holds the data plane alone');

    // Outside gb --admin: refused before any request -- no flow at the provider, nothing answered by the core.
    const answered = world.h.answered.length;
    const flows = world.provider.authorizations.length;
    for (const args of [['apps', 'create', 'TEST-other', '--kind', 'agent'], ['keys', 'create', '--operations', 'ingest'], ['keys', 'revoke', 'key_000000000000000000000000']]) {
        const run = await world.gb(args);
        assert.equal(run.status, 3, `${args.join(' ')}: ${run.stdout}`);
        assert.deepEqual(JSON.parse(run.stdout), {
            code: 'admin_session_required', action: 'use_admin_session', retryable: false, title: 'An administrator\'s session is required', status: null,
            detail: JSON.parse(run.stdout).detail, nextStep: PROBLEMS.admin_session_required!.nextStep,
        });
    }
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    assert.equal(world.provider.authorizations.length, flows, 'no flow at the provider');
    // And inside it, the same command runs: the refusal is the session's, not the command's.
    const inside = await world.gb(['--admin', 'apps', 'create', 'TEST-other', '--kind', 'agent']);
    assert.equal(inside.status, 0, inside.stdout + inside.stderr);
});

test('a signal ends gb --admin with a session no keychain keeps closed: SIGTERM while its shell waits, the logout made, the status the shell\'s', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const before = (await sessionsOf(world)).length;
    const shell = world.start(['--admin', '--no-keep']);
    await shell.stderrMatching(/the administrator's session is open/);
    const open = (await sessionsOf(world)).slice(before);
    assert.equal(open.length, 1);
    assert.equal(open[0]!.session_use, 'admin');
    assert.equal(open[0]!.revoked_at, null, 'open while the shell waits');
    shell.child.kill('SIGTERM');
    const ended = await shell.done;
    assert.equal(ended.status, 143, ended.stderr);
    assert.match(ended.stderr, /the administrator's session is closed/);
    assert.ok((await sessionsOf(world)).slice(before)[0]!.revoked_at !== null, 'closed at the signal');
});

test('the exchange presented again with another use mints a session bound to the honest key, of no use without its private half', async (t) => {
    const world = await clientsWorld(t);
    const honest = await generateClientKey();
    const nonceSalt = newNonceSalt();
    const providerToken = await world.h.idp.token(PERSON, { claims: { nonce: await nonceCommitment(honest.thumbprint, nonceSalt) } });
    const proof = await exchangeProof(honest, { origin: ORIGIN, iat: Math.floor(world.h.clock.now() / 1000), providerToken });
    const exchange = (use: 'data' | 'admin') => fetch(`${world.h.server.url}/v1/sessions`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ providerToken, clientKey: honest.publicJwk, nonceSalt, proof, use }),
    });
    const honestAnswer = await exchange('data');
    assert.equal(honestAnswer.status, 201);
    // The capture presented again, its use changed: the proof does not cover the use, so the core mints.
    const replayed = await exchange('admin');
    assert.equal(replayed.status, 201);
    const { bearer, use } = await replayed.json() as { bearer: string; use: string };
    assert.equal(use, 'admin');
    const [row] = await world.h.scratch.sql<Array<{ client_key_thumbprint: string }>>`
        SELECT client_key_thumbprint FROM core.authentication_sessions WHERE token_hash = ${createHash('sha256').update(bearer).digest('hex')}`;
    assert.equal(row!.client_key_thumbprint, honest.thumbprint, 'bound to the honest key');
    // Whoever replayed holds the bearer and not the key: with a key of its own, refused; with none, refused.
    const thief = await generateClientKey();
    const asThief: Credential = { kind: 'session', bearer, clientKey: thief, use: 'admin' };
    const refused = await world.sdk(asThief).getCurrentCredential({}).catch((error: unknown) => error);
    assert.ok(refused instanceof GenesysBrainError && refused.status === 401, String(refused));
    const bare = await fetch(`${world.h.server.url}/v1/credentials/current`, { headers: { authorization: `Bearer ${bearer}` } });
    assert.equal(bare.status, 401);
    assert.equal((await bare.json() as { code: string }).code, 'client_proof_missing');
    // The honest key's holder uses it: the control that the session lives and is the honest key's.
    const asHonest = await world.sdk({ kind: 'session', bearer, clientKey: honest, use: 'admin' }).getCurrentCredential({});
    assert.equal(asHonest.sessionUse, 'admin');
});

const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The person's data-plane session as the CLI stores it: the keychain's item, or, where the world has none, the file `gb auth login --out` wrote. */
function storedSession(world: ClientsWorld): unknown {
    return world.keychain === null ? readFileSync(join(world.home, 'session.env'), 'utf8') : keychainItem(world, 'default/session');
}

test('under gb --admin, gb auth rotate-key is refused before any request, as a command and in the shell; every session and the stored one as they were', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const stored = storedSession(world);
    assert.ok(stored !== null, 'the person\'s data session is stored');
    const rows = await sessionsOf(world);
    const answered = world.h.answered.length;
    const flows = world.provider.authorizations.length;
    const run = await world.gb(['--admin', 'auth', 'rotate-key']);
    assert.equal(run.status, 2, `gb --admin auth rotate-key: ${run.stdout}${run.stderr}`);
    const problem = JSON.parse(run.stdout) as { code: string; action: string; detail: string };
    assert.deepEqual([problem.code, problem.action], ['usage', 'fix_request']);
    assert.match(problem.detail, /takes no new key, it ends in 15 minutes at most/);
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    assert.equal(world.provider.authorizations.length, flows, 'no administrator\'s session opened for it');
    assert.deepEqual(await sessionsOf(world), rows, 'every session as it was');
    // The shell opens the administrator's session for the commands it reads: refused there as well, with no request of its own.
    const shell = await world.gb(['--admin', '--no-keep'], { stdin: 'auth rotate-key\n' });
    assert.equal(shell.status, 2, shell.stdout + shell.stderr);
    assert.deepEqual(shell.stdout.trim().split('\n').map((line) => (JSON.parse(line) as { code: string }).code), ['usage']);
    assert.deepEqual(world.h.answered.slice(answered).map((a) => `${a.method} ${a.path}`), ['POST /v1/sessions', 'DELETE /v1/sessions/current'],
        'the shell\'s own exchange and its own logout, nothing else');
    const after = await sessionsOf(world);
    const byHash = new Map(after.map((s) => [s.token_hash, s]));
    for (const row of rows) assert.deepEqual(byHash.get(row.token_hash), row, 'every session before the shell as it was');
    const opened = after.filter((s) => !rows.some((r) => r.token_hash === s.token_hash));
    assert.equal(opened.length, 1, 'the shell\'s own session alone');
    assert.equal(opened[0]!.session_use, 'admin');
    assert.ok(opened[0]!.revoked_at !== null, 'the shell\'s session closed at its end');
    assert.deepEqual(storedSession(world), stored, 'the stored data session as it was');
    // The administrator's keys and bearers, of every session the suite opened, in no file and no keychain item; the data session's, there.
    const held = await heldAnywhere(world);
    for (const admin of after.filter((s) => s.session_use === 'admin')) {
        assert.ok(!held.thumbprints.has(admin.client_key_thumbprint), 'an administrator\'s key in no keychain and no file');
        assert.ok(!held.bearerHashes.has(admin.token_hash), 'an administrator\'s bearer in no keychain and no file');
    }
    const data = after.filter((s) => s.session_use === 'data');
    assert.equal(data.length, 1);
    assert.ok(held.thumbprints.has(data[0]!.client_key_thumbprint) && held.bearerHashes.has(data[0]!.token_hash), 'the control: the stored session found');
});

test('gb auth rotate-key rotates the session this profile keeps in the keychain, the core\'s row and the item naming one key; gb auth logout ends it at the core and removes its item', { skip: !KEYCHAIN_HERE && 'no keychain a suite can make on this system: the stored session is a file' }, async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const dataRows = async () => (await sessionsOf(world)).filter((s) => s.session_use === 'data');
    const thumbprintOf = async (item: Record<string, unknown> | null) => (await importClientKeyPkcs8(String(item?.clientKey))).thumbprint;
    const [before] = await dataRows();
    const item = keychainItem(world, 'default/session');
    assert.equal(sha256(String(item?.bearer)), before!.token_hash, 'the item is the row\'s session');
    assert.equal(await thumbprintOf(item), before!.client_key_thumbprint);
    ok(await world.gb(['auth', 'rotate-key']), 'gb auth rotate-key');
    const [rotated] = await dataRows();
    const next = keychainItem(world, 'default/session');
    assert.equal(rotated!.token_hash, before!.token_hash, 'the same session');
    assert.equal(rotated!.revoked_at, null);
    assert.notEqual(rotated!.client_key_thumbprint, before!.client_key_thumbprint, 'bound to a new key');
    assert.equal(await thumbprintOf(next), rotated!.client_key_thumbprint, 'the item names the key the core binds');
    assert.equal(next?.bearer, item?.bearer);
    ok(await world.gb(['auth', 'status']), 'gb auth status, with the rotated key');
    ok(await world.gb(['auth', 'logout']), 'gb auth logout');
    const [ended] = await dataRows();
    assert.ok(ended!.revoked_at !== null, 'ended at the core');
    assert.equal(keychainItem(world, 'default/session'), null, 'its item removed');
    const status = await world.gb(['auth', 'status']);
    assert.equal(status.status, 3, status.stdout);
    assert.equal((JSON.parse(status.stdout) as { code: string }).code, 'credential_missing');
});

test('gb auth rotate-key with GB_CREDENTIALS or GB_API_KEY naming another credential is refused before any request, no file written over; gb auth logout with GB_CREDENTIALS ends the file\'s session alone', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const file = join(world.home, 'second-session.env');
    ok(await world.gb(['auth', 'login', '--out', file]), 'a second session, to a file');
    const fileText = readFileSync(file, 'utf8');
    const stored = storedSession(world);
    const rows = await sessionsOf(world);
    const answered = world.h.answered.length;
    const environments: ReadonlyArray<Readonly<Record<string, string>>> = [{ GB_CREDENTIALS: file }, { GB_API_KEY: 'TEST-not-a-key', GB_CLIENT_KEY: 'TEST-not-a-client-key' }];
    for (const env of environments) {
        const run = await world.gb(['auth', 'rotate-key'], { env });
        assert.equal(run.status, 2, `${Object.keys(env).join(' ')}: ${run.stdout}${run.stderr}`);
        const problem = JSON.parse(run.stdout) as { code: string; action: string };
        assert.deepEqual([problem.code, problem.action], ['another_credential_named', 'fix_request'], Object.keys(env).join(' '));
    }
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    assert.deepEqual(await sessionsOf(world), rows, 'every session as it was');
    assert.equal(readFileSync(file, 'utf8'), fileText, 'the file never written over');
    assert.deepEqual(storedSession(world), stored, 'the stored session as it was');
    // The logout of the file's session: ended at the core, the stored session live and its item kept, the file left to the person.
    const fileSession = sha256(/^GB_SESSION=(.*)$/m.exec(fileText)![1]!);
    const logout = await world.gb(['auth', 'logout'], { env: { GB_CREDENTIALS: file } });
    assert.equal(logout.status, 0, logout.stdout + logout.stderr);
    const after = await sessionsOf(world);
    assert.ok(after.find((s) => s.token_hash === fileSession)?.revoked_at !== null, 'the file\'s session ended at the core');
    const others = after.filter((s) => s.session_use === 'data' && s.token_hash !== fileSession);
    assert.equal(others.length, 1);
    assert.equal(others[0]!.revoked_at, null, 'the stored session live');
    assert.deepEqual(storedSession(world), stored, 'its item kept');
    assert.equal(readFileSync(file, 'utf8'), fileText, 'the file as it was, for the person to delete');
});

// @lesson -- red with the rotation of the keychain's session alone (apps/cli/src/commands/auth.ts, rotateKey): whoever keeps their session in a
// file, as on a host with no keychain, cannot change its key without signing in again. Red too with the new key written over the old file,
// which a kill or a full disk would leave holding neither; with the keychain's session rotated in the file's place; or with a new file left
// behind by a rotation the core refused.
test('@lesson gb auth rotate-key --out puts the session of the file GB_CREDENTIALS names under a new key in a new file, which calls from then on where the old one is refused, the old file and the keychain\'s session as they were; refused before any request, and nothing made, with a file that is there, a key\'s file, an API key beside it, or no file named; a rotation the core refuses leaves no new file', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const [file, next] = [join(world.home, 'second-session.env'), join(world.home, 'rotated.env')];
    ok(await world.gb(['auth', 'login', '--out', file]), 'a second session, to a file');
    const valuesOf = (path: string) => Object.fromEntries(readFileSync(path, 'utf8').split('\n').filter((line) => /^[A-Z_]+=/.test(line)).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
    const [text, held, stored, rows] = [readFileSync(file, 'utf8'), valuesOf(file), storedSession(world), await sessionsOf(world)];
    const theirs = sha256(held.GB_SESSION!);
    const run = await world.gb(['auth', 'rotate-key', '--out', next], { env: { GB_CREDENTIALS: file } });
    assert.deepEqual([run.status, run.stdout, run.stderr], [0, '',
        'gb: the session\'s key is rotated: name the file of --out, which keeps the session with the new one, in GB_CREDENTIALS from now on, and delete the one it names now, whose key proves the session no more\n'],
        'the two files by what names them: a path may hold a person\'s name');
    const fresh = valuesOf(next);
    assert.deepEqual([{ ...fresh, GB_CLIENT_KEY: '' }, statSync(next).mode & 0o777], [{ ...held, GB_CLIENT_KEY: '' }, 0o600], 'the same session, of the same person');
    const after = await sessionsOf(world);
    const thumbprint = async (values: Record<string, string>) => (await importClientKeyPkcs8(values.GB_CLIENT_KEY!)).thumbprint;
    assert.notEqual(await thumbprint(fresh), await thumbprint(held));
    assert.deepEqual([...after], rows.map((row) => (row.token_hash === theirs ? { ...row, client_key_thumbprint: after.find((one) => one.token_hash === theirs)!.client_key_thumbprint } : row)), 'every other session as it was');
    assert.equal(after.find((row) => row.token_hash === theirs)!.client_key_thumbprint, await thumbprint(fresh), 'the core binds the key the new file holds');
    assert.deepEqual([readFileSync(file, 'utf8'), storedSession(world)], [text, stored], 'the old file and the stored session as they were');
    ok(await world.gb(['auth', 'status'], { env: { GB_CREDENTIALS: next } }), 'gb auth status, by the new file');
    const old = await world.gb(['auth', 'status'], { env: { GB_CREDENTIALS: file } });
    assert.deepEqual([old.status, (JSON.parse(old.stdout) as { status: number }).status], [3, 401], 'the old key proves the session no more');
    // Refused before any request, no file made and none written over.
    const key = join(world.home, 'TEST-key.env');
    writeFileSync(key, `GB_API_KEY=gbk_${'K'.repeat(43)}\nGB_CLIENT_KEY=${held.GB_CLIENT_KEY}\n`, { mode: 0o600 });
    const third = join(world.home, 'third.env');
    const answered = world.h.answered.length;
    for (const [what, args, env, code] of [
        ['the file itself', ['--out', next], { GB_CREDENTIALS: next }, 'out_exists'], ['a file that is there', ['--out', file], { GB_CREDENTIALS: next }, 'out_exists'],
        ['no new file named', [], { GB_CREDENTIALS: next }, 'another_credential_named'], ['a key\'s file', ['--out', third], { GB_CREDENTIALS: key }, 'another_credential_named'],
        ['an API key beside it', ['--out', third], { GB_CREDENTIALS: next, GB_API_KEY: 'TEST', GB_CLIENT_KEY: 'TEST' }, 'another_credential_named'], ['no file\'s session', ['--out', third], {}, 'usage'],
    ] as const) {
        const refused = await world.gb(['auth', 'rotate-key', ...args], { env });
        assert.deepEqual([refused.status, (JSON.parse(refused.stdout) as { code: string }).code], [2, code], `${what}: ${refused.stdout}`);
    }
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    assert.deepEqual([valuesOf(next), readFileSync(file, 'utf8'), storedSession(world), await sessionsOf(world)], [fresh, text, stored, after]);
    // By the old key the core refuses the rotation: the new file reserved for it is taken away.
    const refused = await world.gb(['auth', 'rotate-key', '--out', third], { env: { GB_CREDENTIALS: file } });
    assert.deepEqual([refused.status, (JSON.parse(refused.stdout) as { status: number }).status, existsSync(third)], [3, 401, false]);
});

// @lesson -- red with the CLI's project's update reading its --masking otherwise than as the JSON the declaration holds (apps/cli/src/args.ts,
// valueOf), or the list answered of another order or version: an administrator's profile set wrong, or set again for the same list.
test('@lesson under gb --admin a project\'s masking profile is set from its JSON, the same list in another order makes no version, and the projects read give it back', async (t) => {
    const world = await clientsWorld(t);
    const { projectId } = await personMakesWorkspace(world);
    const set = async (off: readonly string[]) => ok<{ masking: { version: number; off: string[] } }>(
        await world.gb(['--admin', 'projects', 'update', '--project-id', projectId, '--masking', JSON.stringify({ off })]), `gb projects update ${off.join(' ')}`);
    const first = await set(['city', 'person']);
    const again = await set(['person', 'city']);
    assert.deepEqual([first.masking, again.masking], [{ version: 1, off: ['person', 'city'] }, { version: 1, off: ['person', 'city'] }]);
    const listed = ok<{ data: Array<{ projectId: string; masking: unknown }> }>(await world.gb(['--admin', 'projects', 'list']), 'gb projects list');
    assert.deepEqual(listed.data.find((p) => p.projectId === projectId)?.masking, { version: 1, off: ['person', 'city'] });
    assert.ok(MCP_TOOLS.length > 0 && MCP_TOOLS.every((tool) => tool.operationId !== 'updateProject'), 'no MCP tool sets a project\'s settings: an administrator\'s alone');
});

// @lesson -- red with an argument's component left unresolved in a command's view (apps/cli/src/commands/describe.ts, shownSchema): `gb
// projects update --help` naming MaskingProfileUpdate alone, with no form of its JSON, no word of one setting at least or of the data before.
test('@lesson gb projects update --help shows the masking profile\'s JSON form, one setting at least, and what a change does to the versions written before', async (t) => {
    const world = await clientsWorld(t);
    const view = ok<{ summary: string; arguments: Array<{ name: string; schema: { description?: string; properties?: object } }> }>(
        await world.gb(['projects', 'update', '--help']), 'gb projects update --help');
    const masking = view.arguments.find((a) => a.name === 'masking');
    assert.match(masking?.schema.description ?? '', /\{"off": \["person", "city"\]\}/u);
    assert.match(masking?.schema.description ?? '', /withholds that version until its document is sent again/u);
    assert.ok(masking?.schema.properties !== undefined && 'off' in masking.schema.properties, 'its members shown');
    assert.match(view.summary, /one at least/u);
});
