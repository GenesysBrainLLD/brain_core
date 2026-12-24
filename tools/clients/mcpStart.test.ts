// `gb mcp serve`'s stdout carries MCP alone from its start, every error of the start on the stderr alone, as a host reads it. What an
// MCP host reads on the server's stdout is a JSON-RPC message or nothing: a start with no profile writes no problem there, and the control,
// a profile and `tools/list`, answers JSON-RPC 2.0.
// So every error before the server runs -- the profile, the manifest, `--admin`, a command line the CLI does not read, an unexpected
// exception -- and one that ends the server goes to the stderr, the problem and its line, with the exit status of its class.
//
// The CLI as a process of its own in a TEST home with no core, its credentials a file that holds none: nothing here reaches a network or a
// keychain, and the control's `tools/list`, whose caller has no credential to be known by, asks the core for nothing.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../apps/cli/src/main.ts';
import { OPENED_TOOL_NAMES } from '../../packages/masker-wire/src/tools.ts';
import { MCP_PROTOCOL_VERSION } from '../../packages/sdk/src/index.ts';
import { GB_ENTRY } from './testing/world.ts';

/** A TEST home: its XDG folders and a working folder, no profile unless `profile`, removed at the test's end. */
function home(t: TestContext, profile: boolean): { readonly dir: string; readonly work: string; readonly env: Record<string, string> } {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-mcp-start-')));
    chmodSync(dir, 0o700);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const work = join(dir, 'work');
    mkdirSync(work);
    const credentials = join(dir, 'none.env');
    writeFileSync(credentials, '', { mode: 0o600 });
    if (profile) {
        mkdirSync(join(dir, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
        writeFileSync(join(dir, 'config', 'genesysbrain', 'config.json'), JSON.stringify({
            format: 'gb-config/1', default: 'TEST',
            profiles: { TEST: { endpoint: 'https://test.example', environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(dir, 'unused.json') } },
        }));
    }
    return { dir, work, env: { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), GB_CREDENTIALS: credentials, PATH: '/usr/bin:/bin', TZ: 'UTC' } };
}

/** `gb <args>`, its stdin `input`, to its end. */
const gb = (at: ReturnType<typeof home>, args: readonly string[], input = '') =>
    spawnSync(process.execPath, [GB_ENTRY, ...args], { cwd: at.work, env: at.env, input, encoding: 'utf8' });

/** A start refused: nothing on the stdout; on the stderr the problem, then its line; the exit status of its class. */
function refusedOnStderr(run: ReturnType<typeof gb>, code: string, status: number, what: string): void {
    assert.equal(run.stdout, '', `${what}: the stdout is MCP's alone`);
    assert.equal(run.status, status, `${what}: ${run.stderr}`);
    const lines = run.stderr.trim().split('\n');
    assert.equal((JSON.parse(lines[0]!) as { code: string }).code, code, `${what}: the problem on the stderr`);
    assert.ok(lines.some((line) => line.startsWith(`gb: ${code}: `)), `${what}: its line on the stderr`);
}

const META = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

test('gb mcp serve with no profile writes nothing on its stdout, the refusal on the stderr, exit 2; with a profile, tools/list answers JSON-RPC 2.0, exit 0', (t) => {
    refusedOnStderr(gb(home(t, false), ['mcp', 'serve']), 'profile_missing', 2, 'no profile');
    // The control: a profile, and a host's first request answered on the stdout, the server's six tools, the catalog's list and the feed among them, and the opened tools.
    const served = gb(home(t, true), ['mcp', 'serve'], `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } })}\n`);
    assert.equal(served.status, 0, served.stderr);
    const answer = JSON.parse(served.stdout) as { jsonrpc: string; id: number; result: { tools: unknown[] } };
    assert.deepEqual([answer.jsonrpc, answer.id, answer.result.tools.length], ['2.0', 1, 6 + OPENED_TOOL_NAMES.length]);
});

test('every error before the server runs goes to the stderr alone -- --admin, a manifest that does not read, a profile that is not there, a global flag with no value, an unexpected exception', (t) => {
    const configured = home(t, true);
    const manifest = home(t, true);
    writeFileSync(join(manifest.work, 'genesysbrain.json'), '{');
    // A configuration of the CLI's format with no profiles in it: the profile's read meets what it does not expect, an exception
    // that is not a refusal of the CLI's -- answered as one, `internal`, exit 1, on the stderr all the same.
    const broken = home(t, false);
    mkdirSync(join(broken.dir, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(broken.dir, 'config', 'genesysbrain', 'config.json'), JSON.stringify({ format: 'gb-config/1', default: 'TEST' }));
    const starts = [
        ['--admin', gb(configured, ['--admin', 'mcp', 'serve']), 'usage', 2],
        ['a profile that is not there', gb(configured, ['--profile', 'TEST-nowhere', 'mcp', 'serve']), 'profile_missing', 2],
        ['a global flag with no value', gb(configured, ['mcp', 'serve', '--profile']), 'usage', 2],
        ['a manifest that does not parse', gb(manifest, ['mcp', 'serve']), 'manifest_invalid', 2],
        ['an unexpected exception', gb(broken, ['mcp', 'serve']), 'internal', 1],
    ] as const;
    // Every start at once, so a reading that writes several on the stdout names each one.
    assert.deepEqual(starts.map(([what, run]) => [what, run.stdout]), starts.map(([what]) => [what, '']), 'the stdout is MCP\'s alone');
    for (const [what, run, code, status] of starts) refusedOnStderr(run, code, status, what);
});

test('gb mcp serve takes no word or flag of its own: one given -- a global flag misspelt, a word -- is refused on the stderr, exit 2, never ignored into a server of the default profile', (t) => {
    const at = home(t, true);
    const request = `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } })}\n`;
    // The control: the same home and request, and the server answers on its stdout.
    const served = gb(at, ['mcp', 'serve'], request);
    assert.equal(served.status, 0, served.stderr);
    assert.equal((JSON.parse(served.stdout) as { id: number }).id, 1);
    const starts = [
        ['a global flag misspelt', gb(at, ['mcp', 'serve', '--profle', 'TEST-elsewhere'], request), 'the argument at place 2, from 0, is no flag of this command'],
        ['a word after the command', gb(at, ['mcp', 'serve', 'TEST-elsewhere'], request), 'the argument at place 2, from 0, is one gb mcp serve does not take'],
    ] as const;
    for (const [what, run, detail] of starts) {
        refusedOnStderr(run, 'usage', 2, what);
        assert.ok(run.stderr.includes(detail) && !run.stderr.includes('TEST-elsewhere') && !run.stderr.includes('profle'), `${what}: ${run.stderr}`);
    }
});

// @lesson -- red with the CLI saying back a flag it does not take (apps/cli/src/args.ts, parseFlags) or the words of no command
// (apps/cli/src/main.ts, context.ts, describe.ts): `--<name> is no flag of this command`, `<words>: no command`, whatever their script.
test('@lesson the CLI names a flag it does not take, a value inline or after it, a word that names no command, and a bare word its command does not take, each written in four scripts, by its place on the line alone, from 0, the global flags counted; neither its stdout nor its stderr keeps what was written; under gb mcp serve, the stderr alone', (t) => {
    const at = home(t, true);
    for (const name of ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const value = `${name}-TEST-value`;
        const lines: ReadonlyArray<readonly [readonly string[], string]> = [
            [['search', '--file', '-', `--${name}=${value}`], 'the argument at place 3, from 0, is no flag of this command'],
            [['--format', 'json', 'search', `--${name}`, value], 'the argument at place 3, from 0, is no flag of this command'],
            [[name, value], 'the argument at place 0, from 0, names no command'],
            [['memories', name], 'the argument at place 1, from 0, names no command after gb memories'],
            [['--help', name], 'the argument at place 1, from 0, names no command'],
            [['describe', name], 'the argument at place 1, from 0, names no command'],
            [['jobs', 'get', `job_${'0'.repeat(32)}`, name], 'the argument at place 3, from 0, is one gb jobs get does not take'],
            [['mcp', 'serve', `--${name}=${value}`], 'the argument at place 2, from 0, is no flag of this command'],
        ];
        for (const [args, detail] of lines) {
            const run = gb(at, args);
            const what = `${name}: gb ${args.map((arg) => arg.replace(name, '<name>')).join(' ')}`;
            assert.equal(run.status, 2, `${what}: ${run.stdout}${run.stderr}`);
            const printed = args[0] === 'mcp' ? run.stderr : run.stdout;
            assert.deepEqual(JSON.parse(printed.split('\n')[0]!) as unknown, { ...JSON.parse(printed.split('\n')[0]!) as object, code: 'usage', detail }, what);
            if (args[0] === 'mcp') assert.equal(run.stdout, '', `${what}: the stdout is MCP's alone`);
            assert.ok(![name, value].some((text) => run.stdout.includes(text) || run.stderr.includes(text)), `${what}: ${run.stdout}${run.stderr}`);
        }
    }
});

// @lesson -- red with the CLI saying back a profile's name the configuration does not hold, a name gb profile add refuses or a duration of
// no form (apps/cli/src/profile.ts, args.ts): each came back as written, whatever its script.
test('@lesson a profile the configuration does not hold, a profile\'s name gb profile add refuses and a duration of no form, each written in four scripts, are named by what names them, never as written', (t) => {
    const at = home(t, true);
    const run = (args: readonly string[], env: Record<string, string> = {}) => spawnSync(process.execPath, [GB_ENTRY, ...args], { cwd: at.work, env: { ...at.env, ...env }, input: '', encoding: 'utf8' });
    for (const name of ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const value = `${name}-TEST-value`;
        const runs = [
            ['--profile', run(['--profile', name, 'projects', 'list']), 'profile_missing', '--profile names no profile the configuration holds'],
            ['GB_PROFILE', run(['projects', 'list'], { GB_PROFILE: name }), 'profile_missing', 'GB_PROFILE names no profile the configuration holds'],
            ['gb profile add', run(['profile', 'add', `${name}!`, '--endpoint', 'https://test.example', '--environment', 'dev', '--issuer', 'https://idp.test.example', '--client-id', 'TEST', '--anchor', join(at.dir, 'unused.json')]),
                'invalid_request', 'gb profile add\'s <name> is of another form'],
            ['--overlap', run(['--admin', 'keys', 'create', '--project', `prj_${'0'.repeat(24)}`, '--operations', 'ingest', '--replaces', `key_${'0'.repeat(24)}`, '--overlap', value, '--out', join(at.dir, 'TEST-key.env')]),
                'usage', '--overlap is a duration: seconds, or 30m, 1h'],
        ] as const;
        for (const [what, ran, code, detail] of runs) {
            assert.equal(ran.status, 2, `${name}, ${what}: ${ran.stdout}${ran.stderr}`);
            assert.deepEqual([(JSON.parse(ran.stdout) as { code?: string }).code, (JSON.parse(ran.stdout) as { detail?: string }).detail], [code, detail], `${name}, ${what}`);
            assert.ok(![name, value].some((text) => ran.stdout.includes(text) || ran.stderr.includes(text)), `${name}, ${what}: ${ran.stdout}${ran.stderr}`);
        }
    }
});

// @lesson -- red with a member the CLI does not know refused (apps/cli/src/profile.ts, readManifest), so that a manifest a later release's
// `gb init` writes stops every command of this one in that folder; said as written, whatever its script; or its step a `gb init --force`, which
// writes the manifest without the Spaces and the app it held.
test('@lesson a manifest holding members the CLI does not know, written in four scripts, is taken: the CLI goes on by the others and, as it reads it, says each of those by its place, never as written, and what to do; on the stderr alone, under gb mcp serve too, which serves', (t) => {
    const at = home(t, true);
    const manifest = join(at.work, 'genesysbrain.json');
    const step = (which: string): string => `gb: next step: bring the CLI to the release that wrote it, or take ${which} out of the file.`;
    const saidOf = (place: number): string => `gb: genesysbrain.json in the working folder: its member at place ${place}, from 0, is none this CLI knows: it is not read, and the others are`;
    for (const name of ['velmorande', 'тевашорн', '泽瓦洛岚', 'زيفالورن']) {
        const value = `${name}-TEST-value`;
        // The profile the manifest names is not the configuration's: the refusal says the members beside the unknown ones were read.
        writeFileSync(manifest, JSON.stringify({ format: 'gb-manifest/1', [name]: value, profile: 'TEST-elsewhere', [`${name}2`]: { [name]: [value] } }));
        const read = gb(at, ['projects', 'list']);
        assert.equal((JSON.parse(read.stdout) as { code?: string }).code, 'profile_missing', `${name}: ${read.stdout}${read.stderr}`);
        assert.deepEqual(read.stderr.split('\n').slice(0, 3), [saidOf(1), saidOf(3), step('those members')], name);
        writeFileSync(manifest, JSON.stringify({ format: 'gb-manifest/1', profile: 'TEST', [name]: value }));
        const served = gb(at, ['mcp', 'serve'], `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } })}\n`);
        assert.equal(served.status, 0, `${name}: ${served.stderr}`);
        assert.equal((JSON.parse(served.stdout) as { result: { tools: unknown[] } }).result.tools.length, 6 + OPENED_TOOL_NAMES.length, `${name}: the server serves, its stdout MCP's alone`);
        assert.deepEqual(served.stderr.split('\n').slice(0, 2), [saidOf(2), step('that member')], name);
        for (const run of [read, served]) assert.ok(![name, value].some((text) => run.stdout.includes(text) || run.stderr.includes(text)), `${name}: ${run.stdout}${run.stderr}`);
    }
    // The control: a manifest of this release's members alone, and nothing is said of it.
    writeFileSync(manifest, JSON.stringify({ format: 'gb-manifest/1', profile: 'TEST' }));
    assert.equal(gb(at, ['mcp', 'serve']).stderr, '');
});

test('a failure that ends the server -- its stdin failing under it -- goes to the stderr too, never the stdout', async (t) => {
    const at = home(t, true);
    let out = '';
    let err = '';
    const status = await main({
        argv: ['mcp', 'serve'], env: at.env, cwd: at.work, platform: process.platform, signal: new AbortController().signal,
        streams: { out: (text) => { out += text; }, err: (text) => { err += text; } },
        stdin: () => Promise.resolve(''),
        read: (path: string) => readFileSync(path),
        // The stdin's lines fail on the first read, as a stream that errors does.
        lines: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error('TEST: the stdin failed')) }) }),
        input: () => ({ [Symbol.asyncIterator]: () => ({ next: () => Promise.reject(new Error('TEST: the stdin failed')) }) }),
    } as Parameters<typeof main>[0]);
    assert.equal(out, '', 'the stdout is MCP\'s alone');
    assert.equal(status, 1);
    assert.match(err, /"code":"internal"/);
    // Said by its class alone: a failure that is no system call's says none of its message, a library's words.
    assert.match(err, /^gb: internal: The CLI failed$/m);
    assert.ok(!err.includes('TEST: the stdin failed'), `the failure's message in no line: ${err}`);
});

