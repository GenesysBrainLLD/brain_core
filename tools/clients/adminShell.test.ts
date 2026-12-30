// `gb --admin`'s shell, one command a line as it comes, on the real core, under the one administrator's session it opens:
//   - A LINE RUNS AS IT COMES: the shell's first command runs while its stdin is still open, never after its end -- the CLI's own
//     handler, in this process, its input held open by the suite until the command's answer was printed.
//   - THE STDIN IS THE SHELL'S: a command that reads it -- `memories ingest --file -`, or a path that opens to it, `/dev/stdin` and
//     `/dev/fd/0`, which on macOS share the stdin's offset, on a file and on a pipe -- would read the lines after it and send them. Each
//     is refused before any request, its reason said, the next line read as its own; a command naming a file runs, the control.
//   - A LINE BEYOND THE BOUND is refused and not held, the next read as its own; a line at the bound runs, ended by LF or by CRLF.
//
// A signal while the shell waits for a line, and a stdout whose reader went away, end it with its session closed
// (tools/clients/admin.test.ts, pipe.test.ts).

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { closeSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SHELL_LINE_BYTES, boundedLines, main, opensTheStdin, shellIo, type ShellFile } from '../../apps/cli/src/main.ts';
import type { Io } from '../../apps/cli/src/context.ts';
import { GenesysBrainError } from '../../packages/sdk/src/index.ts';
import { personMakesWorkspace } from './testing/person.ts';
import { GB_ENTRY, clientsWorld, type CliRun, type ClientsWorld } from './testing/world.ts';

/** What reached the core since `from`: its method and path, the project's and the Space's ids as placeholders. */
const reached = (world: ClientsWorld, from: number) => world.h.answered.slice(from)
    .map((a) => `${a.method} ${(a.path ?? '').replace(/prj_[a-f0-9]+/, '{prj}').replace(/space_[a-f0-9]+/, '{space}')}`);

/** The shell's frame alone, under --no-keep: its session's exchange, and its logout. */
const FRAME = ['POST /v1/sessions', 'DELETE /v1/sessions/current'];

test('the shell runs a command when its line arrives, the stdin still open, never asking for the stdin whole', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const before = world.h.answered.length;
    // The stdin: the first line given at once, its end held until the suite lets it go.
    let endInput!: () => void;
    const inputEnds = new Promise<void>((resolve) => { endInput = resolve; });
    async function* input(): AsyncGenerator<Uint8Array> {
        yield Buffer.from('apps list\n');
        await inputEnds;
    }
    let printed!: (first: string) => void;
    const firstEvent = new Promise<string>((resolve) => { printed = resolve; });
    let out = '';
    const run = main({
        argv: ['--admin', '--no-keep'], env: world.env(), cwd: world.workdir, platform: process.platform, signal: new AbortController().signal,
        streams: { out: (text) => { out += text; if (out.includes('"data"')) printed('the line ran'); }, err: () => {} },
        // A shell that waits for the stdin whole asks for it here: asked for, it is that event, and its end the suite's.
        stdin: () => { printed('the whole stdin asked for'); return inputEnds.then(() => 'apps list\n'); },
        read: (path: string) => readFileSync(path),
        lines: () => ({ [Symbol.asyncIterator]: () => ({ next: () => inputEnds.then(() => ({ done: true as const, value: undefined })) }) }),
        input,
    } as Parameters<typeof main>[0]);
    const first = await firstEvent;
    endInput();
    const status = await run;
    assert.equal(first, 'the line ran', 'the command ran while the stdin was open');
    assert.equal(status, 0);
    assert.deepEqual(reached(world, before), ['POST /v1/sessions', 'GET /v1/projects/{prj}/apps', 'DELETE /v1/sessions/current']);
});

