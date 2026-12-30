// The banner GENESYSBRAIN (apps/cli/src/banner.ts), as a person sees it at the CLI's help and at its shell's start: its one line from 97
// columns, its two from 60 to 96, the word alone below 60 or where the locale shows no Unicode -- each form byte for byte its fixed text, which
// this lesson holds by its SHA-256 alone --; on the stderr alone, and only where text is asked, the stderr is a terminal and the line is
// not the local MCP's: never in JSON or NDJSON, nor at `gb mcp serve`, a help refused, `gb describe` or a command. Run in this process on
// an Io of the lesson's, the locale set by each case; then under a real pseudo-terminal as world.ts runs one, its columns set by stty.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../apps/cli/src/main.ts';
import { MCP_PROTOCOL_VERSION, RELEASE } from '../../packages/sdk/src/index.ts';
import { GB_ENTRY } from './testing/world.ts';

/** The SHA-256 of each fixed form, its lines joined by a newline, no newline after the last. */
const FORMS = Object.freeze({
    oneLine: '91c6ee55b0a86470eaf07586492c5a0a118927da1e0caf2ec816fa1ba3f415c1',
    twoLines: '3086ef13cc9de9005601e17d760a8f9f738d1b3dad47684207aa25f155682d77',
});

/** What the help in text begins with. */
const HELP = `gb ${RELEASE}, the command line of GenesysBrain`;

/** The plain line: the word alone. */
const PLAIN = 'GENESYSBRAIN';

/** What a banner's form is, read off what was printed: the fixed form its SHA-256 names, the plain word, nothing, or another text. */
function formOf(printed: string): 'oneLine' | 'twoLines' | 'plain' | 'none' | string {
    if (printed === '') return 'none';
    if (printed === PLAIN) return 'plain';
    const sha = createHash('sha256').update(printed, 'utf8').digest('hex');
    return Object.entries(FORMS).find(([, held]) => held === sha)?.[0] ?? `another text: ${JSON.stringify(printed.slice(0, 80))}`;
}

const UTF8 = Object.freeze({ LANG: 'C.UTF-8' });
const C_LOCALE = Object.freeze({ LANG: 'C' });
const C_OVER_UTF8 = Object.freeze({ LC_ALL: 'C', LANG: 'en_US.UTF-8' });

type Home = { readonly dir: string; readonly work: string; readonly env: Readonly<Record<string, string>> };

/** A TEST home with a profile whose provider answers no one -- a port of 127.0.0.1 held and let go --, no locale: each case sets its own. */
async function home(t: TestContext): Promise<Home> {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-banner-')));
    chmodSync(dir, 0o700);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const work = join(dir, 'work');
    mkdirSync(work);
    const held = createServer();
    await new Promise<void>((resolve) => { held.listen(0, '127.0.0.1', resolve); });
    const { port } = held.address() as { port: number };
    await new Promise<void>((resolve) => { held.close(() => resolve()); });
    mkdirSync(join(dir, 'config', 'genesysbrain'), { recursive: true, mode: 0o700 });
    writeFileSync(join(dir, 'config', 'genesysbrain', 'config.json'), JSON.stringify({
        format: 'gb-config/1', default: 'TEST',
        profiles: { TEST: { endpoint: 'https://test.example', environment: 'dev', issuer: `http://127.0.0.1:${port}`, clientId: 'TEST', anchor: join(dir, 'unused.json') } },
    }));
    // A file that holds none: a list of tools asks for a credential, and never the keychain here.
    const credentials = join(dir, 'none.env');
    writeFileSync(credentials, '', { mode: 0o600 });
    return { dir, work, env: { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), GB_CREDENTIALS: credentials, PATH: '/usr/bin:/bin', TZ: 'UTC' } };
}

const META = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
const TOOLS_LIST = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta: META } });

/** `gb <argv>` run once in this process: its stderr a terminal of `columns`, or none where null; the locale `locale`; the stdin's lines `lines`. */
async function seen(at: Home, argv: readonly string[], columns: number | null, locale: Readonly<Record<string, string>>, lines: readonly string[] = []) {
    let out = '';
    let err = '';
    const status = await main({
        argv, env: { ...at.env, ...locale }, cwd: at.work, platform: process.platform, signal: new AbortController().signal,
        streams: { out: (text) => { out += text; }, err: (text) => { err += text; } },
        stdin: () => Promise.resolve(''),
        read: (path: string) => readFileSync(path),
        lines: async function* () { yield* lines; },
        input: async function* () { /* no line */ },
        terminal: { out: false, errColumns: columns },
    });
    return { status, out, err };
}

