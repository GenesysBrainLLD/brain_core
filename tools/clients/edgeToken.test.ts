// `gb auth edge-token` and the TypeScript SDK's createEdgeToken on the real core, the
// operation's route the composition's on the world's public listener. The gbe_ the core minted, read back from where the CLI
// put it -- the keychain's item of its own, or the new file at 0600 of one line for `curl -H @<path>` --, never on the stdout or the
// stderr, with or without a terminal, each printed output the projection the view declares; the session's item untouched. A
// destination refused, a command under `gb --admin`, a profile with no session: refused before any request, no child at the core,
// beside the honest run's child. A store refused once the core minted: credential_not_stored, recovered by another mint into a new file. And
// the SDK minting the reply key for its call, opening the reply, its token a Secret; a reply rewritten in clear refused, no downgrade.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { CLI_COMMANDS, GenesysBrainError, Secret, type OperationId } from '../../packages/sdk/src/index.ts';
import { resolverOf, validate, type Json } from '../../packages/surface/src/jsonSchema.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { liveEdgeCredential } from '../../services/core/src/repositories/edgeCredential.ts';
import { loopbackFront, profileThrough } from './testing/front.ts';
import { keychainItem, ok } from './testing/person.ts';
import { PERSON, clientsWorld, type CliRun, type ClientsWorld } from './testing/world.ts';

/** Every token of a secret's forms: a bearer, an API key, an edge token. */
const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;
const GBE = /^gbe_[A-Za-z0-9_-]{43}$/;
const COMMAND = 'gb auth edge-token';
const WAITS = { timeout: 240_000 };

/** The JSON a run printed: its stdout, or under a terminal the transcript's line that holds it, from its first brace. */
function printed(run: CliRun, terminal: boolean): Record<string, unknown> {
    const line = terminal ? run.stdout.split(/\r?\n/).find((l) => l.includes('{')) ?? '' : run.stdout;
    return JSON.parse(terminal ? line.slice(line.indexOf('{')) : line) as Record<string, unknown>;
}

/** The run printed the projection the view declares, and neither the token nor any token of a secret's form on either stream. */
function heldR4(run: CliRun, terminal: boolean, token: string): Record<string, unknown> {
    assert.equal(run.status, 0, `${COMMAND}: ${run.stdout}\n${run.stderr}`);
    assert.match(token, GBE, 'the control: the canary is the gbe_ itself, read back from where the CLI put it');
    const both = `${run.stdout}\n${run.stderr}`;
    assert.ok(!both.includes(token), `${COMMAND}${terminal ? ' under a terminal' : ''}: the gbe_ on its output`);
    assert.doesNotMatch(both, SECRET_FORMS, `${COMMAND}: a token of a secret's form on its output`);
    const projection = printed(run, terminal);
    const output = CLI_COMMANDS.find((c) => c.command === COMMAND)?.outputs.find((o) => o.status === '201');
    assert.ok(output !== undefined && output.kind === 'projection' && output.stdout !== undefined);
    assert.deepEqual(validate(projection as Json, output.stdout as Json, resolverOf(output.stdout as Json)), [], 'the projection holds its declared stdout');
    assert.deepEqual(Object.keys(projection).sort(), ['audience', 'expiresAt', 'stored']);
    assert.equal(projection.audience, 'edge-rest');
    return projection;
}

/** The gbe_ of an edge credential's file, and the file's state: a file of its own at 0600, one line, the header curl sends. */
function fileToken(path: string): string {
    const stat = lstatSync(path);
    assert.ok(stat.isFile() && !stat.isSymbolicLink() && stat.nlink === 1, `${path} is a file of its own`);
    assert.equal(stat.mode & 0o777, 0o600, `${path} is at 0600`);
    const matched = /^Authorization: Bearer (gbe_[A-Za-z0-9_-]{43})\n$/.exec(readFileSync(path, 'utf8'));
    assert.ok(matched !== null, `${path} is one line, Authorization: Bearer and the gbe_`);
    return matched[1] as string;
}