test('a command that reads the stdin is refused in the shell before any request, its reason said, the next line read as its own; a command naming a file runs', async (t) => {
    const world = await clientsWorld(t);
    const { person } = await personMakesWorkspace(world);
    const file = join(world.home, 'TEST-content.txt');
    writeFileSync(file, 'TEST shell content.');
    // The control: the same command naming a file runs in the shell, one ingest.
    const controlFrom = world.h.answered.length;
    const control = await world.gb(['--admin', '--no-keep'], { ...person, stdin: `memories ingest --file ${file}\n` });
    assert.equal(control.status, 0, control.stdout + control.stderr);
    assert.equal(reached(world, controlFrom).filter((r) => r === 'POST /v1/projects/{prj}/spaces/{space}/memories').length, 1, 'the control: one ingest');
    // `--file -` in the shell, the memory's text on the next line.
    const from = world.h.answered.length;
    const run = await world.gb(['--admin', '--no-keep'], { ...person, stdin: 'memories ingest --file -\nTEST shell content.\n' });
    assert.deepEqual(reached(world, from), FRAME, 'no request but the shell\'s own exchange and logout: no ingest sent');
    const problems = run.stdout.trim().split('\n').map((line) => JSON.parse(line) as { code: string; action: string; detail: string; nextStep?: string });
    assert.equal(problems.length, 2, run.stdout);
    assert.deepEqual([problems[0]!.code, problems[0]!.action, problems[0]!.nextStep, problems[1]!.nextStep], ['usage', 'fix_request',
        'gb memories ingest --help prints what the command takes: give the line again by it.',
        'gb --help lists every command, and gb <command> --help prints what each takes: give the line again by them.'],
        'a line\'s refusal says the next step of its cause: the help of the command it names, every command\'s for a line of none');
    assert.match(problems[0]!.detail, /the shell reads its commands on the stdin/, 'the reason said');
    assert.equal(problems[1]!.detail, 'the argument at place 0, from 0, names no command', 'the next line read as its own, its word named by its place on the line alone');
    assert.equal(run.status, 2, 'the shell\'s status, its last command\'s');
});

test('a line beyond the shell\'s bound is refused and not held, the line after it read as its own; a line at the bound runs', async (t) => {
    const world = await clientsWorld(t);
    await personMakesWorkspace(world);
    const BOUND = SHELL_LINE_BYTES;
    const over = `${'x'.repeat(BOUND)}y`;
    const at = `apps list${' '.repeat(BOUND - 'apps list'.length)}`;
    assert.equal(Buffer.byteLength(at), BOUND);
    const from = world.h.answered.length;
    const run = await world.gb(['--admin', '--no-keep'], { stdin: `${over}\napps list\n${at}\n` });
    assert.equal(run.status, 0, run.stderr.slice(0, 500));
    const lines = run.stdout.trim().split('\n');
    assert.equal(lines.length, 3, run.stdout.slice(0, 500));
    assert.ok(lines[0]!.length < 4096 && !lines[0]!.includes('xxxxxxxx'), 'the refusal does not print the line back');
    const refused = JSON.parse(lines[0]!) as { code: string; detail: string };
    assert.equal(refused.code, 'usage');
    assert.match(refused.detail, new RegExp(`a line of more than ${BOUND} bytes`));
    for (const line of lines.slice(1)) assert.ok(Array.isArray((JSON.parse(line) as { data?: unknown }).data), 'the next line and the line at the bound ran');
    assert.deepEqual(reached(world, from), ['POST /v1/sessions', 'GET /v1/projects/{prj}/apps', 'GET /v1/projects/{prj}/apps', 'DELETE /v1/sessions/current']);
});

/** The lines boundedLines reads off `chunks`, as they come, at the bound `bound`. */
async function lines(chunks: ReadonlyArray<string | Uint8Array>, bound: number): Promise<Array<string | null>> {
    const got: Array<string | null> = [];
    const given = async function* (): AsyncGenerator<Uint8Array> { for (const chunk of chunks) yield typeof chunk === 'string' ? Buffer.from(chunk) : chunk; };
    for await (const line of boundedLines(given(), bound)) got.push(line);
    return got;
}

test('the shell\'s lines as they come: a line across chunks, a newline at a chunk\'s edge, a character split between chunks, CRLF, the last line with no newline; a line past the bound dropped as it comes, the next one read', async () => {
    assert.deepEqual(await lines(['ap', 'ps list\nkeys', ' list\n', '\nprojects list'], 64), ['apps list', 'keys list', '', 'projects list']);
    const euro = Buffer.from('\u20ac');
    assert.equal(euro.length, 3);
    assert.deepEqual(await lines([Buffer.concat([Buffer.from('a'), euro.subarray(0, 1)]), Buffer.concat([euro.subarray(1), Buffer.from('b\r\n')])], 64), ['a\u20acb']);
    assert.deepEqual(await lines(['x'.repeat(10), 'x'.repeat(10), '\nok\n', 'y'.repeat(8), '\n'], 8), [null, 'ok', 'y'.repeat(8)], 'past the bound across chunks, then a line, then one at the bound');
    assert.deepEqual(await lines(['z'.repeat(9)], 8), [null], 'past the bound at the end, with no newline');
    assert.deepEqual(await lines([], 8), []);
});

