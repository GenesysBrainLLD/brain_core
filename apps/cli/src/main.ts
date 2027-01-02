// The CLI `gb`: every command of its view over an operation the core serves, made from the generated table and run through the
// TypeScript SDK, and five commands of its own -- `gb --admin`, `gb shell`, `gb init`, `gb profile add`, `gb mcp serve`. A command that
// needs more than its inputs -- the sign-in and the credential's store, the key a body binds, the sealed ingest and its document, the
// job's wait, a question, a turn or a tool's call read off a file, a list of identities in its forms -- has a handler of its own
// (commands/); the local MCP server is apps/cli/src/mcp/server.ts.
// The administrator's session is `gb --admin`'s alone (commands/auth.ts): the one the keychain keeps, or one signed in for, used for the
// administration's commands; one no keychain keeps is closed with a logout when the command or its shell ends, an error and a signal
// included. Outside `gb --admin`, a command whose operation wants that session is refused before any request (admin_session_required, exit
// 3); `gb shell` is the data plane's shell.
// `gb mcp serve` writes MCP alone to its stdout from its start, as a host reads every line there: a refusal before the server runs, or
// one that ends it, goes to its stderr, on any line that names the command (namesMcpServe; tools/clients/mcpStart.test.ts).

import { closeSync, fstatSync, openSync, readFileSync, type BigIntStats } from 'node:fs';
import { isatty } from 'node:tty';
import {
    CLI_COMMANDS, GenesysBrainError, LOCAL_COMMANDS, OPERATIONS, RELEASE, answersPage, refusedHere, type ClientOperation, type LocalCommandView, type OperationId, type PagedOperationId, type WriteSent,
} from '../../../packages/sdk/src/index.ts';
import { atPlace } from '../../../packages/surface/src/jsonSchema.ts';
import { GLOBAL_FLAGS, kebab, parseFlags, readArgv, shellWords, splitArgv, tokensFrom, usage, type FlagSpec, type Split } from './args.ts';
import { adminKeychainOf } from './adminSession.ts';
import { bannerOf, unicodeOf } from './banner.ts';
import { closeAdminSession, edgeToken, login, logout, openAdminSession, rotateKey, signsInAgain, status } from './commands/auth.ts';
import { history, remove, send } from './commands/chat.ts';
import { describe, printHelp } from './commands/describe.ts';
import { listIdentities } from './commands/identities.ts';
import { adoptKey, createKey } from './commands/keys.ts';
import { init, profileAdd } from './commands/local.ts';
import { getJob, ingest } from './commands/memories.ts';
import { search } from './commands/search.ts';
import { TOOL_HANDLERS } from './commands/tools.ts';
import {
    clearReadOf, clientOf, commandOf, credentialFor, flagsOf, idsHeld, inputsOf, keyCredential, keyHeld, namedOnce, noCommand, outputFor, sealsFor, spaceNamed, takesAdminSession,
    type CommandLine, type CommandRun, type Context, type Handler, type Io, type OwnFlags, type Pattern,
} from './context.ts';
import { serveMcp } from './mcp/server.ts';
import { sayChosen, sayGone, sayNextPage } from './done.ts';
import { noEmptyKey } from './emptyKeys.ts';
import { columnsOf, listForPerson } from './help.ts';
import { nextLine } from './nextLine.ts';
import { EXIT, Refusal, failedHere, isRefusal, jsonText, printBanner, printClearSteps, printLines, printRefusal, printResult, type Format, type Written } from './output.ts';
import { placesOf, readManifest, selectProfile } from './profile.ts';
import { systemKeychain } from './store.ts';
import { textOf } from './text.ts';

export type { Io } from './context.ts';

/** The CLI's version, its release's, which a program reads before it calls a command its version may lack (E, the bridge). */
export const CLI_VERSION = RELEASE;

/** The commands the CLI calls with more than their operation's inputs, by their words. */
const HANDLERS: Readonly<Record<string, Handler>> = Object.freeze({
    'auth login': login,
    'auth status': status as Handler,
    'auth logout': logout,
    'auth rotate-key': rotateKey,
    'auth edge-token': edgeToken,
    'keys create': createKey,
    'keys adopt': adoptKey,
    'memories ingest': ingest,
    'identities list': listIdentities,
    search,
    'chat send': send,
    'chat history': history,
    'chat delete': remove,
    'jobs get': getJob,
    ...TOOL_HANDLERS,
});

