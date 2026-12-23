// The doors a customer comes in by, each as a caller uses it: the CLI `gb`, its commands as a shell runs them; the TypeScript SDK; the
// Python SDK, in a child of its own (python.py); the local MCP (`gb mcp serve`); the hosted MCP at the edge, on a token its OAuth flow gives
// a person's approved host (signIns.ts); and the edge's REST plane. What carries them to the installation is given (Installed): a run's are
// processes and requests (installed.ts), a lesson's an installation in memory (testing/), everything here the same for both. An answer
// is taken only where it holds what its operation, its command or its tool declares (contracts.ts), never by a status alone: one that does
// not stops the step that asked it, and neither it nor a refusal of another form counts as the installation's.

import { readFileSync } from 'node:fs';
import { CLI_COMMANDS, LOCAL_COMMANDS, MCP_PROTOCOL_VERSION, importClientKeyPkcs8, knowSecret, type Credential } from '../../packages/sdk/src/index.ts';
import type { IngressKey } from '../../packages/client/src/index.ts';
import { readArgv } from '../../apps/cli/src/args.ts';
import { commandOf } from '../../apps/cli/src/context.ts';
import { SIGN_IN_WAIT_MS } from '../../apps/cli/src/auth/authClient.ts';
import { PERSON_FILE } from './browser.ts';
import type { Ran, Wait } from './children.ts';
import { MCP_VIEW, asJson, isDocumentOf, isEdgeReplyOf, isOutputOf, isRefusalOf, isReplyOf, isResultOf, listOf, texts, type Json } from './contracts.ts';
import type { Halt } from './counting.ts';
import type { Issuer, Person } from './issuer.ts';

/** The six doors. */
export const DOORS = ['cli', 'ts_sdk', 'python_sdk', 'local_mcp', 'hosted_mcp', 'edge_rest'] as const;
export type Door = typeof DOORS[number];

/** A program that answers a line with a line (children.ts, Exchange). */
export type Lines = { tell(line: string): void; ask(line: string, wait: Wait): Promise<string>; close(): Promise<void> };

export type Request = { readonly method?: string; readonly headers?: Readonly<Record<string, string>>; readonly body?: string };
export type Requested = { readonly status: number; readonly headers: Readonly<Record<string, string | string[] | undefined>>; readonly text: string };

/** The failure of a door whose answer is none of those it declares: what it was asked is said, what it answered is not. */
const undeclared = (what: string): Error => new Error(`${what} answered what it does not declare`);

/** The TypeScript SDK's client on a credential, as far as a run calls it. */
export type SdkClient = {
    call(operation: string, input: Json, options: { readonly signal: AbortSignal }): Promise<unknown>;
    certificates(options: { readonly signal: AbortSignal }): Promise<unknown>;
    ingestDocument(input: Json, options: { readonly signal: AbortSignal }): Promise<unknown>;
    /** The masker's current ingress key, of the certificates its anchor verified: what an envelope is sealed to. */
    ingressKey(): Promise<IngressKey>;
};

export type Clock = { now(): number; sleep(ms: number): Promise<void> };

/** What carries a run's doors to an installation. */
export type Installed = {
    /** A `gb` line as a process of its own. */
    gb(argv: readonly string[], options: { readonly env: Readonly<Record<string, string>>; readonly cwd: string; readonly stdin: string } & Wait): Promise<Ran>;
    /** `gb mcp serve` started in a working folder. */
    mcp(options: { readonly env: Readonly<Record<string, string>>; readonly cwd: string }): Lines;
    /** The Python SDK's child, told where the installation is. */
    python(): Lines;
    /** The TypeScript SDK's client on `credential`, none for a caller that holds none. */
    client(credential: Credential | null): SdkClient;
    /** An HTTPS request as a program makes it, its redirect kept, no header but those given; `what` names it in a failure. */
    https(what: string, url: string, request: Request & Wait): Promise<Requested>;
    readonly issuer: Issuer;
    /** A project's audits, as the operator's reader prints them. */
    audits(projectId: string, wait: Wait): Promise<string>;
    /** The system's keychain, as the CLI keeps a profile's session in one. */
    readonly keychain: {
        /** One of the run's own made at `path`, where the system has one whose file a profile names; whether it has. */
        made(path: string, wait: Wait): Promise<boolean>;
        /** The session the CLI keeps there for `profile`, null where it keeps none: in the keychain at `path`, or in the system's own. */
        session(path: string | null, profile: string): Promise<Credential | null>;
        /** That keychain deleted; whether it is gone. */
        gone(path: string, wait: Wait): Promise<boolean>;
    };
    readonly clock: Clock;
};