/** The banner a run printed: what its stderr holds before its first diagnostic of the CLI's, `gb: `, or the whole of it where none came. */
const bannerIn = (err: string): string => {
    const diagnostic = err.startsWith('gb: ') ? 0 : err.indexOf('\ngb: ');
    const head = diagnostic === -1 ? err : err.slice(0, diagnostic);
    return head.endsWith('\n') ? head.slice(0, -1) : head;
};

test('the banner\'s forms, each its fixed text byte for byte: its one line, six of 97 columns, at 97 and more; its two, GENESYS\'s six of 60 above BRAIN\'s six of 37, from 60 to 96; the word alone below 60, and at any width with no Unicode', async () => {
    const { bannerOf } = await import('../../apps/cli/src/banner.ts');
    for (const [columns, form] of [[400, 'oneLine'], [98, 'oneLine'], [97, 'oneLine'], [96, 'twoLines'], [61, 'twoLines'], [60, 'twoLines'], [59, 'plain'], [0, 'plain']] as const) {
        assert.equal(formOf(bannerOf(columns, true)), form, `${columns} columns`);
        assert.equal(bannerOf(columns, false), PLAIN, `${columns} columns, no Unicode`);
    }
    const widths = (form: string) => form.split('\n').map((line) => Array.from(line).length);
    assert.deepEqual(widths(bannerOf(97, true)), [97, 97, 97, 97, 97, 97]);
    assert.deepEqual(widths(bannerOf(60, true)), [60, 60, 60, 60, 60, 60, 37, 37, 37, 37, 37, 37]);
});

test('whether the locale shows Unicode: POSIX\'s first of LC_ALL, LC_CTYPE and LANG that holds a value, its codeset UTF-8 in any case, with or without its hyphen, after its dot and before its modifier, or bare', async () => {
    const { unicodeOf } = await import('../../apps/cli/src/banner.ts');
    const cases: ReadonlyArray<readonly [Readonly<Record<string, string>>, boolean]> = [
        [{ LANG: 'C.UTF-8' }, true], [{ LANG: 'en_US.utf8' }, true], [{ LANG: 'de_DE.UTF-8@euro' }, true], [{ LC_CTYPE: 'UTF-8' }, true], [{ LANG: 'utf8' }, true],
        [{ LANG: 'C' }, false], [{ LANG: 'POSIX' }, false], [{ LANG: 'en_US.ISO8859-1' }, false], [{ LANG: 'en_US' }, false], [{}, false],
        [{ LC_ALL: 'C', LANG: 'en_US.UTF-8' }, false], [{ LC_CTYPE: 'C', LANG: 'C.UTF-8' }, false], [{ LC_ALL: 'en_US.UTF-8', LC_CTYPE: 'C', LANG: 'C' }, true],
        [{ LC_ALL: '', LC_CTYPE: '', LANG: 'C.UTF-8' }, true], [{ LC_ALL: '', LANG: 'C' }, false],
    ];
    for (const [env, unicode] of cases) assert.equal(unicodeOf(env), unicode, JSON.stringify(env));
});