/** What a command is called with more than its operation's inputs by; undefined for any other. */
export const handlerOf = (pattern: Pattern): Handler | undefined => HANDLERS[pattern.words.join(' ')];

/**
 * The inputs a command gives under another name than their own, by its words: one whose own a global flag holds, which the CLI takes first
 * wherever it stands on the line (args.ts, readArgv), so that the input would never be read.
 */
const RENAMED: Readonly<Record<string, OwnFlags>> = Object.freeze({ 'types state': { version: null, 'type-version': { input: 'version', kind: 'value' } } });

/**
 * What a command changes where its operation leaves each input optional and takes them in sets, each set the flags that go together: its line gives one of
 * them at least, and none by halves. By a command's words.
 */
const SETS: Readonly<Record<string, ReadonlyArray<readonly string[]>>> = Object.freeze({ 'types state': [['type-version', 'state'], ['typed-writes-only']] });

/** The inputs that are several values and that their routes take as one text, commas between them: a line gives each as it gives any list. By a command's words. */
const TEXT_LISTS: Readonly<Record<string, OwnFlags>> = Object.freeze({
    'jobs get': { fields: { input: 'fields', kind: 'list', empties: true } },
    'erasures list': { state: { input: 'state', kind: 'list', empties: true } },
});

/** The flags of a command's own besides its operation's inputs: an input's under another name or as a list, its handler's, `--all` where its operation answers a page (answersPage). */
export function ownFlags(pattern: Pattern): OwnFlags {
    const words = pattern.words.join(' ');
    const paged = answersPage(OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation);
    return { ...RENAMED[words], ...TEXT_LISTS[words], ...handlerOf(pattern)?.flags, ...(paged ? { all: { kind: 'switch' } } : {}) };
}

/** A line split as the CLI reads it, each word's and each token's place on it kept. */
type Line = Pick<Split, 'words' | 'rest' | 'at'>;

/**
 * A command line over an operation, read with nothing asked of anyone: the command its words name, or its read in clear where the line asks
 * it (clearReadOf), and its flags, its operation's key and its ids held to their forms.
 */
function commandLineOf(ctx: Context, line: Line): CommandLine {
    const pattern = commandOf(line.words, line.rest);
    if (pattern === null) noCommand(line.words, line.at.words);
    const lineOf = (named: Pattern): CommandLine => {
        const operation = OPERATIONS[named.view.operationId as OperationId] as ClientOperation;
        const { tokens, at } = tokensFrom(line, named.words.length);
        return { pattern: named, operation, parsed: idsHeld(keyHeld(namedOnce(parseFlags(tokens, flagsOf(operation, ownFlags(named)), at)))) };
    };
    const asked = lineOf(pattern);
    const read = clearReadOf(ctx, asked);
    return read === null ? asked : lineOf(read);
}

/** Refuses a line that gives half of a set of its command's (SETS), or none of them, by the flags it wants: the core would name an input by its own name, which a line may not give it. */
function setsHeld({ pattern, parsed }: CommandLine): void {
    const sets = SETS[pattern.words.join(' ')] ?? [];
    const flags = (set: readonly string[]): string => set.map((flag) => `--${flag}`).join(' and ');
    const half = sets.find((set) => set.some((flag) => parsed.flags.has(flag)) && !set.every((flag) => parsed.flags.has(flag)));
    if (half !== undefined) usage(`${flags(half)} go together`);
    if (sets.length > 0 && !sets.some((set) => set.every((flag) => parsed.flags.has(flag)))) usage(`${pattern.view.command} takes ${sets.map(flags).join(', or ')}`);
}

/**
 * What a command reads and holds before any request, once: its flags that go together (setsHeld); its handler's preparation -- its file, its
 * options --, or its operation's inputs, the masker's certificates none; and that its Space is said, where it takes a thing away from one, or gives
 * or takes a person's access to it (spaceNamed). A command it refuses asks nothing of anyone.
 */
