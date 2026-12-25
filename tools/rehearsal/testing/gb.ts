// The CLI of the installation in memory: a `gb` line read by the CLI's own code -- its words, its flags, its files, its handlers, what it
// prints and its exit status -- over a client of this installation's in the place of the SDK's, and a sign-in that of the person whose file
// the run gives its browser; its two shells; the administrator's session, opened for a command and closed after it; the profiles' items of
// the system's keychain; and the local MCP's server. What a command is answered is said by the world, once, before it is printed.

import { existsSync, readFileSync } from 'node:fs';
import { parseFlags, readArgv, shellWords, splitArgv, tokensFrom, type Split } from '../../../apps/cli/src/args.ts';
import {
    clearReadOf, commandOf, credentialFor, flagsOf, idsHeld, inputsOf, keyHeld, noCommand, outputFor, personOf, reserveDestination, takesAdminSession,
    type CommandLine, type CommandRun, type Context, type Handler, type Io, type Pattern,
} from '../../../apps/cli/src/context.ts';
import { runAccount } from '../../../apps/cli/src/commands/account.ts';
import { edgeToken, logout, rotateKey } from '../../../apps/cli/src/commands/auth.ts';
import { history, remove, send } from '../../../apps/cli/src/commands/chat.ts';
import { runExport, type ExportOver } from '../../../apps/cli/src/commands/export.ts';
import { listIdentities } from '../../../apps/cli/src/commands/identities.ts';
import { adoptKey, createKey } from '../../../apps/cli/src/commands/keys.ts';
import { init, profileAdd } from '../../../apps/cli/src/commands/local.ts';
import { getJob, ingest } from '../../../apps/cli/src/commands/memories.ts';
import { search } from '../../../apps/cli/src/commands/search.ts';
import { TOOL_HANDLERS } from '../../../apps/cli/src/commands/tools.ts';
import { CLI_VERSION, ownFlags, shellIo } from '../../../apps/cli/src/main.ts';
import { serveMcp } from '../../../apps/cli/src/mcp/server.ts';
import { printProjection, printRefusal, printResult } from '../../../apps/cli/src/output.ts';
import { placesOf, readAccountInUse, readManifest, selectProfile } from '../../../apps/cli/src/profile.ts';
import { sessionAccount, type Keychain } from '../../../apps/cli/src/store.ts';
import { GenesysBrainError, exportClientKey, generateClientKey, newNonceSalt, nonceCommitment, refusedHere, type Credential, type GenesysBrain, type Secret } from '../../../packages/sdk/src/index.ts';
import { PERSON_FILE } from '../browser.ts';
import { ChildFailed, type Ran } from '../children.ts';
import { asJson, type Json } from '../contracts.ts';
import { commandNamed, type Installed, type Lines } from '../doors.ts';
import { errorOf, operationOf, type CallOptions } from './client.ts';
import { idTokenOf } from './people.ts';
import type { State } from './state.ts';
import { outcomeOf, toolResult, type Outcome, type World } from './world.ts';

/** How long a command that waits for a job gives its work: past a first stage, so that the CLI's own wait, a real one, is none. */
const JOB_MS = 2_000;

/** The profiles' items in the keychain at `path`, the system's own where it is null. */
export const keychainAt = ({ keychain }: State, path: string | null): Keychain => {
    const item = (account: string): string => `${path ?? ''} ${account}`;
    return {
        async write(account, secret) { keychain[item(account)] = secret; },
        read: async (account) => keychain[item(account)] ?? null,
        async remove(account) {
            const there = item(account) in keychain;
            delete keychain[item(account)];
            return there;
        },
    };
};

type Opened = { readonly bearer: Secret; readonly expiresAt: string; readonly use: 'data' | 'admin'; readonly subject: string };

/** A session of the person whose file the run gives the CLI's browser, bound to `clientKey`, which her ID token is asked for. */
async function signedIn(world: World, ctx: Context, clientKey: Credential['clientKey'], input: Json, options: CallOptions): Promise<Opened> {
    const { username } = JSON.parse(readFileSync(String(ctx.io.env[PERSON_FILE]), 'utf8')) as { readonly username: string };
    const [subject, nonceSalt] = [world.state.people[username] ?? '', newNonceSalt()];
    const providerToken = idTokenOf(subject, await nonceCommitment(clientKey.thumbprint, nonceSalt));
    return { ...(await world.over(null).call('createSession', { providerToken, clientKey, nonceSalt, ...input }, options)) as Omit<Opened, 'subject'>, subject };
}

