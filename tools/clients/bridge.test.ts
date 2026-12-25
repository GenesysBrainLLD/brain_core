// The CLI called from a program (docs/guide/cli-from-a-program.md), proved by a program with no SDK: tools/clients/testing/bridge.sh, POSIX
// sh, run with `sh` and apps/cli/bin first on its PATH, so that the `gb` it calls is the checkout's launcher, in the clients' world
// (tools/clients/testing/world.ts), against the real core, the masker's real server and the worker. The person's part is this test's, as
// the scenario has it: the profile, the project, two Spaces, the app, the folder's manifest, the agent's key where the CLI keeps it, and a
// second key, issued to a file and revoked. The program's part is the script's: every class of exit status, each by a run that must end in
// it, a job's stream followed to its end, one operation asked again by a second run, no secret on any stdout it reads. The test drives the
// world by what the script prints, never by a wait of its own: the worker starts once the script has shown the stream's first state, queued
// -- so the stream the program follows holds the job's states as they come, its end last --, and the masker goes down when the script asks
// for it, before the run that must end in 7. Then it holds the script's lines, and that nothing the program read or kept carries a secret
// of either key.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { CLI_VERSION } from '../../apps/cli/src/main.ts';
import type { WorldWorker } from '../sealed/testing/worker.ts';
import { clientsWorld, REPO, type ClientsWorld } from './testing/world.ts';

const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;

const SCRIPT = join(REPO, 'tools', 'clients', 'testing', 'bridge.sh');

/** The line the script shows when the stream gave its first state: the worker starts then. */
const FIRST_STATE = 'stream: line 1 queued';

/** The line the script waits on; the test answers it with `down` once the masker is down. */
const WAIT = 'bridge: waiting for the masker to go down';

/** The secret and the client key of a credential the CLI stored: the keychain's item of the manifest's key, or a file of --out. */
function secretsOf(world: ClientsWorld, account: string, file: string | null): readonly string[] {
    if (file !== null) {
        const values = Object.fromEntries(readFileSync(file, 'utf8').split('\n').map((line) => /^([A-Z_]+)=(.*)$/.exec(line)).filter((m) => m !== null).map((m) => [m[1]!, m[2]!]));
        return [values.GB_API_KEY!, values.GB_CLIENT_KEY!];
    }
    const read = spawnSync('security', ['find-generic-password', '-a', account, '-s', 'genesysbrain', '-w', world.keychain!], { encoding: 'utf8' });
    assert.equal(read.status, 0, read.stderr);
    const credential = JSON.parse(Buffer.from(read.stdout.trim(), 'base64url').toString('utf8')) as { readonly bearer: string; readonly clientKey: string };
    return [credential.bearer, credential.clientKey];
}