/** How long an answer is waited for: as long as Node's own fetch, the SDK's, waits for an answer's head. */
export const ANSWER_MS = 300_000;

/** How long a command of the CLI's is: a sign-in, as long as the CLI waits for one, and an answer. */
export const COMMAND_MS = SIGN_IN_WAIT_MS + ANSWER_MS;

/**
 * A reply as its caller read it, an answer's or a refusal's, whole: the call it is of and on what credential -- the file that holds it, the
 * SDK's own, 'host' for the grant of the run's host, or null where the call says none the run may tell --; whether it asked the clear, the
 * names it marked to be shown the model, and the Spaces it named, null for none.
 */
export type Reply = {
    readonly call: string; readonly by: string | Credential | null; readonly clear: boolean; readonly marks: readonly string[]; readonly spaces: readonly string[] | null; readonly held: unknown;
};

/** What an operation's inputs, or a tool's, ask of its reply, in the names of either SDK: the clear, the names they mark, the Spaces they name. */
function askedBy(input: Json): Pick<Reply, 'clear' | 'marks' | 'spaces'> {
    const spaces = [input.spaces, input.spaceId, input.space_id].find((named) => named !== undefined);
    return { clear: asJson(input.consent).mode === 'clear', marks: texts(input.clear).map(String), spaces: spaces === undefined ? null : [spaces].flat().map(String) };
}

/** The same of a line of the CLI's, its flags: the Spaces of `--spaces`, or of `--space`. */
function askedIn(argv: readonly string[]): Pick<Reply, 'clear' | 'marks' | 'spaces'> {
    const valueOf = (flag: string): string | undefined => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
    return {
        clear: argv.includes('--clear') || valueOf('--consent') === 'clear', marks: argv.filter((word, i) => argv[i - 1] === '--clear' && !word.startsWith('--')),
        spaces: (valueOf('--spaces') ?? valueOf('--space'))?.split(',') ?? null,
    };
}

/** What a run reached through its doors: each command of the CLI's, each operation and the doors it came by, each MCP tool by its server. */
export class Reached {
    readonly commands = new Set<string>();
    readonly operations = new Map<string, Set<Door>>();
    /** Each MCP tool called, by its server and its name: "local genesysbrain_search". */
    readonly tools = new Set<string>();
    /** Each reply the step that runs was given, for what no reply may hold (steps/replies.ts). */
    readonly replies: Reply[] = [];
    operation(id: string, door: Door): void {
        const doors = this.operations.get(id) ?? new Set<Door>();
        doors.add(door);
        this.operations.set(id, doors);
    }
    get doors(): ReadonlySet<Door> { return new Set([...this.operations.values()].flatMap((d) => [...d])); }
}

/** The command a line runs, as the CLI reads it and its table declares it, or its own; null for none, and for a line it answers alone. */
export function commandNamed(argv: readonly string[]): string | null {
    const line = readArgv(argv);
    if (line.globals.has('version') || line.globals.has('help')) return null;
    if (line.words.length === 0) return line.globals.has('admin') ? 'gb --admin' : null;
    return commandOf(line.words, line.rest)?.view.command
        // The longest of the CLI's own whose words begin the line: `gb account use` before `gb account`.
        ?? LOCAL_COMMANDS.map((c) => c.command).filter((command) => command.split(' ').slice(1).every((word, i) => line.words[i] === word)).sort((a, b) => b.length - a.length)[0] ?? null;
}