async function prepare(ctx: Context, line: CommandLine): Promise<unknown> {
    setsHeld(line);
    const handler = handlerOf(line.pattern);
    const prepared = handler !== undefined ? await handler.prepare?.(ctx, line)
        : line.pattern.view.operationId === 'getMaskerCertificates' ? undefined : inputsOf(ctx, line.pattern, line.operation, line.parsed);
    spaceNamed(ctx, line);
    return prepared;
}

/**
 * A command over an operation, run on what it prepared: refused before any request where it must be, its handler's, or its operation's call and
 * output. Under `gb --admin` a command whose call takes the administrator's session has it opened once it is prepared, so that a line refused
 * asks nothing of anyone; one whose call takes none -- an app's key alone, the data plane's -- opens none, and runs as without --admin. What
 * refuses the call goes out with what the line sent and what is said of its write (Refusal), for whoever runs the command to print at its end.
 */
async function runOperation(ctx: Context, line: CommandLine): Promise<number> {
    const { pattern, operation, parsed } = line;
    const view = pattern.view;
    const administers = ctx.globals.has('admin') && takesAdminSession(operation);
    if (view.session === 'admin' && !administers) {
        throw refusedHere('admin_session_required', 'use_admin_session', 'An administrator\'s session is required',
            `${view.command} is a write of the administration: it runs under gb --admin alone, which signs in as the administrator, or takes up the session it signed in for`);
    }
    const prepared = await prepare(ctx, line);
    if (administers) ctx.admin ??= await openAdminSession(ctx);
    const credential = await credentialFor(ctx, operation);
    const seals = sealsFor(operation) || view.operationId === 'getMaskerCertificates';
    const client = clientOf(ctx, credential, { seals, ...(administers ? { again: signsInAgain(ctx) } : {}) });
    let status = 0;
    const run: CommandRun = {
        pattern, operation, parsed, client, status: () => status,
        options: { signal: ctx.io.signal, answered: (s) => { status = s; } },
    };
    try {
        return await answerOf(ctx, line, run, prepared);
    } catch (error) {
        throw error instanceof GenesysBrainError ? new Refusal(error, prepared, writtenBy(line, error.write)) : error;
    }
}

/**
 * What is said of a write a line may have made, by what it was sent under (WriteSent): the flags that make the line the same write again, of each
 * thing the one that gives it, with its value, but for what the line gives already; and that much later it may be another, its key's receipt
 * gone (docs/guide/promises.md). Null for no such write.
 */
function writtenBy({ parsed }: CommandLine, write: WriteSent | null): Written | null {
    if (write === null) return null;
    const flags = Object.entries(write).flatMap(([name, value]) => {
        const giving = [...parsed.spec].filter(([, spec]) => spec.input === name).map(([flag]) => flag);
        return giving.some((flag) => parsed.flags.has(flag)) ? [] : [`--${giving[0] ?? kebab(name)} ${value}`];
    }).join(' ');
    return { said: `The write may have been made: give the same line again soon${flags === '' ? '' : ` with ${flags}`}, and it is the same write; much later, look first at what is there.`, again: true };
}

/** A command's call and its output, its credential and its client made: its handler's, or its operation's. */
async function answerOf(ctx: Context, line: CommandLine, run: CommandRun, prepared: unknown): Promise<number> {
    const { pattern, parsed, client } = run;
    const view = pattern.view;
    const handler = handlerOf(pattern);
    if (parsed.flags.get('all') === true) return allPages(ctx, run, prepared, handler?.line);
    if (handler !== undefined) return handler.run(ctx, run, prepared);
    // The masker's certificates are what the anchor verifies, and the command prints the document it verified: the core's, read for the
    // command and never the one this machine keeps, its revocations handed to the anchor; or the anchor's refusal, as an ingest refuses.
    // Verifying the kept one and printing the core's would print a document no one verified, a rolled-back one among them, with exit 0.
    if (view.operationId === 'getMaskerCertificates') {
        printResult(ctx.io.streams, ctx.format, await client.certificates(run.options));
        return EXIT.ok;
    }
    const answer = await client.call(view.operationId as OperationId, prepared as never, run.options);
    const output = outputFor(view, run.status());
    if (output.kind === 'projection') throw refusedHere('projection_invalid', 'none', 'A projection the CLI has no store for', view.command);
    // A decrypted answer is printed as the SDK opened and held it to its plaintext's schema.
    if (output.kind === 'response' || output.kind === 'decrypted') printResult(ctx.io.streams, ctx.format, answer);
    else sayGone(ctx, line, prepared as Readonly<Record<string, unknown>>);
    sayNextPage(ctx, answer);
    sayChosen(ctx, line);
    return EXIT.ok;
}

