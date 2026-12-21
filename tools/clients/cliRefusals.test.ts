// The CLI over the SDK's own refusals and the anchor's, on the real core:
// `gb masker certificates` prints the document the anchor verified, read from the core for the command and never the kept one, or the
// anchor's refusal; the memory id an Idempotency-Key and a content make is this machine's, whichever profile asks; an input the client
// cannot send is refused before any request as a usage refusal, exit 2; and a bearer no header carries -- a key file's newline -- is
// refused before any request, exit 3, never printed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { GB_ENTRY, clientsWorld, type CliRun, type ClientsWorld } from './testing/world.ts';

const SECRET_FORMS = /gb[ske]_[A-Za-z0-9_-]{20,}/;
/** The CLI as a person types it: a shell's line, each word in its quotes, which the shell takes away before the CLI reads it. */
const typed = (world: ClientsWorld, args: readonly string[], given: { readonly env?: Record<string, string> } = {}): Promise<CliRun> => new Promise((resolve, reject) => {
    const line = args.map((word) => `'${word.replaceAll('\'', '\'\\\'\'')}'`).join(' ');
    const shell = spawn('sh', ['-c', `exec "$0" "$1" ${line}`, process.execPath, GB_ENTRY], { cwd: world.workdir, env: world.env(given.env), stdio: ['ignore', 'pipe', 'pipe'] });
    let [stdout, stderr] = ['', ''];
    shell.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    shell.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    shell.on('error', reject).on('close', (status, signal) => resolve({ status, signal, stdout, stderr }));
});
const stateOf = (world: ClientsWorld, name: string) => join(world.stateHome, 'genesysbrain', name);
const certificateReads = (world: ClientsWorld) => world.h.answered.filter((a) => a.method === 'GET' && a.path === '/v1/masker/certificates').length;
const codeOf = (run: CliRun) => (JSON.parse(run.stdout) as { code: string; action: string }).code;
/** The ingress certificates' versions of a document. */
const versionsOf = (document: { readonly certificates: readonly string[] }) => document.certificates
    .map((c) => JSON.parse(Buffer.from(c.split('.')[0]!, 'base64url').toString('utf8')) as { use: string; ver: number })
    .filter((body) => body.use === 'ingress-p256').map((body) => body.ver);

test('gb masker certificates reads the core\'s document for the command and prints it verified; one rolled back below the kept floor refused, exit 1', async (t) => {
    const anchor = mintTestAnchor();
    const newer = await clientsWorld(t, { anchor, ingressVersion: 3 });
    const newerAgent = (await personMakesAgent(newer)).agent;
    ok(await newer.gb(['memories', 'ingest', '--content', 'TEST: sealed to version 3.'], newerAgent), 'the newer world seals, and keeps its state');
    // The control: the core's document, read for the command, verified and printed.
    const reads = certificateReads(newer);
    const printed = await newer.gb(['masker', 'certificates']);
    assert.equal(printed.status, 0, printed.stdout + printed.stderr);
    assert.equal(certificateReads(newer) - reads, 1, 'read from the core for the command, the kept one aside');
    assert.deepEqual(versionsOf(JSON.parse(printed.stdout) as { certificates: string[] }), [3]);
    assert.deepEqual((JSON.parse(printed.stdout) as { certificates: string[] }).certificates, newer.material.document.certificates, 'the document the core serves');
    // An older deployment's core, serving version 2, with the newer world's kept document and floor: the core's is the one printed or refused.
    const older = await clientsWorld(t, { anchor, ingressVersion: 2 });
    ok(await older.gb(older.profileArgs()), 'gb profile add');
    mkdirSync(join(older.stateHome, 'genesysbrain'), { recursive: true });
    for (const name of ['anchor-default.json', 'certificates-default.json']) copyFileSync(stateOf(newer, name), stateOf(older, name));
    const before = certificateReads(older);
    const refused = await older.gb(['masker', 'certificates']);
    assert.equal(refused.status, 1, refused.stdout + refused.stderr);
    assert.equal(codeOf(refused), 'anchor_rollback', 'the anchor\'s refusal, as the ingest refuses');
    assert.equal(certificateReads(older) - before, 1, 'the core\'s document read and verified, not the kept one');
    assert.doesNotMatch(refused.stdout, /"certificates"/, 'nothing of the refused document printed');
});