test('the help in text on a terminal\'s stderr is headed by the form of its columns and locale, the help unchanged on the stdout; no banner where the stderr is no terminal, in JSON or NDJSON, at `gb mcp serve` and its help, for a help refused, `gb describe` or `gb --version`', async (t) => {
    const at = await home(t);
    const text = ['--help', '--format', 'text'];
    const plain = await seen(at, text, null, UTF8);
    assert.deepEqual([plain.status, plain.err], [0, ''], 'no terminal: no banner');
    assert.ok(plain.out.startsWith(HELP), 'the control: the help in text');
    const cases: ReadonlyArray<readonly [string, readonly string[], number | null, Readonly<Record<string, string>>, string]> = [
        ['the help, 97 columns', text, 97, UTF8, 'oneLine'], ['the help, 96 columns', text, 96, UTF8, 'twoLines'],
        ['the help, 60 columns', text, 60, UTF8, 'twoLines'], ['the help, 59 columns', text, 59, UTF8, 'plain'], ['the help, a terminal of no size', text, 0, UTF8, 'plain'],
        ['the help, the C locale', text, 97, C_LOCALE, 'plain'], ['the help, LC_ALL=C over a UTF-8 LANG', text, 97, C_OVER_UTF8, 'plain'],
        ['a command\'s help', ['jobs', 'get', '--help', '--format', 'text'], 97, UTF8, 'oneLine'],
        ['a command\'s help, two of its words', ['memories', '--help', '--format', 'text'], 60, UTF8, 'twoLines'],
        ['gb init --help', ['init', '--help', '--format', 'text'], 97, UTF8, 'oneLine'],
        ['gb --admin --help', ['--admin', '--help', '--format', 'text'], 97, UTF8, 'oneLine'],
        ['the help in JSON, the default', ['--help'], 97, UTF8, 'none'], ['the help in JSON', ['--help', '--format', 'json'], 97, UTF8, 'none'],
        ['the help in NDJSON', ['--help', '--format', 'ndjson'], 97, UTF8, 'none'],
        ['gb mcp serve --help', ['mcp', 'serve', '--help', '--format', 'text'], 97, UTF8, 'none'],
        ['gb describe <command>', ['describe', 'jobs', 'get', '--format', 'text'], 97, UTF8, 'none'],
        ['gb describe --admin', ['describe', '--admin', '--format', 'text'], 97, UTF8, 'none'],
        ['gb --version', ['--version', '--format', 'text'], 97, UTF8, 'none'],
    ];
    for (const [what, argv, columns, locale, form] of cases) {
        const run = await seen(at, argv, columns, locale);
        assert.equal(run.status, 0, `${what}: ${run.out}${run.err}`);
        assert.equal(formOf(bannerIn(run.err)), form, what);
        assert.ok(form === 'none' || run.err === `${bannerIn(run.err)}\n`, `${what}: the banner alone on the stderr, a newline after it`);
        assert.ok(!run.out.includes('█') && !run.out.includes(PLAIN), `${what}: never on the stdout`);
    }
    assert.equal((await seen(at, text, 97, UTF8)).out, plain.out, 'the help on the stdout the same, headed or not');
    const refused = await seen(at, ['TEST-nothing', '--help', '--format', 'text'], 97, UTF8);
    assert.deepEqual([refused.status, formOf(bannerIn(refused.err)), refused.err.startsWith('gb: usage: ')], [2, 'none', true], `a help refused: ${refused.err}`);
    const served = await seen(at, ['--format', 'text', 'mcp', 'serve'], 97, UTF8, [TOOLS_LIST]);
    assert.deepEqual([served.status, served.err], [0, ''], `gb mcp serve: nothing on the stderr: ${served.err}`);
    assert.equal((JSON.parse(served.out) as { id?: unknown }).id, 1, 'gb mcp serve: MCP alone on the stdout');
});

test('the shell\'s start, gb --admin with no command, in text on a terminal: its banner before its session opens, the sign-in then failing at a provider that answers no one; none in JSON, on no terminal, or before a command of gb --admin', async (t) => {
    const at = await home(t);
    for (const [what, argv, columns, form] of [
        ['97 columns', ['--admin', '--no-keep', '--format', 'text'], 97, 'oneLine'], ['60 columns', ['--admin', '--no-keep', '--format', 'text'], 60, 'twoLines'],
        ['59 columns', ['--admin', '--no-keep', '--format', 'text'], 59, 'plain'], ['no terminal', ['--admin', '--no-keep', '--format', 'text'], null, 'none'],
        ['in JSON', ['--admin', '--no-keep'], 97, 'none'], ['a command of gb --admin', ['--admin', '--no-keep', '--format', 'text', 'projects', 'list'], 97, 'none'],
    ] as const) {
        const run = await seen(at, argv, columns, UTF8);
        assert.notEqual(run.status, 0, `${what}: the sign-in fails`);
        assert.equal(formOf(bannerIn(run.err)), form, `${what}: ${run.err}`);
        assert.match(run.err.slice(form === 'none' ? 0 : bannerIn(run.err).length + 1), /^gb: /u, `${what}: the sign-in's refusal after it`);
    }
});