test('a line of exactly the bound is read whether it ends in LF or in CRLF, a line counted without the CR before its newline; one byte past it is refused either way', async () => {
    // The controls: LF at the bound, and CRLF one byte short of it.
    assert.deepEqual(await lines(['abcdefgh\n', 'ok\n'], 8), ['abcdefgh', 'ok']);
    assert.deepEqual(await lines(['abcdefg\r\n'], 8), ['abcdefg']);
    // CRLF at the bound, which a count of the CR would refuse; and its CR alone in a chunk, the newline in the next.
    assert.deepEqual(await lines(['abcdefgh\r\n', 'ok\r\n'], 8), ['abcdefgh', 'ok'], 'CRLF at the bound');
    assert.deepEqual(await lines(['abcdefgh', '\r', '\nok\n'], 8), ['abcdefgh', 'ok'], 'CRLF at the bound, across chunks');
    // One byte past the bound, ended by CRLF or by LF; a CR that is the line's own, before the one its newline drops; the last line,
    // with no newline: each refused, the next line read.
    assert.deepEqual(await lines(['abcdefghi\r\n', 'ok\n'], 8), [null, 'ok'], 'past the bound, CRLF');
    assert.deepEqual(await lines(['abcdefghi\n', 'ok\n'], 8), [null, 'ok'], 'past the bound, LF');
    assert.deepEqual(await lines(['abcdefgh\r\r\n', 'ok\n'], 8), [null, 'ok'], 'a line of the bound and a CR of its own');
    assert.deepEqual(await lines(['abcdefghi'], 8), [null], 'past the bound at the end');
});

// @lesson -- red with the shell's lines read keeping a byte-order mark (apps/cli/src/main.ts, boundedLines; apps/cli/src/text.ts, textOf): a
// file of commands an editor saved with one, given to `gb --admin` on its stdin, had its first command refused as naming none.
test('@lesson the shell reads its first line past one byte-order mark, as a file\'s text is read, the mark split across chunks too; a mark opening a later line is that line\'s own', async () => {
    const mark = Buffer.from('\uFEFF');
    assert.equal(mark.length, 3);
    assert.deepEqual(await lines([mark, 'apps list\n', '\uFEFFkeys list\n'], 64), ['apps list', '\uFEFFkeys list']);
    assert.deepEqual(await lines([mark.subarray(0, 1), Buffer.concat([mark.subarray(1), Buffer.from('apps list')])], 64), ['apps list'], 'the mark split across chunks');
});

/**
 * `gb --admin` run on `script` as an agent's host gives it: its stdin a file it was redirected from (`gb --admin < script`), or a shell's
 * pipe (`cat script | gb --admin`) -- which the suite's own `world.gb` is not, its stdin a socket. The script in the world's home,
 * removed with it; a run left at the test's end killed.
 */
function shellOn(t: TestContext, world: ClientsWorld, stdin: 'file' | 'pipe', script: string, file: string, env?: Readonly<Record<string, string>>): Promise<CliRun> {
    writeFileSync(file, script);
    let child: ChildProcess;
    if (stdin === 'file') {
        const fd = openSync(file, 'r');
        child = spawn(process.execPath, [GB_ENTRY, '--admin', '--no-keep'], { cwd: world.workdir, env: world.env(env), stdio: [fd, 'pipe', 'pipe'] });
        closeSync(fd);
    } else {
        // The pipe's shell is no group of its own: what it started stays in the runner's process group, which the runner's end closes
        // whole (tools/tests/run.ts refuses a child detached).
        child = spawn('/bin/sh', ['-c', 'cat "$1" | "$2" "$3" --admin --no-keep', 'sh', file, process.execPath, GB_ENTRY], { cwd: world.workdir, env: world.env(env), stdio: ['ignore', 'pipe', 'pipe'] });
    }
    t.after(() => {
        if (child.exitCode !== null || child.signalCode !== null) return;
        try {
            child.kill('SIGKILL');
        } catch { /* ended */ }
    });
    return new Promise((resolve, reject) => {
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        child.stdout!.on('data', (chunk: Buffer) => out.push(chunk));
        child.stderr!.on('data', (chunk: Buffer) => err.push(chunk));
        child.on('error', reject);
        child.on('close', (status, signal) => resolve({ status, signal, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }));
    });
}