test('the CLI bridge: a POSIX shell program with no SDK runs gb from its PATH, follows a job\'s stream to its end, and reads each class of exit status off the real server, never a secret', { timeout: 180_000 }, async (t) => {
    const world = await clientsWorld(t);
    const gb = async (args: readonly string[]) => {
        const run = await world.gb(args);
        assert.equal(run.status, 0, `gb ${args.join(' ')}: ${run.stdout}${run.stderr}`);
        return run.stdout === '' ? {} : JSON.parse(run.stdout) as Record<string, unknown>;
    };
    await gb(world.profileArgs());
    const projectId = String((await gb(['--admin', 'projects', 'create', 'TEST-project'])).projectId);
    const spaceId = String((await gb(['--admin', 'spaces', 'create', 'notes', '--project', projectId])).spaceId);
    const otherSpaceId = String((await gb(['--admin', 'spaces', 'create', 'elsewhere', '--project', projectId])).spaceId);
    const appId = String((await gb(['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId])).appId);
    await gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]);
    // The agent's key, where the CLI keeps it: the keychain made for the suite, or a file at 0600 where the suite has none.
    const file = world.keychain === null ? join(world.home, 'agent.credentials') : null;
    const agent = await gb(['--admin', 'keys', 'create', '--operations', 'ingest', ...(file === null ? [] : ['--out', file])]);
    assert.deepEqual(agent.spaces, [spaceId], 'the key holds the manifest\'s Space alone');
    // A second key of the same app, to a file, then revoked: what a CI still holds once its key was taken away.
    const revoked = join(world.home, 'revoked.credentials');
    const second = await gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', revoked]);
    assert.deepEqual(await gb(['--admin', 'keys', 'revoke', String(second.keyId)]), {});
    const secrets = [...secretsOf(world, `default/key/${projectId}/${appId}`, file), ...secretsOf(world, '', revoked)];
    for (const secret of secrets) assert.ok(secret.length > 20);

    const dir = join(world.home, 'bridge');
    mkdirSync(dir, { mode: 0o700 });
    const script = spawn('sh', [SCRIPT], {
        cwd: world.workdir,
        env: world.env({
            PATH: [join(REPO, 'apps', 'cli', 'bin'), process.env.PATH ?? ''].join(delimiter),
            BRIDGE_DIR: dir, BRIDGE_OTHER_SPACE: otherSpaceId, BRIDGE_REVOKED: revoked,
            ...(file === null ? {} : { GB_CREDENTIALS: file }),
        }),
    });
    t.after(() => { if (script.exitCode === null && script.signalCode === null) script.kill('SIGKILL'); });
    let stdout = '';
    let stderr = '';
    // The worker the script's first state starts: held in an object, which a callback's assignment does not hide from the checker.
    const started: { worker: Promise<WorldWorker> | null } = { worker: null };
    script.stdout.setEncoding('utf8');
    script.stderr.setEncoding('utf8');
    script.stdout.on('data', (chunk: string) => {
        stdout += chunk;
        const shown = stdout.split('\n');
        if (started.worker === null && shown.includes(FIRST_STATE)) started.worker = world.worker(t);
        if (!world.down && shown.includes(WAIT)) {
            world.down = true;
            script.stdin.end('down\n');
        }
    });
    script.stderr.on('data', (chunk: string) => { stderr += chunk; });
    const status = await new Promise<number | null>((resolve) => { script.on('close', (code) => resolve(code)); });
    world.down = false;
    assert.equal(status, 0, stdout + stderr);
    assert.equal(stderr, '', 'the script writes nothing but its lines; each gb\'s stderr went to its own file');

    // The stream: its first state queued, the worker started only then; whatever the CLI saw in between; the job's end last.
    const lines = stdout.trimEnd().split('\n');
    const streamed = lines.filter((line) => line.startsWith('stream: line '));
    assert.ok(streamed.length >= 2, `a line a state, more than one: ${streamed.join(' | ')}`);
    assert.equal(streamed[0], FIRST_STATE);
    assert.equal(streamed.at(-1), `stream: line ${streamed.length} succeeded`);
    streamed.forEach((line, i) => assert.match(line, new RegExp(`^stream: line ${i + 1} (queued|running|succeeded)$`)));
    assert.deepEqual(lines, [
        `gb ${CLI_VERSION}`,
        'described: gb memories ingest, gb jobs get',
        'class 0 ingest: exit 0, accepted',
        ...streamed,
        `stream: closed by succeeded at line ${streamed.length}`,
        'class 1 memory_id_taken: exit 1, action use_new_memory_id',
        'class 2 usage: exit 2, action fix_request',
        'class 3 credential_missing: exit 3, action reauthenticate',
        'class 3 unauthorized: exit 3, action reauthenticate',
        'class 4 not_a_member: exit 4, action ask_admin',
        'class 5 job_not_found: exit 5, action none',
        'class 0 repeated: exit 0, the job of the first run',
        'class 6 idempotency_key_reused: exit 6, action use_new_idempotency_key',
        WAIT,
        'class 7 masker_unavailable: exit 7, action retry',
        'bridge: ok',
    ]);
    assert.ok(started.worker !== null, 'the worker started on the stream\'s first state');
    assert.ok((await started.worker).endings.length >= 1, 'the job the program followed is the one the worker ended');
    // No secret of either key in anything the program read or kept: its stdout, and the stderr of every run it saved.
    const kept = [stdout, stderr, ...readdirSync(dir).filter((name) => name.includes('stderr')).map((name) => readFileSync(join(dir, name), 'utf8'))];
    for (const text of kept) {
        assert.doesNotMatch(text, SECRET_FORMS);
        for (const secret of secrets) assert.equal(text.includes(secret), false);
    }
});

// @lesson -- red with a state the program does not know taken for no state, or for no end (testing/bridge.sh, the stream): it calls cut short the
// stream of a job that ended, once a later release's jobs have a state more. Its `gb` here is a stand-in, which prints such a stream.
test('@lesson the program shows a state it does not know as it shows the others and, where the stream ends there, takes it for an end it cannot name; a stream that ends queued or running is cut short, however gb ended', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-bridge-'));
    const job = `job_${'0'.repeat(32)}`;
    try {
        const streamed = (states: readonly string[], status = 0): readonly string[] => {
            writeFileSync(join(dir, 'gb'), `#!/bin/sh
case "$1 \${2:-}" in
    --version*) echo '{"name":"gb","version":"1.9.0"}' ;;
    describe*) echo "{\\"command\\":\\"gb $2 $3\\"}" ;;
    'memories ingest') echo '{"status":"Accepted","jobId":"${job}","state":"queued","repeated":false}' ;;
    'jobs get') for state in ${states.join(' ')}; do echo "{\\"jobId\\":\\"${job}\\",\\"state\\":\\"$state\\"}"; done; exit ${status} ;;
esac
`, { mode: 0o700 });
            const { stdout } = spawnSync('sh', [SCRIPT], {
                env: { PATH: [dir, process.env.PATH ?? ''].join(delimiter), BRIDGE_DIR: dir, BRIDGE_OTHER_SPACE: 'TEST', BRIDGE_REVOKED: 'TEST' }, encoding: 'utf8',
            });
            return stdout.split('\n').filter((line) => line.startsWith('stream: ') || line.includes('the stream ended'));
        };
        assert.deepEqual(streamed(['queued', 'postponed', 'archived']),
            ['stream: line 1 queued', 'stream: line 2 postponed', 'stream: line 3 archived', 'stream: closed at line 3 by a state this program does not know']);
        for (const [last, status] of [['queued', 0], ['running', 143]] as const) {
            assert.equal(streamed(['postponed', last], status).at(-1), `bridge: FAIL the stream ended without the job's end, its last state ${last}: incomplete`);
        }
        assert.equal(streamed(['queued', 'postponed'], 143).at(-1), 'bridge: FAIL the stream ended 143');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