test('the memory id of an Idempotency-Key and a content is this machine\'s: another profile on the same endpoint repeats the same write', async (t) => {
    const world = await clientsWorld(t);
    await personMakesAgent(world);
    const credentials = join(world.home, 'agent-file.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', credentials]), 'a key in a file');
    ok(await world.gb(world.profileArgs('other')), 'gb profile add other');
    const env = { env: { GB_CREDENTIALS: credentials } };
    const ACROSS = randomUUID();
    const ingest = ['memories', 'ingest', '--content', 'TEST: the same content.', '--idempotency-key', ACROSS];
    const first = ok<{ jobId: string; repeated: boolean }>(await world.gb(ingest, env), 'under the default profile');
    assert.equal(first.repeated, false);
    const other = await world.gb(['--profile', 'other', ...ingest], env);
    assert.equal(other.status, 0, `the same write from another profile: ${other.stdout}${other.stderr}`);
    assert.deepEqual(JSON.parse(other.stdout) as unknown, { ...first, repeated: true }, 'the first write\'s job, repeated');
    assert.deepEqual(ok(await world.gb(ingest, env), 'the default profile again'), { ...first, repeated: true });
    // @lesson -- red with the argument read as a header reads the key, its quotes off (apps/cli/src/context.ts, keyHeld): a quote in the
    // argument makes a key of another form, refused before anything is sent. Its control: the quotes a shell takes away, the same write.
    const answered = world.h.answered.length;
    const quoted = await world.gb([...ingest.slice(0, -1), `"${ACROSS}"`], env);
    assert.deepEqual([quoted.status, codeOf(quoted), world.h.answered.length], [2, 'malformed_idempotency_key', answered], `the key quoted: ${quoted.stdout}${quoted.stderr}`);
    assert.deepEqual(ok(await typed(world, ingest, env), 'the key the shell quoted'), { ...first, repeated: true }, 'the key the shell quoted, the same write');
    // The control: another content under the same key is another write, which the core refuses as the key's reuse.
    const reused = await world.gb(['memories', 'ingest', '--content', 'TEST: another content.', '--idempotency-key', ACROSS], env);
    assert.equal(reused.status, 6, reused.stdout + reused.stderr);
});

test('an input the client cannot send is refused before any request, exit 2; a bearer of a newline exit 3, never on the stdout or the stderr', async (t) => {
    const world = await clientsWorld(t);
    const { agent } = await personMakesAgent(world);
    const credentials = join(world.home, 'agent-file.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest', '--out', credentials]), 'a key in a file');
    const file = Object.fromEntries(readFileSync(credentials, 'utf8').split('\n').filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    const apiKey = file.GB_API_KEY as string;
    const clientKey = file.GB_CLIENT_KEY as string;
    assert.match(apiKey, /^gbk_/);
    const answered = world.h.answered.length;
    // A key not a lowercase UUIDv4, by its form alone: the form our clients mint is the one form every reader takes.
    for (const key of ['TEST key with spaces ok', 'TEST-key-15char', '"TEST-quoted-on-one-side', 'TEST-idempotency-key-0001', randomUUID().toUpperCase(), '00000000-0000-1000-8000-000000000000']) {
        const run = await world.gb(['memories', 'ingest', '--content', 'TEST', '--idempotency-key', key], agent);
        assert.equal(run.status, 2, `${key}: ${run.stdout}${run.stderr}`);
        assert.deepEqual([codeOf(run), (JSON.parse(run.stdout) as { action: string }).action], ['malformed_idempotency_key', 'fix_request'], key);
    }
    for (const args of [['memories', 'ingest', '--content', 'TEST'], ['auth', 'status']]) {
        const run = await world.gb(args, { env: { GB_API_KEY: `${apiKey}\n`, GB_CLIENT_KEY: clientKey } });
        assert.equal(run.status, 3, `${args.join(' ')}: ${run.stdout}${run.stderr}`);
        assert.equal(codeOf(run), 'credential_invalid');
        assert.ok(!(run.stdout + run.stderr).includes(apiKey), `${args.join(' ')} printed the key`);
        assert.doesNotMatch(run.stdout + run.stderr, SECRET_FORMS);
    }
    assert.equal(world.h.answered.length, answered, 'no request reached the core');
    // The controls: a key of its form, and the key without its newline.
    ok(await world.gb(['memories', 'ingest', '--content', 'TEST: a key of its form.', '--idempotency-key', randomUUID()], agent), 'a key of its form');
    ok(await world.gb(['memories', 'ingest', '--content', 'TEST: the key as issued.'], { env: { GB_API_KEY: apiKey, GB_CLIENT_KEY: clientKey } }), 'the key as issued');
});