/**
 * Every item of a command's pages (`--all`), page after page through the SDK's paginate, `input` what the command prepared, walked before
 * any handler runs, so that none leaves the flag unread. JSON the items whole, `{ data, nextCursor: null }`; NDJSON an item a line as it
 * comes; text an item a line as it comes where the command gives its `line`, else as JSON's, a member a line.
 */
async function allPages(ctx: Context, run: CommandRun, input: unknown, line: ((item: unknown) => string) | undefined): Promise<number> {
    const items: unknown[] = [];
    // No format prints a page's presentation: the pages' step is said once on the stderr, in every format, an empty page's among them.
    const presentations: unknown[] = [];
    const page = (answered: unknown): void => { presentations.push((answered as { readonly presentation?: unknown }).presentation); };
    for await (const item of run.client.paginate(run.pattern.view.operationId as PagedOperationId, input as never, { ...run.options, page })) {
        if (ctx.format === 'ndjson') ctx.io.streams.out(`${jsonText(item)}\n`);
        else if (ctx.format === 'text' && line !== undefined) printResult(ctx.io.streams, ctx.format, line(item));
        else items.push(item);
    }
    if (ctx.format !== 'ndjson') printResult(ctx.io.streams, ctx.format, ctx.format === 'text' && line !== undefined ? { nextCursor: null } : { data: items, nextCursor: null });
    printClearSteps(ctx.io.streams, presentations);
    return EXIT.ok;
}

async function runCommand(ctx: Context, line: Line): Promise<number> {
    return runOperation(ctx, commandLineOf(ctx, line));
}

/**
 * The longest line a shell reads as a command, in bytes: 1 MiB, the most macOS hands a process as its whole command line (ARG_MAX), so
 * that what a command run alone takes in its arguments the shell takes on a line. A line past it is no command: refused and never held --
 * a stdin with no newline would be held whole, the shell waiting for its end --, the next read as its own.
 */
export const SHELL_LINE_BYTES = 1 << 20;

/**
 * The lines of `chunks` as they come, as UTF-8 without the newline and a CR before it, the first past one byte-order mark (text.ts): each
 * yielded when its newline arrives, the last at the end; null for a line of more than `bound` bytes, its bytes dropped as they come. A line
 * is counted without that CR, so a line of the bound reads alike ended by LF or by CRLF.
 */
export async function* boundedLines(chunks: AsyncIterable<Uint8Array>, bound: number): AsyncGenerator<string | null> {
    let parts: Buffer[] = [];
    let size = 0;
    let over = false;
    let first = true;
    // A line's bytes held up to the bound and one more, the CR's place; a line held whole past the bound with no CR to drop is refused at
    // its end.
    const keep = (bytes: Uint8Array): void => {
        if (over) return;
        if (size + bytes.length > bound + 1) {
            over = true;
            parts = [];
            return;
        }
        parts.push(Buffer.from(bytes));
        size += bytes.length;
    };
    const taken = (): string | null => {
        const held = Buffer.concat(parts);
        const line = held.at(-1) === 0x0d ? held.subarray(0, -1) : held;
        const text = over || line.length > bound ? null : first ? textOf(line) : line.toString('utf8');
        parts = [];
        size = 0;
        over = false;
        first = false;
        return text;
    };
    for await (const chunk of chunks) {
        let start = 0;
        for (let end = chunk.indexOf(0x0a); end !== -1; end = chunk.indexOf(0x0a, start)) {
            keep(chunk.subarray(start, end));
            start = end + 1;
            yield taken();
        }
        keep(chunk.subarray(start));
    }
    if (over || size > 0) yield taken();
}