const CLI_OPERATION: ReadonlyMap<string, string> = new Map(CLI_COMMANDS.map((c) => [c.command, c.operationId]));

/** A credentials file the CLI writes (`--out`): its lines, NAME=value, its bearer and its client key secrets the process knows from here. */
export function credentialsFile(path: string): Readonly<Record<string, string>> {
    const held = Object.fromEntries([...readFileSync(path, 'utf8').matchAll(/^([A-Z_]+)=(\S*)$/gm)].map(([, name, value]) => [name, value] as [string, string]));
    for (const name of ['GB_SESSION', 'GB_API_KEY', 'GB_CLIENT_KEY']) knowSecret(String(held[name]));
    return held;
}

/** The SDK's credential of a file the CLI wrote: a key's (GB_API_KEY) or a person's session (GB_SESSION). */
export async function credentialOf(path: string): Promise<Credential> {
    const held = credentialsFile(path);
    const clientKey = await importClientKeyPkcs8(String(held.GB_CLIENT_KEY));
    if (held.GB_API_KEY !== undefined) return { kind: 'apiKey', bearer: held.GB_API_KEY, clientKey };
    if (held.GB_SESSION !== undefined) return { kind: 'session', bearer: held.GB_SESSION, clientKey, use: 'data' };
    throw new Error('a credentials file that holds neither a key nor a session');
}

const parsed = (text: string): unknown => {
    try {
        return JSON.parse(text);
    } catch {
        return null;
    }
};

export type CliRun = { readonly command: string | null; readonly status: number; readonly stdout: string; readonly stderr: string; readonly json: unknown };
export type CliOptions = { readonly as?: Person; readonly credentials?: string; readonly stdin?: string; readonly cwd?: string; readonly ms?: number };