/** The gbe_ of the keychain's item of the profile's edge credential: an item of its own kind. */
function itemToken(world: ClientsWorld, account = 'default/edge-token'): string {
    const item = keychainItem(world, account);
    assert.ok(item !== null, `the keychain holds ${account}`);
    assert.deepEqual([item.format, item.kind, item.audience, Object.keys(item).sort()], ['gb-credential/1', 'edgeToken', 'edge-rest', ['audience', 'bearer', 'expiresAt', 'format', 'kind']]);
    return String(item.bearer);
}

/** The children the person's sessions have at the core: rows of the REST edge's audience. */
const children = async (world: ClientsWorld): Promise<number> => Number((await world.h.scratch.sql<Array<{ n: string }>>`
    SELECT count(*)::text AS n FROM core.authentication_sessions WHERE subject = ${PERSON} AND audience = 'edge-rest'`)[0]!.n);

/** The requests to POST /v1/edge-tokens the core answered so far. */
const minted = (world: ClientsWorld): number => world.h.answered.filter((a) => a.method === 'POST' && a.path === '/v1/edge-tokens').length;

/** Whether `token` holds at the REST edge now, read through its mother as every admission reads it. */
const holds = async (world: ClientsWorld, token: string): Promise<boolean> =>
    (await liveEdgeCredential(world.h.database.db, { tokenHash: bearerSecretHash(token), at: world.h.clock.now(), audience: 'edge-rest' })).length === 1;

test('gb auth edge-token, without and with a terminal: the gbe_ read back from the keychain\'s item of its own or the file of one line at 0600, on neither stream; the declared projection; the session\'s item untouched', WAITS, async (t) => {
    const world = await clientsWorld(t);
    const keychain = world.keychain !== null;
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    const session = join(world.home, 'session.env');
    ok(await world.gb(['auth', 'login', ...(keychain ? [] : ['--out', session])]), 'gb auth login');
    const env = keychain ? {} : { env: { GB_CREDENTIALS: session } };
    const before = keychain ? keychainItem(world, 'default/session') : readFileSync(session, 'utf8');
    const runs: Array<{ readonly store: 'keychain' | 'file'; readonly terminal: boolean }> = [
        ...(keychain ? [{ store: 'keychain' as const, terminal: false }, { store: 'keychain' as const, terminal: true }] : []),
        { store: 'file', terminal: false }, { store: 'file', terminal: true },
    ];
    const tokens: string[] = [];
    for (const { store, terminal } of runs) {
        const out = join(world.home, `edge-${store}-${String(terminal)}.header`);
        const run = await world.gb(['auth', 'edge-token', ...(store === 'file' ? ['--out', out] : [])], { terminal, ...env });
        const token = store === 'file' ? fileToken(out) : itemToken(world);
        const projection = heldR4(run, terminal, token);
        assert.deepEqual(projection.stored, store === 'file' ? { kind: 'file-0600', location: out } : { kind: 'keychain', location: 'genesysbrain/default/edge-token' });
        assert.equal(projection.expiresAt, new Date(world.h.clock.now() + 900_000).toISOString(), 'its 15 minutes from the mint');
        assert.ok(await holds(world, token), 'the gbe_ stored is the core\'s, live at the REST edge');
        tokens.push(token);
    }
    assert.equal(new Set(tokens).size, runs.length, 'a new gbe_ each run');
    assert.equal(await children(world), runs.length, 'one child each run');
    assert.deepEqual(keychain ? keychainItem(world, 'default/session') : readFileSync(session, 'utf8'), before, 'the session\'s own store untouched');
    // What the command takes, as `gb describe` says it: the reply key is the SDK's to mint, no argument of the command's.
    const described = ok<{ arguments: unknown[]; flags: string[] }>(await world.gb(['describe', 'auth', 'edge-token']), 'gb describe auth edge-token');
    assert.deepEqual([described.arguments, described.flags], [[], ['keychain', 'out']]);
});