/** Why a command in a shell reads no stdin of its own, by `-` or by a path. */
const SHELL_STDIN = 'the shell reads its commands on the stdin: a command in it reads no stdin of its own; give --file a path, or run the command alone, outside the shell';

/** The process's stdin, as fd 0's descriptor gives it -- device and inode exact, past 2^53 --, or null where it is not open. */
function stdinFile(): BigIntStats | null {
    try {
        return fstatSync(0, { bigint: true });
    } catch {
        return null;
    }
}

/** A file as the shell compares it with its stdin: its device and inode, and whether it is a terminal. */
export type ShellFile = { readonly dev: bigint; readonly ino: bigint; readonly terminal: boolean };

/**
 * Whether a file a command of the shell opened reads the shell's own lines: the stdin itself -- the same device and inode --, or a
 * terminal while the shell reads its lines off a terminal, where `/dev/tty` is another name of the person's typing than fd 0's, its inode
 * another: `--file /dev/tty` would pass the inode's comparison and read the lines typed next.
 */
export function opensTheStdin(opened: ShellFile, stdin: ShellFile | null): boolean {
    return stdin !== null && ((opened.dev === stdin.dev && opened.ino === stdin.ino) || (opened.terminal && stdin.terminal));
}

/**
 * A command's file as a shell reads it: opened once, and refused as `-` is where the open reaches the shell's own lines
 * (opensTheStdin), before a byte is read; else read through the same open. So `/dev/stdin` and `/dev/fd/0`, which on macOS share the
 * stdin's offset, a FIFO's own name, and on a terminal `/dev/tty`, read no line of the shell's.
 */
function shellRead(path: string): Buffer {
    const fd = openSync(path, 'r');
    try {
        const opened = fstatSync(fd, { bigint: true });
        const stdin = stdinFile();
        const file = (stat: BigIntStats, at: number): ShellFile => ({ dev: stat.dev, ino: stat.ino, terminal: isatty(at) });
        // Whatever the stdin: a file, a pipe, a socket, a terminal. ITS LIMIT: the file the stdin was redirected from, named by its own
        // path, is the same file, and is refused too, though an open of its own would not move the stdin's offset.
        if (opensTheStdin(file(opened, fd), stdin === null ? null : file(stdin, 0))) usage(SHELL_STDIN);
        return readFileSync(fd);
    } finally {
        closeSync(fd);
    }
}

/**
 * The Io a command of the shell is run with: the shell's, its stdin, its lines and its bytes the shell's own -- each refused to a
 * command, for any command written later that reads them --, and its reader of a command's file shellRead.
 */
export function shellIo(io: Io): Io {
    const refused = (): never => usage(SHELL_STDIN);
    return { ...io, stdin: async () => refused(), lines: refused, input: refused, read: shellRead };
}

/** A shell's line as its words (shellWords): a value of JSON one word, by the flags of the command its words name as its blanks part them. */
function wordsOfLine(line: string): string[] {
    const { words, rest } = readArgv(shellWords(line, new Set()));
    const pattern = commandOf(words, rest);
    const flags = pattern === null ? [] : [...flagsOf(OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation, ownFlags(pattern))];
    const named = (read: (spec: FlagSpec) => boolean) => new Set(flags.filter(([, spec]) => read(spec)).map(([flag]) => `--${flag}`));
    return shellWords(line, named((spec) => spec.json === true), named((spec) => spec.kind === 'list'));
}

/**
 * A shell, one command a line of the stdin, run as its line arrives: `gb --admin`'s with no command, under the session it opened at its start
 * -- or, that one ended, by a logout in it or at its end, the one of the same person a command of it takes up or signs in for again
 * (Context.acting) --, and `gb shell`'s, each command with the credential it takes; each command a person's typed (Context.shell); its status
 * the last one's.
 */