test('a path that opens to the shell\'s stdin -- /dev/stdin, /dev/fd/0, on a file and on a pipe -- is refused as - is, before any request, the reason said, the stdin left as it was; the next lines read, the script\'s last command run', async (t) => {
    const world = await clientsWorld(t);
    const { person } = await personMakesWorkspace(world);
    // A script past Node's first read of the stdin (64 KiB): the command, blank lines the shell skips, a line that is no command, and a
    // command at its end, which runs only if no command before it read the stdin's bytes.
    const script = (line: string) => `${line}\n${'\n'.repeat(200_000)}TEST shell content.\napps list\n`;
    const own = join(world.home, 'TEST-script-own.txt');
    const runs = [
        // The control: `-`, the stdin by its own name.
        ['a file', '--file -', join(world.home, 'TEST-script-1.txt')],
        // The stdin by a path of the system's, as a file and as a document, on a file and on a pipe.
        ['a file', '--file /dev/stdin', join(world.home, 'TEST-script-2.txt')],
        ['a file', '--file /dev/fd/0', join(world.home, 'TEST-script-3.txt')],
        ['a file', '--document /dev/stdin', join(world.home, 'TEST-script-4.txt')],
        ['a pipe', '--file /dev/stdin', join(world.home, 'TEST-script-5.txt')],
        ['a pipe', '--document /dev/fd/0', join(world.home, 'TEST-script-6.txt')],
        // THE LIMIT: the file the stdin was redirected from, named by its own path, is the same file, and refused too.
        ['a file', `--file ${own}`, own],
    ] as const;
    const seen: Record<string, unknown> = {};
    for (const [stdin, flag, file] of runs) {
        const from = world.h.answered.length;
        const run = await shellOn(t, world, stdin === 'a file' ? 'file' : 'pipe', script(`memories ingest ${flag}`), file, person.env);
        const printed = run.stdout.trim().split('\n').map((line) => JSON.parse(line) as { code?: string; detail?: string; data?: unknown });
        seen[`${flag} on ${stdin}`] = {
            status: run.status,
            reached: reached(world, from),
            refusals: printed.filter((p) => p.code !== undefined).map((p) => `${String(p.code)}: ${String(p.detail).slice(0, 42)}`),
            listed: printed.filter((p) => Array.isArray(p.data)).length,
        };
    }
    const held = {
        status: 0,
        reached: ['POST /v1/sessions', 'GET /v1/projects/{prj}/apps', 'DELETE /v1/sessions/current'],
        refusals: ['usage: the shell reads its commands on the stdin:', `usage: ${'the argument at place 0, from 0, names no command'.slice(0, 42)}`],
        listed: 1,
    };
    assert.deepEqual(seen, Object.fromEntries(runs.map(([stdin, flag]) => [`${flag} on ${stdin}`, held])),
        'each refused before any request, its reason said, the next lines read and the last command run: no ingest sent, no line of the stdin taken');
});

// On a terminal, `/dev/tty` is another name of the person's typing than fd 0's, its inode another: `--file /dev/tty` in an interactive
// shell would pass the inode's comparison and read the lines typed next. A terminal opened while the shell reads its lines off a terminal
// is refused too; and the shell's Io refuses a command its lines and its bytes, as it refuses the stdin, for a command written later.
// Read on the check itself and on the shell's Io, no terminal of the suite's to make.
test('the shell refuses a terminal while its stdin is one, and its Io refuses a command the stdin, its lines and its bytes', async () => {
    const at = (dev: number, ino: number, terminal: boolean): ShellFile => ({ dev: BigInt(dev), ino: BigInt(ino), terminal });
    const cases: ReadonlyArray<readonly [string, ShellFile, ShellFile | null, boolean]> = [
        ['the stdin itself, its device and inode', at(1, 7, false), at(1, 7, false), true],
        ['a terminal, the stdin one too: /dev/tty, another inode', at(5, 9, true), at(5, 3, true), true],
        ['the control: another file', at(1, 8, false), at(1, 7, false), false],
        ['the control: a terminal while the shell reads a script', at(5, 9, true), at(1, 7, false), false],
        ['the control: no stdin open', at(1, 7, false), null, false],
    ];
    assert.deepEqual(cases.map(([what, opened, stdin]) => [what, opensTheStdin(opened, stdin)]), cases.map(([what, , , refused]) => [what, refused]));
    const io = shellIo({ stdin: async () => 'TEST', lines: async function* () { yield 'TEST'; }, input: async function* () { yield new Uint8Array(1); } } as unknown as Io);
    const refusal = (call: () => unknown): string | null => {
        try {
            call();
            return null;
        } catch (error) {
            return error instanceof GenesysBrainError ? error.code : 'thrown';
        }
    };
    await assert.rejects(io.stdin(), (error: unknown) => error instanceof GenesysBrainError && error.code === 'usage');
    assert.deepEqual([refusal(() => io.lines()), refusal(() => io.input())], ['usage', 'usage'], 'the shell\'s lines and bytes, a command\'s none');
});