// @lesson -- red with no shell of the data plane, or one its start heads with no banner (apps/cli/src/main.ts, main): a person opening it in
// text at a terminal read nothing of it before her first line.
test('@lesson the shell\'s start, gb shell, in text on a terminal: its banner, then its lines, none here, exit 0; none in JSON, nor where the stderr is no terminal', async (t) => {
    const at = await home(t);
    for (const [what, argv, columns, form] of [
        ['97 columns', ['--format', 'text', 'shell'], 97, 'oneLine'], ['59 columns', ['--format', 'text', 'shell'], 59, 'plain'],
        ['no terminal', ['--format', 'text', 'shell'], null, 'none'], ['in JSON', ['shell'], 97, 'none'],
    ] as const) {
        const run = await seen(at, argv, columns, UTF8);
        assert.equal(run.status, 0, `${what}: ${run.out}${run.err}`);
        assert.deepEqual([formOf(bannerIn(run.err)), run.out], [form, ''], `${what}: ${run.err}`);
    }
});

/** A command line under a pseudo-terminal, as world.ts runs one: script(1), its stdin /dev/null; the terminal's columns set by stty. */
function underTerminal(at: Home, args: readonly string[], columns: number, locale: Readonly<Record<string, string>>, stderr: string | null = null): { readonly status: number | null; readonly shown: string } {
    const script = `stty cols ${columns} rows 24; exec "$0" "$@"${stderr === null ? '' : ' 2>"$GB_TEST_STDERR"'}`;
    const command = ['/bin/sh', '-c', script, process.execPath, GB_ENTRY, ...args];
    const options = { cwd: at.work, env: { ...at.env, ...locale, ...(stderr === null ? {} : { GB_TEST_STDERR: stderr }) }, stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'], encoding: 'utf8' as const };
    const run = process.platform === 'darwin' ? spawnSync('script', ['-q', '/dev/null', ...command], options)
        : spawnSync('script', ['-q', '-e', '-c', command.map((part) => `'${part.replaceAll("'", "'\\''")}'`).join(' '), '/dev/null'], options);
    // What the terminal showed, a line's end a newline: macOS's script(1) echoes the end of its stdin, ^D and two backspaces.
    return { status: run.status, shown: run.stdout.replace('^D\x08\x08', '').replaceAll('\r\n', '\n') };
}

test('under a real pseudo-terminal, as an agent\'s host or a person\'s shell runs gb: the help in text headed by the form of the terminal\'s columns; the word alone below 60 and in the C locale; none where the stderr is a file, nor in JSON; the help itself within its columns, and with no format asked the same', async (t) => {
    const at = await home(t);
    const text = ['--help', '--format', 'text'];
    for (const [what, columns, locale, form] of [['97 columns', 97, UTF8, 'oneLine'], ['60 columns', 60, UTF8, 'twoLines'], ['59 columns', 59, UTF8, 'plain'],
        ['the C locale', 97, C_LOCALE, 'plain']] as const) {
        const run = underTerminal(at, text, columns, locale);
        const help = run.shown.indexOf(HELP);
        assert.ok(run.status === 0 && help > 0, `${what}: ${run.shown.slice(0, 200)}`);
        assert.equal(formOf(run.shown.slice(0, help - 1)), form, `${what}: the banner, then its newline and the help`);
        const widest = Math.max(...run.shown.slice(help).split('\n').map((line) => line.length));
        assert.ok(widest <= columns && widest > columns - 12, `${what}: its lines as wide as the terminal: ${widest}`);
        assert.equal(underTerminal(at, ['--help'], columns, locale).shown, run.shown, `${what}: with no format asked, the same`);
    }
    const file = join(at.dir, 'stderr.txt');
    const redirected = underTerminal(at, text, 97, UTF8, file);
    assert.ok(redirected.status === 0 && redirected.shown.startsWith(HELP), `the stderr a file: the help alone on the terminal: ${redirected.shown.slice(0, 200)}`);
    assert.equal(readFileSync(file, 'utf8'), '', 'and none in the file');
    const json = underTerminal(at, ['--help', '--format', 'json'], 97, UTF8);
    assert.ok(json.status === 0 && json.shown.startsWith('{"commands":'), `JSON on a terminal: ${json.shown.slice(0, 200)}`);
});