async function runShell(ctx: Context): Promise<number> {
    let status: number = EXIT.ok;
    // The shell's stdin is its commands: a command in it that reads the stdin -- `memories ingest --file -`, or a path that opens to it,
    // `--file /dev/stdin` -- would read the lines after it, or a stdin read to its end, and send what it read. Inside the shell its stdin
    // refuses, and so does its reader of a command's file at a path that opens to the stdin (shellRead), every command's read of a file
    // going through it (Io.read); a command reads its input before its request (commands/memories.ts): refused before any request of
    // its own, for any command written later that reads the stdin or a file.
    const shell: Context = {
        ...ctx, io: shellIo(ctx.io), shell: true,
        // The process's one session, which its end closes: a command's that signs in again is the shell's from there on.
        get admin() { return ctx.admin; },
        set admin(session) { ctx.admin = session; },
    };
    // A signal ends the shell while it waits for a line as well as while a command runs: the read yields to it, and the session is
    // closed by the caller's finally.
    const lines = boundedLines(ctx.io.input(), SHELL_LINE_BYTES);
    for (;;) {
        if (ctx.io.signal.aborted) break;
        const read = await nextLine(lines, ctx.io.signal);
        if (read === null) return EXIT.other;
        if (read.done === true) break;
        const line = read.value;
        let command: string | null = null;
        try {
            if (line === null) usage(`a line of more than ${SHELL_LINE_BYTES} bytes: no command of the shell is that long; it is not read, and the next line is read as its own`);
            const argv = wordsOfLine(line);
            if (argv.length === 0) continue;
            const split = splitArgv(argv);
            command = commandNamed(split.words, split.rest);
            if (split.globals.size > 0) usage(`${[...split.globals.keys()].map((g) => `--${g}`).join(' ')}: the shell's commands take no global flag`);
            status = await runCommand(shell, split);
        } catch (error) {
            if (!isRefusal(error)) throw error;
            status = printRefusal(ctx.io.streams, ctx.format, error, command);
        }
    }
    return status;
}

/**
 * `gb --help`, and `--help` after words that name no one command: every command whose words begin with them, all with none -- the
 * core's, each with its summary, its next step and the session it wants, and the CLI's own as their views --, and the global flags; off
 * the table, as a command's own help, so with no profile and no request.
 */
function helpOf(words: readonly string[], at: readonly number[]) {
    const begins = (command: string) => words.every((word, i) => command.split(' ')[i + 1] === word);
    const commands = CLI_COMMANDS.filter((c) => begins(c.command)).map((c) => {
        const { summary, nextStep } = OPERATIONS[c.operationId as OperationId] as ClientOperation;
        return { command: c.command, session: c.session, summary, nextStep };
    });
    const local = LOCAL_COMMANDS.filter((c) => begins(c.command));
    if (commands.length === 0 && local.length === 0) noCommand(words, at);
    return { commands, localCommands: local, flags: Object.keys(GLOBAL_FLAGS).map((flag) => `--${flag}`) };
}

/**
 * The CLI's own command `words` name -- `gb profile add`, `gb init`, `gb mcp serve`, `gb shell`, or `gb --admin` with no command or under
 * `describe` -- as the view declares it.
 */
function localCommandOf(words: readonly string[], admin: boolean): LocalCommandView | undefined {
    const named = words[0] === 'describe' && words.length === 1 ? (admin ? 'gb --admin' : null)
        : words[0] === 'profile' && words[1] === 'add' ? 'gb profile add'
            : words[0] === 'init' ? 'gb init'
                : words[0] === 'mcp' && words[1] === 'serve' ? 'gb mcp serve'
                    : words[0] === 'shell' ? 'gb shell'
                        : admin && words.length === 0 ? 'gb --admin' : null;
    return named === null ? undefined : LOCAL_COMMANDS.find((c) => c.command === named);
}

/** The command a line names as its help is asked -- `gb memories ingest`, `gb keys revoke --held-by`, the CLI's own --, or null for none. */
function commandNamed(words: readonly string[], rest: readonly string[]): string | null {
    const pattern = commandOf(words, rest);
    if (pattern === null) return localCommandOf(words, false)?.command ?? null;
    return ['gb', ...pattern.words, ...pattern.embedded.map((flag) => `--${flag}`)].join(' ');
}