/** The CLI in a home of the run's own, each line a process: its profile, its state and its credentials in files there. */
export class CliDoor {
    readonly #installed: Installed;
    readonly #halt: Halt;
    readonly #reached: Reached;
    readonly #home: string;
    readonly #env: Readonly<Record<string, string>>;
    constructor(installed: Installed, halt: Halt, reached: Reached, home: string, env: Readonly<Record<string, string>>) {
        [this.#installed, this.#halt, this.#reached, this.#home, this.#env] = [installed, halt, reached, home, env];
    }

    env(options: CliOptions = {}): Record<string, string> {
        return { ...this.#env, ...(options.as === undefined ? {} : { [PERSON_FILE]: options.as.file }), ...(options.credentials === undefined ? {} : { GB_CREDENTIALS: options.credentials }) };
    }

    async gb(argv: readonly string[], options: CliOptions = {}): Promise<CliRun> {
        const signal = this.#halt.hold();
        const run = await this.#installed.gb(argv, { env: this.env(options), cwd: options.cwd ?? this.#home, stdin: options.stdin ?? '', ms: options.ms ?? COMMAND_MS, signal });
        const command = commandNamed(argv);
        const json = parsed(run.stdout);
        this.#reached.replies.push({ call: command ?? 'gb', by: options.credentials ?? null, ...askedIn(argv), held: [json ?? run.stdout, run.stderr] });
        if (command !== null && this.#answered(command, argv, run.status, json)) this.#reach(command);
        else if (command !== null && run.status === 0) throw undeclared(command);
        return { command, ...run, json };
    }

    /**
     * A shell run with its commands as its lines, `gb shell` or `gb --admin`: what each printed, in their order. Every command of it prints
     * one line, its answer's or its refusal's: another count is a line lost or one too many, and no pairing.
     */
    async shell(argv: readonly string[], lines: ReadonlyArray<readonly string[]>, options: CliOptions): Promise<{ readonly status: number; readonly answers: ReadonlyArray<{ readonly command: string | null; readonly json: unknown }> }> {
        const run = await this.gb(argv, { ...options, stdin: lines.map((line) => `${line.join(' ')}\n`).join('') });
        const printed = run.stdout.split('\n').filter((line) => line !== '').map(parsed);
        const answers = lines.map((line, i) => ({ command: commandNamed(line), line, json: printed.length === lines.length ? printed[i] : null }));
        for (const { command, line, json } of answers) if (command !== null && this.#answered(command, line, 0, json)) this.#reach(command);
        return { status: run.status, answers: answers.map(({ command, json }) => ({ command, json })) };
    }

    /** Whether the installation answered the line `argv`, of `command`: what it declares it prints, or a refusal its operation declares; a local one, run whole. */
    #answered(command: string, argv: readonly string[], status: number, json: unknown): boolean {
        const operation = CLI_OPERATION.get(command);
        // An installation with no account service refuses the whole of `gb account` before any request, and that is its run there.
        if (operation === undefined) return status === 0 || command === 'gb account' && asJson(json).code === 'account_service_none';
        const printed = argv.includes('--document') ? isDocumentOf(json) : isOutputOf(command, json);
        return status === 0 && printed || isRefusalOf(asJson(json), [operation]);
    }

    #reach(command: string): void {
        this.#reached.commands.add(command);
        const operation = CLI_OPERATION.get(command);
        if (operation !== undefined) this.#reached.operation(operation, 'cli');
    }
}

/** What a call through a door came to: what it returned, or the refusal's problem, its status null where the client refused it itself. */
export type Called = { readonly value: unknown; readonly refused: null } | { readonly value: null; readonly refused: Json };

/** The TypeScript SDK: a client a credential, each call by its operation's name, a refusal read as its problem. */
export class SdkDoor {
    readonly #clients = new Map<Credential | null, SdkClient>();
    readonly #installed: Installed;
    readonly #halt: Halt;
    readonly #reached: Reached;
    constructor(installed: Installed, halt: Halt, reached: Reached) { [this.#installed, this.#halt, this.#reached] = [installed, halt, reached]; }

    #client(credential: Credential | null): SdkClient {
        const held = this.#clients.get(credential) ?? this.#installed.client(credential);
        this.#clients.set(credential, held);
        return held;
    }

    async #called(by: Credential | null, operation: string, input: Json, asked: (signal: AbortSignal) => Promise<unknown>, holds: (value: unknown) => boolean): Promise<Called> {
        const signal = AbortSignal.any([this.#halt.hold(), AbortSignal.timeout(ANSWER_MS)]);
        let called: Called;
        try {
            called = { value: await asked(signal), refused: null };
        } catch (error) {
            const problem = (error as { toProblem?: () => Json }).toProblem?.();
            if (problem === undefined) throw new Error(`the TypeScript SDK's ${operation} failed: ${(error as Error).name}`);
            called = { value: null, refused: problem };
        }
        this.#reached.replies.push({ call: `the TypeScript SDK's ${operation}`, by, ...askedBy(input), held: called.refused ?? called.value });
        if (called.refused === null && !holds(called.value)) throw undeclared(`the TypeScript SDK's ${operation}`);
        if (called.refused === null || isRefusalOf(called.refused, [operation])) this.#reached.operation(operation, 'ts_sdk');
        return called;
    }

    call(credential: Credential | null, operation: string, input: Json): Promise<Called> {
        return this.#called(credential, operation, input, (signal) => this.#client(credential).call(operation, input, { signal }), (value) => isReplyOf(operation, value));
    }

    /** The masker's certificates, as the client's anchor verified them. */
    certificates(credential: Credential | null): Promise<Called> {
        return this.#called(credential, 'getMaskerCertificates', {}, (signal) => this.#client(credential).certificates({ signal }), (value) => isReplyOf('getMaskerCertificates', value));
    }

    /** The masker's ingress key, its certificates read again now: what a caller that seals by itself seals to. */
    async ingressKey(credential: Credential): Promise<IngressKey> {
        const { refused } = await this.certificates(credential);
        if (refused !== null) throw new Error(`the masker's certificates, read again: ${String(refused.code)}`);
        return this.#client(credential).ingressKey();
    }

    /** A document's pages through the SDK's own helper, each page one ingestMemory. */
    ingestDocument(credential: Credential, input: Json): Promise<Called> {
        return this.#called(credential, 'ingestMemory', input, (signal) => this.#client(credential).ingestDocument(input, { signal }), isDocumentOf);
    }
}

/** The Python SDK in a child of its own: each call a line (its operation, its inputs, its credential's file's members), its answer a line. */
export class PythonDoor {
    readonly #lines: Lines;
    readonly #halt: Halt;
    readonly #reached: Reached;
    #id = 0;
    constructor(installed: Installed, halt: Halt, reached: Reached) { [this.#lines, this.#halt, this.#reached] = [installed.python(), halt, reached]; }

    async call(credentialFile: string, operation: string, input: Json): Promise<Called> {
        const signal = this.#halt.hold();
        const held = credentialsFile(credentialFile);
        const credential = held.GB_API_KEY !== undefined
            ? { kind: 'apiKey', bearer: held.GB_API_KEY, clientKey: held.GB_CLIENT_KEY } : { kind: 'session', bearer: held.GB_SESSION, clientKey: held.GB_CLIENT_KEY, use: 'data' };
        this.#id += 1;
        const out = asJson(parsed(await this.#lines.ask(JSON.stringify({ id: this.#id, op: operation, inputs: input, credential }), { ms: ANSWER_MS, signal })));
        if (out.id !== this.#id) throw new Error('the Python door answered another call');
        if (out.failed !== undefined) throw new Error(`the Python SDK's ${operation} failed: ${String(out.failed)}`);
        const called: Called = out.refused !== undefined ? { value: null, refused: asJson(out.refused) } : { value: out.value, refused: null };
        this.#reached.replies.push({ call: `the Python SDK's ${operation}`, by: credentialFile, ...askedBy(input), held: called.refused ?? called.value });
        const [reached, holds] = operation === 'ingest_document' ? ['ingestMemory', isDocumentOf(called.value, 'job_id')] : [operation, isReplyOf(operation, called.value)];
        if (called.refused === null && !holds) throw undeclared(`the Python SDK's ${operation}`);
        if (called.refused === null || isRefusalOf(called.refused, [reached])) this.#reached.operation(reached, 'python_sdk');
        return called;
    }

    close(): Promise<void> { return this.#lines.close(); }
}

const MCP_META = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

/** A call as JSON-RPC writes it to an MCP server. */
const rpcOf = (id: number, method: string, params: Json): string => JSON.stringify({ jsonrpc: '2.0', id, method, params: { _meta: MCP_META, ...params } });

/**
 * An MCP server's answer to the call `id`, as a client reads it: its result, or its error as a refusal, its data's problem with it; a
 * problem in no message's form, as the edge refuses a credential; an answer of another call, or of none of these forms, is none.
 */
export function answerOf(id: number, body: unknown, status: number | null = null): { readonly result: Json | null; readonly refused: Json | null } {
    const message = asJson(body);
    const error = asJson(message.error);
    if (message.jsonrpc === undefined && message.status === status && typeof message.code === 'string') return { result: null, refused: message };
    if (message.jsonrpc !== '2.0' || message.id !== id || (message.result === undefined) === (message.error === undefined)) return { result: null, refused: { code: 'no_answer', status } };
    if (message.error !== undefined) return { result: null, refused: { code: `jsonrpc_${String(error.code)}`, status, ...asJson(error.data) } };
    return { result: asJson(message.result), refused: null };
}

/** A tool call's result as an MCP client reads it: its structured reply, or its refusal's problem where it is an error. */
export function toolCalled(answer: ReturnType<typeof answerOf>): Called {
    if (answer.result === null) return { value: null, refused: answer.refused ?? { code: 'no_answer' } };
    if (answer.result.isError === true) return { value: null, refused: { code: 'unreadable', ...asJson(parsed(String(listOf(answer.result.content)[0]?.text))) } };
    return { value: answer.result.structuredContent ?? null, refused: null };
}

/** The tool `name` of `server` as `called` answered it: what it declares, reached with its operations, as by a refusal the installation gives it. */
function toolAnswered(reached: Reached, server: 'local' | 'hosted', by: string, name: string, args: Json, called: Called): Called {
    reached.replies.push({ call: `the ${server} MCP's ${name}`, by, ...askedBy(args), held: called.refused ?? called.value });
    const operations = MCP_VIEW.filter((t) => t.name === name && t.server === server).flatMap((t) => t.operations.map((o) => o.operationId));
    if (called.refused === null && !isResultOf(name, server, called.value)) throw undeclared(`the ${server} MCP's ${name}`);
    if (called.refused === null || operations.length > 0 && isRefusalOf(called.refused, operations, server === 'local')) {
        reached.tools.add(`${server} ${name}`);
        for (const id of operations) reached.operation(id, server === 'local' ? 'local_mcp' : 'hosted_mcp');
    }
    return called;
}

/** The local MCP, `gb mcp serve` in a working folder `gb init` made, on a credential's file. */
export class LocalMcpDoor {
    readonly #lines: Lines;
    readonly #halt: Halt;
    readonly #reached: Reached;
    readonly #by: string;
    #id = 0;
    constructor(installed: Installed, halt: Halt, reached: Reached, env: Readonly<Record<string, string>>, workdir: string) {
        [this.#lines, this.#halt, this.#reached, this.#by] = [installed.mcp({ env, cwd: workdir }), halt, reached, String(env.GB_CREDENTIALS)];
    }

    async rpc(method: string, params: Json): Promise<ReturnType<typeof answerOf>> {
        const signal = this.#halt.hold();
        this.#id += 1;
        return answerOf(this.#id, parsed(await this.#lines.ask(rpcOf(this.#id, method, params), { ms: ANSWER_MS, signal })));
    }

    async tool(name: string, args: Json): Promise<Called> {
        const called = toolAnswered(this.#reached, 'local', this.#by, name, args, toolCalled(await this.rpc('tools/call', { name, arguments: args })));
        if (this.#reached.tools.has(`local ${name}`)) this.#reached.commands.add('gb mcp serve');
        return called;
    }

    close(): Promise<void> { return this.#lines.close(); }
}

/** How often a call at the edge, which no client of ours asks again by itself, is asked at the most; and how long one waits whose refusal says no wait. */
const ASKED_MOST = 3;
const AGAIN_MS = 1_000;

/** How long an answer says to wait before the same is asked again. */
const afterOf = ({ headers }: Requested): number => (/^\d{1,2}$/.test(String(headers['retry-after'])) ? Number(headers['retry-after']) * 1000 : AGAIN_MS);

/** A call at the edge asked again, after its wait, while it is refused for the moment alone, as a client asks one: a write only where its refusal says that nothing was written. */
async function askedAgain<T extends { readonly refused: Json | null }>({ clock }: Installed, writes: boolean, ask: () => Promise<{ readonly answer: T; readonly after: number }>): Promise<T> {
    for (let asked = 1; ; asked += 1) {
        const { answer, after } = await ask();
        const { retryable, code } = asJson(answer.refused);
        if (retryable !== true || asked === ASKED_MOST || (writes && code !== 'masker_unavailable')) return answer;
        await clock.sleep(after);
    }
}

/** An MCP host's grant at the core's authorization server: the edge's resource, the token it calls with, when that ends, and what renews it, once, where. */
export type HostToken = { readonly resource: string; readonly token: string; readonly endsAt: number; readonly refresh: string; readonly endpoint: string };

/** The hosted MCP on a host's token, the one that holds when it calls: JSON-RPC over the edge's TLS, each request with the headers the protocol's revision asks. */
export class HostedMcpDoor {
    #id = 0;
    readonly #installed: Installed;
    readonly #halt: Halt;
    readonly #reached: Reached;
    readonly #token: () => Promise<HostToken>;
    constructor(installed: Installed, halt: Halt, reached: Reached, token: () => Promise<HostToken>) { [this.#installed, this.#halt, this.#reached, this.#token] = [installed, halt, reached, token]; }

    /** A call as a host makes it, once: its answer, the status the edge gave it, and how long it says to wait. */
    async #sent(method: string, params: Json, name?: string): Promise<{ readonly answer: ReturnType<typeof answerOf> & { readonly status: number }; readonly after: number }> {
        const { resource, token } = await this.#token();
        const signal = this.#halt.hold();
        this.#id += 1;
        const answer = await this.#installed.https(`the hosted MCP's ${method}`, resource, {
            method: 'POST', ms: ANSWER_MS, signal, body: rpcOf(this.#id, method, params),
            headers: {
                authorization: `Bearer ${token}`, 'content-type': 'application/json', 'mcp-protocol-version': MCP_PROTOCOL_VERSION, 'mcp-method': method,
                ...(name === undefined ? {} : { 'mcp-name': name }),
            },
        });
        return { answer: { ...answerOf(this.#id, parsed(answer.text), answer.status), status: answer.status }, after: afterOf(answer) };
    }

    rpc(method: string, params: Json): Promise<ReturnType<typeof answerOf> & { readonly status: number }> { return askedAgain(this.#installed, false, () => this.#sent(method, params)); }

    tool(name: string, args: Json): Promise<Called> {
        const writes = MCP_VIEW.some((t) => t.name === name && t.server === 'hosted' && !t.annotations.readOnlyHint);
        return askedAgain(this.#installed, writes, async () => {
            const { answer, after } = await this.#sent('tools/call', { name, arguments: args }, name);
            return { answer: toolAnswered(this.#reached, 'hosted', 'host', name, args, toolCalled(answer)), after };
        });
    }
}

/** Plain requests: the edge's REST plane on a token of it, and what a client never sends, a request with no proof or the wrong credential. */
export class RestDoor {
    readonly #installed: Installed;
    readonly #halt: Halt;
    readonly #reached: Reached;
    constructor(installed: Installed, halt: Halt, reached: Reached) { [this.#installed, this.#halt, this.#reached] = [installed, halt, reached]; }

    /** A request, its body as JSON where it is one: `operation` the edge's it calls, or null for one whose refusal is the point, asked once. */
    async ask(what: string, url: string, operation: string | null, request: Request = {}): Promise<Called & { readonly status: number }> {
        const once = async () => {
            const answer = await this.#installed.https(what, url, { ...request, ms: ANSWER_MS, signal: this.#halt.hold() });
            return { answer: this.#answered(what, operation, answer), after: afterOf(answer) };
        };
        return operation === null ? (await once()).answer : askedAgain(this.#installed, false, once);
    }

    #answered(what: string, operation: string | null, answer: Requested): Called & { readonly status: number } {
        const { status } = answer;
        const body = parsed(answer.text);
        this.#reached.replies.push({ call: what, by: null, ...askedBy({}), held: body ?? answer.text });
        // A problem says its answer's own status, or it is none.
        if (status !== 200 && status !== 202) return { value: null, refused: asJson(body).status === status ? asJson(body) : { code: 'unreadable', status }, status };
        if (operation !== null) {
            if (!isEdgeReplyOf(operation, body)) throw undeclared(what);
            this.#reached.operation(operation, 'edge_rest');
        }
        return { value: body, refused: null, status };
    }
}
