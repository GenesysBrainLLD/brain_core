// An API key's variable set and empty (apps/cli/src/emptyKeys.ts), in the environment and in a credentials file: every command of the
// declaration, and the CLI's own that may ask the core for anything, the CLI in this process with a person's session and an administrator's
// in its keychain, which it must not go on with (testing/beforeCore.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PATTERNS } from '../../apps/cli/src/context.ts';
import { beforeCore } from './testing/beforeCore.ts';

/** What a refusal says: its code, and the names its detail gives. */
function saidOf(run: { readonly out: string; readonly lines: readonly string[] }, mcp: boolean): { readonly code: string; readonly detail: string } {
    return JSON.parse(mcp ? run.lines[0]! : run.out) as { code: string; detail: string };
}

// @lesson -- red with an empty GB_API_KEY or GB_CLIENT_KEY held where a key is looked for alone (apps/cli/src/context.ts, keyCredential): a
// command that takes a session alone goes on with the person's, or the administrator's, that the keychain keeps, and one that takes either
// refuses it by its form. Red too with a command of the CLI's own that starts all the same, its server or its shell calling as the person.
test('@lesson an empty GB_API_KEY or GB_CLIENT_KEY is refused by its name, before any request, by every command alike, under gb --admin and in a server\'s and a shell\'s start, whatever else would give a credential; what asks the core for nothing runs as it does', async (t) => {
    const { gb, dir, answer, asked, key, kept } = await beforeCore(t);
    kept();
    const file = join(dir, 'TEST-key.env');
    writeFileSync(file, Object.entries(key).map(([name, value]) => `${name}=${value}\n`).join(''), { mode: 0o600 });
    // `gb --admin describe` is a help, the view of `gb --admin`.
    const commands = [
        ...PATTERNS.flatMap(({ words, view }) => [...(view.session === 'admin' ? [] : [words]), ...(words[0] === 'describe' ? [] : [['--admin', ...words]])]),
        ['shell'], ['--admin'], ['mcp', 'serve'],
    ];
    assert.ok(commands.length > 100, String(commands.length));
    // One alone, exit 2, as either is refused without the other; the two of them set, exit 3, as a key that is none.
    for (const [env, names, code, status] of [
        [{ GB_API_KEY: '' }, ['GB_API_KEY is'], 'usage', 2], [{ GB_CLIENT_KEY: '' }, ['GB_CLIENT_KEY is'], 'usage', 2],
        [{ GB_API_KEY: '', GB_CLIENT_KEY: '' }, ['GB_API_KEY and GB_CLIENT_KEY are'], 'credential_invalid', 3], [{ ...key, GB_API_KEY: '' }, ['GB_API_KEY is'], 'credential_invalid', 3],
        [{ ...key, GB_CLIENT_KEY: '' }, ['GB_CLIENT_KEY is'], 'credential_invalid', 3], [{ GB_API_KEY: '', GB_CLIENT_KEY: '', GB_CREDENTIALS: file }, ['GB_API_KEY and GB_CLIENT_KEY are'], 'credential_invalid', 3],
    ] as const) {
        for (const command of commands) {
            const at = `${Object.keys(env).join(' ')}: gb ${command.join(' ')}`;
            const run = await gb(command, env);
            const said = saidOf(run, command[0] === 'mcp');
            assert.deepEqual([run.status, said.code], [status, code], `${at}: ${run.out}${run.lines.join('\n')}`);
            assert.ok(said.detail.startsWith(`${names[0]} set and empty in the environment: `), `${at}: ${said.detail}`);
        }
    }
    assert.deepEqual(asked, [], 'no request');
    for (const command of [['--version'], ['--help'], ['keys', 'list', '--help'], ['describe', 'keys', 'list'], ['describe', '--admin'], ['init', '--project', `prj_${'1'.repeat(24)}`, '--force']]) {
        assert.equal((await gb(command, { GB_API_KEY: '', GB_CLIENT_KEY: '' })).status, 0, `gb ${command.join(' ')}`);
    }
    // The control: with neither set, the same lines ask the core, by the session that is there.
    Object.assign(answer, { status: 200, body: JSON.stringify({ data: [], nextCursor: null }) });
    for (const command of [['keys', 'list', '--project-id', `prj_${'1'.repeat(24)}`], ['--admin', 'keys', 'list', '--project-id', `prj_${'1'.repeat(24)}`]]) assert.equal((await gb(command)).status, 0, command.join(' '));
    assert.equal(asked.length, 2, asked.join(' '));
});

// @lesson -- red with a credentials file's empty key taken for none by a command that takes a session, or for a key by one that takes either
// (apps/cli/src/emptyKeys.ts, credentialLines): the same file calls as nobody or as the person whose session it holds too, by the command.
test('@lesson a credentials file that holds an empty key is refused by that key\'s name, before any request, by a command that takes a key, by one that takes a session alone, and by those that end or rotate a session; with the line taken out, its session is the one that calls', async (t) => {
    const { gb, dir, answer, asked, key, kept } = await beforeCore(t);
    kept();
    const project = ['--project-id', `prj_${'1'.repeat(24)}`];
    const lines = (...more: string[]) => [`GB_SESSION=gbs_${'F'.repeat(43)}`, `GB_CLIENT_KEY=${key.GB_CLIENT_KEY}`, ...more].map((line) => `${line}\n`).join('');
    const file = join(dir, 'TEST-session.env');
    const next = join(dir, 'TEST-next.env');
    const commands = [['auth', 'status'], ['spaces', 'list', ...project], ['keys', 'list', ...project], ['auth', 'logout'], ['auth', 'rotate-key', '--out', next]];
    for (const [text, name] of [[lines('GB_API_KEY='), 'GB_API_KEY'], [lines().replace(/^GB_CLIENT_KEY=.*$/m, 'GB_CLIENT_KEY='), 'GB_CLIENT_KEY']] as const) {
        writeFileSync(file, text, { mode: 0o600 });
        for (const command of commands) {
            const run = await gb(command, { GB_CREDENTIALS: file });
            const said = saidOf(run, false);
            assert.deepEqual([run.status, said.code], [3, 'credential_invalid'], `gb ${command.join(' ')}: ${run.out}`);
            assert.ok(said.detail.startsWith(`${name} is set and empty in the file GB_CREDENTIALS names: `), said.detail);
        }
    }
    assert.deepEqual(asked, [], 'no request');
    writeFileSync(file, lines(), { mode: 0o600 });
    Object.assign(answer, { status: 200, body: JSON.stringify({ data: [], nextCursor: null }) });
    assert.equal((await gb(['keys', 'list', ...project], { GB_CREDENTIALS: file })).status, 0, 'the control: the file\'s session');
    assert.equal(asked.length, 1);
});