/**
 * Whether a command line names `gb mcp serve`, read on its raw words as an MCP host's configuration writes them: the word `mcp` and,
 * after it, the word `serve`, whatever stands before, between or after them -- a global flag missing its value, which takes `mcp` for it,
 * one misspelt, a flag the CLI does not know, which ends the words the CLI reads.
 */
export function namesMcpServe(argv: readonly string[]): boolean {
    // A line of another command naming both words as values is taken for it too: its refusal goes to the stderr, its exit status the
    // same.
    const mcp = argv.indexOf('mcp');
    return mcp !== -1 && argv.indexOf('serve', mcp + 1) !== -1;
}

/**
 * The banner where a person reads the CLI: text asked, the stderr a terminal, of the columns it is chosen by, and the line not `gb mcp
 * serve`'s, whose host reads its streams (banner.ts). Never in JSON or NDJSON, which a program reads.
 */
function printBannerOf(io: Io, format: Format, mcpLine: boolean): void {
    const columns = io.terminal?.errColumns ?? null;
    if (format === 'text' && columns !== null && !mcpLine) printBanner(io.streams, bannerOf(columns, unicodeOf(io.env)));
}

/** The CLI, run once: its exit status. */
export async function main(io: Io): Promise<number> {
    let format: Format = 'json';
    const read = readArgv(io.argv);
    // An MCP host reads every line of `gb mcp serve`'s stdout as a message of the protocol: there a refusal -- the command line, the
    // profile, the manifest, --admin, an unexpected exception, before the server runs or ending it -- goes to the stderr, its problem
    // and its line, with the exit status of its class; the stdout is MCP or nothing. The line is known for `gb mcp serve`'s on its raw
    // words (namesMcpServe), not on the words the CLI reads, which a flag before them can take or end; the server runs on the strict
    // reading alone, `mcp serve` the first two words the CLI reads and no word or flag after them (`serving`).
    const mcpLine = namesMcpServe(io.argv);
    const serving = read.words[0] === 'mcp' && read.words[1] === 'serve';
    const refused = (error: GenesysBrainError | Refusal): number => printRefusal(mcpLine ? { out: io.streams.err, err: io.streams.err } : io.streams, format, error,
        commandNamed(read.words, read.rest));
    try {
        if (read.problem !== null) usage(read.problem);
        const { globals, words, rest } = read;
        const given = globals.get('format');
        if (given !== undefined) {
            if (given !== 'json' && given !== 'ndjson' && given !== 'text') usage('--format is json, ndjson or text');
            format = given;
        }
        if (globals.has('version')) {
            printResult(io.streams, format, { name: 'gb', version: CLI_VERSION });
            return EXIT.ok;
        }
        const places = placesOf(io.env);
        const flagged = globals.get('profile');
        const named = typeof flagged === 'string' ? flagged : (io.env.GB_PROFILE ?? null);
        // A command's view is the table's, as `gb describe <command>` prints it: `--help` runs nothing -- the CLI's own commands, which
        // write the user's configuration or a manifest, no more than the core's -- and wants no profile. `gb describe --admin` is the
        // view of `gb --admin`.
        const local = localCommandOf(words, globals.has('admin'));
        if (globals.has('help') || (local !== undefined && words[0] === 'describe' && words.length === 1)) {
            // A help prints for a person where text is asked, or at a terminal where no format is: every other output is JSON unless asked.
            const shown: Format = given === undefined && globals.has('help') && io.terminal?.out === true ? 'text' : format;
            const pattern = local === undefined && words.length > 0 ? commandOf(words, rest) : null;
            const listed = local === undefined && pattern === null ? helpOf(words, read.at.words) : null;
            // What it lists found first: a help refused prints no banner.
            if (globals.has('help')) printBannerOf(io, shown, mcpLine);
            if (listed === null) printHelp(io, shown, local ?? { pattern: pattern!, own: ownFlags(pattern!) });
            else if (shown === 'text') printLines(io.streams, listForPerson(listed.commands, listed.localCommands, columnsOf(io)));
            else printResult(io.streams, shown, listed);
            return EXIT.ok;
        }
        if (words[0] === 'profile' && words[1] === 'add') return profileAdd(io, places, format, tokensFrom(read, 2), globals.has('no-keep'));
        if (words[0] === 'init') return init(io, places, format, tokensFrom(read, 1), named);
        if (words[0] === 'describe' && words.length > 1) return await describe(null, io, words.slice(1), format, ownFlags, rest, read.at.words.slice(1));
        // `gb describe` alone reads the document the core serves and takes no flag of its own: one given is a line the CLI does not read.
        if (words[0] === 'describe' && rest.length > 0) usage('gb describe takes no flag of its own: a command\'s view is gb describe <command>');
        // `gb mcp serve` and `gb shell` take no word or flag of their own: one given -- a global flag misspelt, `--profle work` -- is
        // refused, never ignored into a server or a shell of the default profile.
        const bare = serving ? 'gb mcp serve' : words[0] === 'shell' ? 'gb shell' : null;
        if (bare !== null) {
            const { tokens, at } = tokensFrom(read, serving ? 2 : 1);
            const parsed = parseFlags(tokens, new Map(), at);
            if (parsed.positionals.length > 0) usage(`the argument ${atPlace(parsed.positionalsAt[0]!)}, is one ${bare} does not take`);
        }
        noEmptyKey(io.env);
        const manifest = readManifest(io.cwd, io.streams);
        const { name, profile } = selectProfile(places, named, manifest, typeof flagged === 'string' ? '--profile' : 'GB_PROFILE');
        const ctx: Context = {
            io, format, globals, places, manifest, profileName: name, profile, keychain: systemKeychain(io.platform, profile.keychain ?? null),
            adminKeychain: adminKeychainOf(io.platform, name, profile), admin: null, acting: { person: null, stopped: false }, shell: false,
        };
        if (words[0] === 'describe') return await describe(ctx, io, [], format, ownFlags, [], []);
        if (words[0] === 'mcp' && words[1] === 'serve') {
            if (globals.has('admin')) usage('the local MCP server holds no administrator\'s session');
            // A client a tool call, its anchor, state, certificates and clock read afresh, each file once for the call (callStores); the clients of
            // the server's process share their rereads of the certificates, each taking what one read: a run of forged heads across tool calls
            // costs one fetch (docs/architecture/formats/anchor.md).
            io.serves?.();
            return await serveMcp({
                out: io.streams.out, err: io.streams.err, lines: io.lines, signal: io.signal, version: CLI_VERSION, manifest,
                client: async (operationId, signal) => {
                    const operation = OPERATIONS[operationId] as ClientOperation;
                    return clientOf(ctx, await credentialFor(ctx, operation, signal), { seals: operation.body === 'sealed', call: true });
                },
                key: async (signal) => {
                    // A keychain that failed is no word that there is no key: refused, for the list to be one its host asks for again.
                    const key = await keyCredential(ctx, undefined, signal, 'refused');
                    return key === null ? null : clientOf(ctx, key, { call: true, once: true });
                },
            });
        }
        if (words[0] === 'shell') {
            if (globals.has('admin')) usage('gb shell holds no administrator\'s session: gb --admin with no command opens the administrator\'s shell');
            // The shell's start: its banner, before its first line.
            printBannerOf(io, format, mcpLine);
            return await runShell(ctx);
        }
        if (globals.has('admin')) {
            try {
                if (words.length > 0) return await runCommand(ctx, read);
                // The shell's start: its banner, before its session opens.
                printBannerOf(io, format, mcpLine);
                ctx.admin = await openAdminSession(ctx);
                return await runShell(ctx);
            } finally {
                await closeAdminSession(ctx);
            }
        }
        if (words.length === 0) usage(`a command: ${CLI_COMMANDS.map((c) => c.command).concat(LOCAL_COMMANDS.map((c) => c.command)).join(', ')}`);
        return await runCommand(ctx, read);
    } catch (error) {
        if (isRefusal(error)) return refused(error);
        // A failure of the CLI's own, by what it admits of one alone.
        return refused(failedHere(error));
    }
}