test('a destination refused before any request -- a file that exists, -, a folder not there --, the command under gb --admin, a profile with no session: no child at the core; the honest run, the control', WAITS, async (t) => {
    const world = await clientsWorld(t);
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    // No session yet: credential_missing, before any request.
    const none = await world.gb(['auth', 'edge-token', '--out', join(world.home, 'none.header')]);
    assert.deepEqual([none.status, (JSON.parse(none.stdout) as { code: string }).code, minted(world)], [3, 'credential_missing', 0]);
    const session = join(world.home, 'session.env');
    ok(await world.gb(['auth', 'login', ...(world.keychain === null ? ['--out', session] : [])]), 'gb auth login');
    const env = world.keychain === null ? { env: { GB_CREDENTIALS: session } } : {};
    const there = join(world.home, 'there.header');
    writeFileSync(there, 'TEST\n', { mode: 0o600 });
    for (const [out, code] of [[there, 'out_exists'], ['-', 'out_refused'], [join(world.home, 'missing', 'e.header'), 'out_refused']] as const) {
        const run = await world.gb(['auth', 'edge-token', '--out', out], env);
        assert.equal(run.status, 2, `${out}: ${run.stdout}`);
        assert.equal((JSON.parse(run.stdout) as { code: string }).code, code, out);
        assert.equal(minted(world), 0, `${out}: refused before the request`);
    }
    assert.equal(readFileSync(there, 'utf8'), 'TEST\n', 'the file that was there untouched');
    // Under gb --admin: refused before the administrator's session is opened, and before any request of its own.
    const sessionsBefore = world.h.answered.filter((a) => a.path === '/v1/sessions').length;
    const admin = await world.gb(['--admin', 'auth', 'edge-token', '--out', join(world.home, 'admin.header')], env);
    assert.equal(admin.status, 2, admin.stdout);
    assert.match(admin.stderr, /data plane's session, never of the administrator's/);
    assert.deepEqual([world.h.answered.filter((a) => a.path === '/v1/sessions').length - sessionsBefore, minted(world)], [0, 0], 'no administrator\'s session opened, no child asked');
    assert.equal(await children(world), 0, 'no child at the core');
    const control = join(world.home, 'control.header');
    ok(await world.gb(['auth', 'edge-token', '--out', control], env), 'the control: a new file');
    assert.deepEqual([minted(world), await children(world)], [1, 1]);
    assert.ok(await holds(world, fileToken(control)));
});

// @lesson -- red with an edge credential's recovery that names the command that failed (apps/cli/src/commands/auth.ts, edgeToken): run again,
// it meets the destination that refused, while the first credential's fate and its end go unsaid.
test('@lesson a store refused once the core minted: credential_not_stored, exit 1, the gbe_ on neither stream, said ending unused at its expiry; the recovery another destination, a new file the CLI chose in its state folder, which run as printed mints another there', WAITS, async (t) => {
    const world = await clientsWorld(t);
    // A profile through a front of the suite's, which takes the reservation's name while the request is at the core.
    const front = await loopbackFront(t, world.connect);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front');
    if (world.keychain === null) ok(await world.gb(['--profile', 'front', 'auth', 'login', '--out', join(world.home, 'front-session.env')]), 'gb auth login front');
    else ok(await world.gb(['--profile', 'front', 'auth', 'login']), 'gb auth login front');
    const frontEnv = world.keychain === null ? { env: { GB_CREDENTIALS: join(world.home, 'front-session.env') } } : {};
    const out = join(world.home, 'taken.header');
    front.arm((method, path) => method === 'POST' && path === '/v1/edge-tokens', {
        after: () => {
            unlinkSync(out);
            writeFileSync(out, 'TEST: another hand\'s\n', { mode: 0o600 });
        },
    });
    const refused = await world.gb(['--profile', 'front', 'auth', 'edge-token', '--out', out], frontEnv);
    assert.equal(front.met(), 1);
    assert.equal(refused.status, 1, refused.stdout);
    const problem = JSON.parse(refused.stdout) as {
        code: string; action: string; detail: string; credential: Record<string, unknown>; recovery: string; store: { kind: string; location: string; held: string };
    };
    assert.deepEqual([problem.code, problem.action, problem.credential.kind, problem.credential.audience, problem.store.kind, problem.store.location, problem.store.held],
        ['credential_not_stored', 'none', 'edgeToken', 'edge-rest', 'file-0600', out, 'none']);
    assert.match(problem.detail, /^an edge credential \(edge-rest, until [^)]+\) was made at the core, and --out's file does not hold its secret: it ends unused at its expiry\./u, 'its end said');
    const state = join(world.home, '.local', 'state', 'genesysbrain');
    assert.equal(problem.recovery.replace(/-[0-9a-f]{12}$/u, '-<hex>'), `gb --profile front auth edge-token --out ${state}/edge-token-front-<hex>`, 'another destination, never the command that failed');
    assert.ok(refused.stderr.split('\n').includes(`gb: to recover: ${problem.recovery}`));
    assert.doesNotMatch(`${refused.stdout}\n${refused.stderr}`, SECRET_FORMS, 'no gbe_ on either stream');
    assert.equal(readFileSync(out, 'utf8'), 'TEST: another hand\'s\n', 'the other hand\'s file untouched');
    assert.equal(await children(world), 1, 'the child minted at the core, stored nowhere');
    // The recovery as a shell reads it, nothing freed first: another child, in the file it named.
    const words = spawnSync('/bin/sh', ['-c', `set -- ${problem.recovery}; printf '%s\\0' "$@"`], { encoding: 'utf8' }).stdout.split('\0').slice(0, -1);
    ok(await world.gb(words.slice(1), frontEnv), 'the recovery, run as printed');
    assert.ok(await holds(world, fileToken(words.at(-1)!)));
    assert.equal(await children(world), 2);
    assert.equal(readFileSync(out, 'utf8'), 'TEST: another hand\'s\n', 'the file that refused untouched still');
});