/** `gb auth login`: the CLI's own but for its browser. */
const loginOver = (world: World): Handler => ({
    flags: { out: { kind: 'value' }, keychain: { kind: 'switch' } },
    async run(ctx, run) {
        const destination = reserveDestination(ctx, run.parsed);
        try {
            const key = await generateClientKey({ extractable: true });
            const { subject, ...created } = await signedIn(world, ctx, key, { use: 'data', ...(run.parsed.flags.get('close-compromise') === true ? { closeCompromise: true } : {}) }, run.options);
            const stored = await destination.store(sessionAccount(ctx.profileName), {
                format: 'gb-credential/1', kind: 'session', bearer: created.bearer.reveal(), clientKey: await exportClientKey(key), use: 'data', person: personOf(ctx.profile.issuer, subject), expiresAt: created.expiresAt,
            });
            printProjection(ctx.io.streams, ctx.format, outputFor(run.pattern.view, run.status()), created, stored);
            return 0;
        } finally {
            destination.release();
        }
    },
});

const handlersOver = (world: World): Readonly<Record<string, Handler>> => ({
    'auth login': loginOver(world), 'auth logout': logout, 'auth rotate-key': rotateKey, 'auth edge-token': edgeToken, 'keys create': createKey, 'keys adopt': adoptKey, 'memories ingest': ingest,
    'identities list': listIdentities, search, 'chat send': send, 'chat history': history, 'chat delete': remove, 'jobs get': getJob, ...TOOL_HANDLERS,
});

type Line = Pick<Split, 'words' | 'rest' | 'at'>;

/** A command's line as the CLI reads it, its read in clear where it asks one. */
function lineOf(ctx: Context, line: Line): CommandLine {
    const read = (pattern: Pattern): CommandLine => {
        const operation = operationOf(pattern.view.operationId);
        const { tokens, at } = tokensFrom(line, pattern.words.length);
        return { pattern, operation, parsed: idsHeld(keyHeld(parseFlags(tokens, flagsOf(operation, ownFlags(pattern)), at))) };
    };
    const asked = read(commandOf(line.words, line.rest) ?? noCommand(line.words, line.at.words));
    const inClear = clearReadOf(ctx, asked);
    return inClear === null ? asked : read(inClear);
}

/** The commands of a line of the CLI's, under its profile, each run as the CLI runs one (apps/cli/src/main.ts, runOperation). */
class Commands {
    readonly #world: World;
    readonly #handlers: Readonly<Record<string, Handler>>;
    constructor(world: World) { [this.#world, this.#handlers] = [world, handlersOver(world)]; }

    async #prepared(ctx: Context, line: CommandLine): Promise<unknown> {
        const handler = this.#handlers[line.pattern.words.join(' ')];
        if (handler !== undefined) return handler.prepare?.(ctx, line);
        return line.pattern.view.operationId === 'getMaskerCertificates' ? undefined : inputsOf(ctx, line.pattern, line.operation, line.parsed);
    }

    async #run(ctx: Context, line: CommandLine, prepared: unknown): Promise<number> {
        const { view, words } = line.pattern;
        if (view.session === 'admin' && ctx.admin === null) {
            throw refusedHere('admin_session_required', 'use_admin_session', "An administrator's session is required", `${view.command} is a write of the administration: it runs under gb --admin alone`);
        }
        const client = this.#world.over(await credentialFor(ctx, line.operation));
        let status = 0;
        const run: CommandRun = { ...line, client: client as unknown as GenesysBrain, status: () => status, options: { signal: ctx.io.signal, answered: (given) => { status = given; } } };
        if (line.parsed.flags.get('wait') === true) this.#world.passed(JOB_MS);
        const handler = this.#handlers[words.join(' ')];
        if (handler !== undefined) return handler.run(ctx, run, prepared);
        const answer = view.operationId === 'getMaskerCertificates' ? await client.certificates(run.options) : await client.call(view.operationId, asJson(prepared), run.options);
        if (outputFor(view, status).kind !== 'empty') printResult(ctx.io.streams, ctx.format, answer);
        return 0;
    }