// @lesson -- red with a command line's key read after gb --admin's session opens (apps/cli/src/main.ts, commandLineOf), or with its help
// printing the header's grammar (apps/cli/src/commands/describe.ts): the session asked for a command refused, a quote the help admits.
test('every command that takes --idempotency-key holds it to a lowercase UUIDv4, bare, as its help says: quoted, in upper case, of another version, nil, with a space or not hex, refused by its name, exit 2, before anything is sent, gb --admin\'s session among it; the key bare, or in the quotes a shell takes away, taken', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, appId, keyId, agent } = await personMakesAgent(world);
    const at = (name: string) => join(world.home, `${name}.env`);
    // Each command line whole but for its key, the n-th run's names its own: the administration's under gb --admin, and an agent's
    // ingest; a key adopted is one the command made.
    const adoptable: string[] = [keyId];
    const lines: ReadonlyArray<{ readonly words: string; readonly line: (n: number) => readonly string[]; readonly as?: { readonly env?: Record<string, string> } }> = [
        { words: 'projects create', line: (n) => ['--admin', 'projects', 'create', `TEST-project-${n}`] },
        { words: 'spaces create', line: (n) => ['--admin', 'spaces', 'create', `TEST-space-${n}`, '--project', projectId] },
        { words: 'apps create', line: (n) => ['--admin', 'apps', 'create', `TEST-app-${n}`, '--kind', 'agent', '--project', projectId] },
        { words: 'memories ingest', line: (n) => ['memories', 'ingest', '--content', `TEST: the write ${n}.`], as: agent },
        { words: 'keys create', line: (n) => ['--admin', 'keys', 'create', '--project', projectId, '--app', appId, '--operations', 'ingest', '--out', at(`created-${n}`)] },
        { words: 'keys adopt', line: (n) => ['--admin', 'keys', 'adopt', adoptable[0]!, '--project', projectId, '--out', at(`adopted-${n}`)] },
    ];
    const bare = randomUUID();
    const forms = [`"${bare}"`, bare.toUpperCase(), `${bare.slice(0, 14)}1${bare.slice(15)}`, '00000000-0000-0000-0000-000000000000', `${bare} `, `${bare.slice(0, -1)}g`];
    const answered = world.h.answered.length;
    for (const { words, line, as } of lines) {
        for (const key of forms) {
            const run = await world.gb([...line(0), '--idempotency-key', key], as);
            assert.deepEqual([run.status, codeOf(run)], [2, 'malformed_idempotency_key'], `gb ${words}, ${JSON.stringify(key)}: ${run.stdout}${run.stderr}`);
        }
        const help = ok<{ arguments: ReadonlyArray<{ name: string; schema: { pattern: string } }> }>(await world.gb([...words.split(' '), '--help']), `gb ${words} --help`);
        const said = new RegExp(help.arguments.find((argument) => argument.name === 'idempotencyKey')!.schema.pattern, 'u');
        assert.deepEqual([said.test(bare), ...forms.map((key) => said.test(key))], [true, ...forms.map(() => false)], `gb ${words} --help: the form it says`);
    }
    assert.equal(world.h.answered.length, answered, 'nothing reached the core, gb --admin\'s session neither');
    // gb --admin's shell parts a line's words at a space or a tab alone: a key a character of another kind follows is of another form there
    // too, refused before its request, the session's opening and its closing all that reach the core.
    const shell = await world.gb(['--admin'], { stdin: `projects create TEST-project-shell --idempotency-key ${randomUUID()}\u00a0\n` });
    assert.equal(codeOf(shell), 'malformed_idempotency_key', shell.stdout + shell.stderr);
    assert.ok(!world.h.answered.slice(answered).some((asked) => asked.method === 'POST' && asked.path === '/v1/projects'), 'no project asked for');
    // The controls: each command line with a key of its form, given bare, and given in the quotes a shell takes away; the keys adopted
    // the two the controls made, the agent's left as it is.
    adoptable.shift();
    let n = 0;
    for (const { words, line, as } of lines) {
        for (const [how, run] of [['bare', (args: readonly string[]) => world.gb(args, as)], ['as a shell takes it', (args: readonly string[]) => typed(world, args, as)]] as const) {
            n += 1;
            const done = ok<{ keyId?: string }>(await run([...line(n), '--idempotency-key', randomUUID()]), `gb ${words}, the key ${how}`);
            if (words === 'keys create') adoptable.push(done.keyId as string);
            if (words === 'keys adopt') adoptable.shift();
        }
    }
});