test('the TypeScript SDK\'s createEdgeToken on the real route: its reply key minted for the call, its answer opened, the token a Secret; a reply rewritten in clear, or another request\'s, refused -- the child minted at the core all the same', WAITS, async (t) => {
    const world = await clientsWorld(t);
    const { bearer, key } = await world.h.signIn(PERSON);
    const credential = { kind: 'session' as const, bearer, clientKey: key, use: 'data' as const };
    const front = await loopbackFront(t, world.connect);
    const sdk = world.sdk(credential, { connect: front.url });
    let captured = '';
    front.arm((method, path) => method === 'POST' && path === '/v1/edge-tokens', { after: (_status, body) => { captured = body.toString('utf8'); } });
    const created = await sdk.call('createEdgeToken' as OperationId, {} as never) as unknown as Record<string, unknown>;
    assert.ok(created.token instanceof Secret, 'the token a Secret');
    assert.match(created.token.reveal(), GBE);
    assert.deepEqual([created.audience, created.expiresAt], ['edge-rest', new Date(world.h.clock.now() + 900_000).toISOString()]);
    assert.ok(!JSON.stringify(created).includes(created.token.reveal()) && !captured.includes(created.token.reveal()), 'printed it is redacted; on the wire it was encrypted');
    assert.deepEqual(Object.keys(JSON.parse(captured) as object), ['reply']);
    assert.ok(await holds(world, created.token.reveal()));
    // A reply key the caller gives is refused before any request: it is the call's to mint.
    await assert.rejects(sdk.call('createEdgeToken' as OperationId, { replyKey: key.publicJwk } as never), (error: unknown) => error instanceof GenesysBrainError && error.code === 'invalid_request');
    assert.equal(minted(world), 1);
    // The plaintext in clear, as a peer that downgrades the reply would answer: reply_malformed. Another request's reply, the first
    // call's, which another reply key opens: reply_not_for_request. Each after the core minted, the child stored nowhere.
    const clear = JSON.stringify({ token: `gbe_${'T'.repeat(43)}`, expiresAt: String(created.expiresAt), audience: 'edge-rest' });
    for (const [body, code] of [[clear, 'reply_malformed'], [captured, 'reply_not_for_request']] as const) {
        front.arm((method, path) => method === 'POST' && path === '/v1/edge-tokens', { rewrite: (status) => ({ status, body }) });
        await assert.rejects(sdk.call('createEdgeToken' as OperationId, {} as never), (error: unknown) => {
            assert.ok(error instanceof GenesysBrainError);
            assert.deepEqual([error.code, error.action, error.status, error.retryable], [code, 'none', null, false]);
            assert.doesNotMatch(JSON.stringify(error.toProblem()), SECRET_FORMS);
            return true;
        });
    }
    assert.deepEqual([minted(world), await children(world)], [3, 3], 'the core minted each time');
});