    async command(ctx: Context, line: Line): Promise<number> {
        const read = lineOf(ctx, line);
        return this.#run(ctx, read, await this.#prepared(ctx, read));
    }

    /** A command under `gb --admin`: its line read and prepared first, then run under a session opened for it, closed whatever came. */
    async administered(ctx: Context, line: Line): Promise<number> {
        const read = lineOf(ctx, line);
        if (!takesAdminSession(read.operation)) return this.#run(ctx, read, await this.#prepared(ctx, read));
        const prepared = await this.#prepared(ctx, read);
        return this.underSession(ctx, () => this.#run(ctx, read, prepared));
    }
    async underSession(ctx: Context, run: () => Promise<number>): Promise<number> {
        const clientKey = await generateClientKey();
        const { bearer } = await signedIn(this.#world, ctx, clientKey, { use: 'admin' }, {});
        const admin: Credential = { kind: 'session', bearer, clientKey, use: 'admin' };
        ctx.admin = admin;
        try {
            return await run();
        } finally {
            ctx.admin = null;
            await this.#world.over(admin).call('deleteCurrentSession', {});
        }
    }
}

/** A command run with what it prints held back, said by the world under its name, then printed as the CLI prints an answer or a refusal: its exit status. */
async function spoken(world: World, { streams }: Io, name: string, run: (held: Io['streams']) => Promise<number> | number): Promise<number> {
    let printed = '';
    const outcome = await Promise.resolve().then(() => run({ ...streams, out: (text) => { printed += text; } })).then((): Outcome => ({ answer: printed === '' ? null : JSON.parse(printed) }), (error: unknown): Outcome => {
        if (!(error instanceof GenesysBrainError)) throw error;
        return { problem: error.toProblem() };
    });
    const said = world.says('cli', name, outcome);
    if ('problem' in said) return printRefusal(streams, 'json', errorOf(said.problem), name);
    if (said.answer !== null) printResult(streams, 'json', said.answer);
    return 0;
}

/** `gb account …` on an installation with no account service: `use` the CLI's own, which asks nothing; `status` and the group as the CLI has them there. */
async function accountOver(ctx: Context, { words, rest, at }: Line): Promise<number> {
    if (words[1] === 'use') return runAccount(ctx, words.slice(1), rest, { words: at.words.slice(1), rest: at.rest });
    if (words[1] !== 'status') throw refusedHere('account_service_none', 'none', 'The installation has no account service', 'the core\'s description names none');
    const inUse = readAccountInUse(ctx.places, ctx.profileName);
    printResult(ctx.io.streams, ctx.format, { service: null, signedIn: false, accounts: null, account: inUse?.account ?? null, project: inUse?.project ?? null });
    return 0;
}

/** What `gb export` asks through: each call of it said by the world under its operation's name, so that a fault of one is in the folder it writes. */
const exportOver = (world: World): ExportOver => (credential) => {
    const client = world.over(credential);
    return { client: { call: (operation, input) => world.told('export', operation, () => client.call(operation, asJson(input))) }, ...world.clock };
};

/** A command of the CLI's, or a shell of them, its line read as the CLI's entry reads one (apps/cli/src/main.ts, main): its exit status. */
async function entered(world: World, io: Io): Promise<number> {
    const line = readArgv(io.argv);
    const { globals, words } = line;
    const place = globals.get('profile');
    const places = placesOf(io.env);
    const named = typeof place === 'string' ? place : null;
    const name = commandNamed(io.argv) ?? (globals.has('version') ? 'gb --version' : 'gb');
    if (globals.has('version')) return spoken(world, io, name, (streams) => { printResult(streams, 'json', { name: 'gb', version: CLI_VERSION }); return 0; });
    if (words[0] === 'profile') return spoken(world, io, name, (streams) => profileAdd({ ...io, streams }, places, 'json', tokensFrom(line, 2)));
    if (words[0] === 'init') return spoken(world, io, name, (streams) => init({ ...io, streams }, places, 'json', tokensFrom(line, 1), named));

    const commands = new Commands(world);
    const manifest = readManifest(io.cwd, io.streams);
    const { name: profileName, profile } = selectProfile(places, named, manifest, '--profile');
    const ctx: Context = { io, format: 'json', globals, places, manifest, profileName, profile, keychain: keychainAt(world.state, profile.keychain ?? null), admin: null, shell: false };
    const one = (of: Line, run: (held: Context, of: Line) => Promise<number>, held = ctx): Promise<number> =>
        spoken(world, io, commandNamed([...of.words, ...of.rest]) ?? 'gb', (streams) => run({ ...held, io: { ...held.io, streams } }, of));
    const shell = async (): Promise<number> => {
        const held: Context = { ...ctx, io: shellIo(io), shell: true };
        let status = 0;
        for (const typed of (await io.stdin()).split('\n').filter((text) => text.trim() !== '')) status = await one(splitArgv(shellWords(typed, new Set())), (of, given) => commands.command(of, given), held);
        const said = world.says('cli', name, { answer: status });
        return 'problem' in said ? 1 : Number(said.answer);
    };
    if (words[0] === 'account') return one(line, accountOver);
    if (words[0] === 'export') return one(line, (held, of) => runExport(held, tokensFrom(of, 1), CLI_VERSION, exportOver(world)));
    if (words[0] === 'shell') return shell();
    if (!globals.has('admin')) return one(line, (held, of) => commands.command(held, of));
    return words.length === 0 ? commands.underSession(ctx, shell) : one(line, (held, of) => commands.administered(held, of));
}

const ioOf = (argv: readonly string[], { env, cwd, stdin = '', signal }: { readonly env: Readonly<Record<string, string>>; readonly cwd: string; readonly stdin?: string; readonly signal?: AbortSignal }, streams: Io['streams']): Io => {
    const none = (): never => { throw new Error('a command of the CLI in memory reads its stdin whole'); };
    return { argv, env, cwd, platform: 'linux', streams, stdin: async () => stdin, read: (path) => readFileSync(path), lines: none, input: none, signal: signal ?? new AbortController().signal };
};

/** A `gb` line as a process runs it: in a working folder that is there, what it printed and its exit status. */
export async function gb(world: World, argv: readonly string[], options: Parameters<Installed['gb']>[1]): Promise<Ran> {
    if (!existsSync(options.cwd)) throw new ChildFailed('gb did not start: ENOENT');
    const written = { stdout: '', stderr: '' };
    const io = ioOf(argv, options, { out: (text) => { written.stdout += text; }, err: (text) => { written.stderr += text; } });
    return { status: await entered(world, io), ...written };
}

/** `gb mcp serve` in a working folder: each message answered by the CLI's own server, a tool's answer said by the world. */
export function mcpServed(world: World, { env, cwd }: Parameters<Installed['mcp']>[0]): Lines {
    const asked = async (line: string): Promise<string> => {
        let answered: (line: string) => void = () => {};
        const answer = new Promise<string>((resolve) => { answered = resolve; });
        const io = ioOf(['mcp', 'serve'], { env, cwd }, { out: (text) => answered(text), err() {} });
        const manifest = readManifest(cwd, io.streams);
        const { name: profileName, profile } = selectProfile(placesOf(env), null, manifest, 'GB_PROFILE');
        const ctx: Context = { io, format: 'json', globals: new Map(), places: placesOf(env), manifest, profileName, profile, keychain: null, admin: null, shell: false };
        const client = async (id: string) => world.over(await credentialFor(ctx, operationOf(id))) as unknown as GenesysBrain;
        await serveMcp({ ...io.streams, signal: io.signal, version: CLI_VERSION, manifest, now: world.clock.now, client, async* lines() { yield line; await answer; } });
        return answer;
    };
    return {
        tell() {}, async close() {},
        async ask(line) {
            const { method, params } = JSON.parse(line) as { readonly method: string; readonly params: Json };
            const answer = JSON.parse(await asked(line)) as Json;
            if (method !== 'tools/call' || answer.result === undefined) return JSON.stringify(answer);
            return JSON.stringify({ ...answer, result: toolResult(world.says('local_mcp', String(params.name), outcomeOf(asJson(answer.result)))) });
        },
    };
}