test('a line naming mcp serve refuses on the stderr alone wherever its words stand -- a global flag before them that misses its value or is misspelt, a flag the CLI does not know between them --; a line of another command refuses on the stdout, the control', (t) => {
    const at = home(t, true);
    const lines = [
        // Three lines whose words a flag before them reads otherwise, `profile_missing` among them: --profile takes `mcp` for its value.
        ['a global flag before the words, missing its value', ['--profile', 'mcp', 'serve'], 'profile_missing'],
        ['a global flag misspelt before the words', ['--profle', 'TEST', 'mcp', 'serve'], 'usage'],
        ['a flag the CLI does not know between the words', ['mcp', '--bogus', 'serve'], 'usage'],
        ['a global flag misspelt between the words', ['mcp', '--profle', 'TEST', 'serve'], 'usage'],
    ] as const;
    const runs = lines.map(([what, args, code]) => [what, gb(at, args), code] as const);
    // Every line at once, so a reading that writes several on the stdout names each one.
    assert.deepEqual(runs.map(([what, run]) => [what, run.stdout]), lines.map(([what]) => [what, '']), 'the stdout is MCP\'s alone');
    for (const [what, run, code] of runs) refusedOnStderr(run, code, 2, what);
    // The control: the same misspelt flag, and a flag the CLI does not know, on a line of another command: refused on the stdout.
    for (const args of [['--profle', 'TEST', 'apps', 'list'], ['apps', '--bogus', 'list']]) {
        const other = gb(at, args);
        assert.equal(other.status, 2, other.stdout + other.stderr);
        assert.equal((JSON.parse(other.stdout) as { code: string }).code, 'usage', `${args.join(' ')}: its problem on the stdout`);
        assert.match(other.stderr, /^gb: usage: /m);
    }
});
