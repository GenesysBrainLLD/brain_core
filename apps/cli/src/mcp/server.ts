// The local MCP server, `gb mcp serve`: the CLI as an MCP server on stdio, of both the protocol's eras (packages/surface/src/mcp.ts) -- revision
// 2026-07-28, stateless, each request carrying its version and the client's capabilities in its `_meta`; and the older ones, for the life of
// the process once a host opened with `initialize` --, the revision choosing how a message is read and how its answer is dressed, and nothing
// else. Its tools are the MCP view's over the operations the core serves (packages/surface/emitted/mcp.json, through the generated table),
// their definitions the view's byte for byte; its list holds those its caller may call, a key asked of the core once a list and never at a call.
// A call runs its operation through the SDK with the data plane's credential, sealed as the CLI seals; the project and the Spaces it names
// none of are the working folder's manifest's; its key and a write's memory id are minted here, never the model's, and kept for its
// arguments (mintedFor). STDOUT CARRIES MCP ALONE, one JSON-RPC message a line, as the CLI writes its JSON: no secret, the controls
// escaped. A protocol's error is a JSON-RPC error, its next step in its data; a tool's -- an input outside its schema, a refusal of the
// core's -- is the tool's result with `isError`, its problem's code, action and next step in its text, so that the model corrects itself.
// AN ID IS ANSWERED AS IT WAS SENT (packages/surface/src/mcp.ts, idWritten): a number's own text, read off the line and written back verbatim,
// and a cancellation names its request by that text; a number JSON reads as no finite one is no id a request carries, refused with none.

import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { MCP_WRITING, newMemoryId } from '../../../../packages/masker-wire/src/index.ts';
import { NOTHING_WRITTEN } from '../../../../packages/surface/src/actions.ts';
import { resolverOf, sortedJson, validate, type Json } from '../../../../packages/surface/src/jsonSchema.ts';
import {
    MCP_CAPABILITIES, MCP_REVISION, MCP_REVISIONS, idWritten, initialized, namesRevision, readMessage, revisionCarried, todaysResult, type McpRead,
} from '../../../../packages/surface/src/mcp.ts';
import {
    FAILED_AT_A_TOOL, INTERNAL_AT_A_TOOL, LOOK_FOR_A_WRITE, MCP_REFUSALS, PROBLEMS, againWhen, doorSteps, earlierJobStep, toolArgumentsStep, versionRequested,
    type McpRefusal,
} from '../../../../packages/surface/src/problems.ts';
import {
    CLIENT_STEPS, GenesysBrainError, MCP_KEEPS_SECONDS, MCP_TOOLS, OPERATIONS, refusedHere, type ClientOperation, type GenesysBrain, type McpToolView, type OperationId,
} from '../../../../packages/sdk/src/index.ts';
import { wentTo } from '../done.ts';
import { nextLine } from '../nextLine.ts';
import { failureOf, failureSaid, heldToPrintedDepth, jsonText, printDiagnostic, printStepOf, printedProblem, stepOf, stepSaid } from '../output.ts';
import { withManifest, type Manifest } from '../profile.ts';

/** What the server runs with: the CLI's streams and stdin's lines, a signal, and a client for an operation's call. */
export type McpHost = {
    readonly out: (text: string) => void;
    readonly err: (text: string) => void;
    readonly lines: () => AsyncIterable<string>;
    readonly signal: AbortSignal;
    /** The SDK's client for `operationId`, with the credential the CLI calls it with: `signal` ends what reads it. */
    readonly client: (operationId: OperationId, signal: AbortSignal) => Promise<GenesysBrain>;
    /**
     * The SDK's client with the key a call is made with, one that retries nothing, as under --no-retry; null where there is none, a call then a
     * person's: no session is looked for. Refused where a keychain that may hold one failed. `signal` ends what reads the key. Absent, as in a
     * suite's host, no key.
     */
    readonly key?: (signal: AbortSignal) => Promise<GenesysBrain | null>;
    /** The working folder's manifest, whose project and Spaces a call that names none takes, as the CLI's commands do. */
    readonly manifest?: Manifest | null;
    /** Epoch milliseconds, which the minted ids are kept by: `Date.now` unless given. */
    readonly now?: () => number;
    /** A signal that aborts `ms` milliseconds on, which a list's wait for its caller and the server's end are bound by: `AbortSignal.timeout` unless given. */
    readonly endsIn?: (ms: number) => AbortSignal;
    readonly version: string;
};

/** JSON-RPC's codes, and MCP's (basic/index; schema). */
export const RPC = Object.freeze({
    parseError: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internalError: -32603,
    unsupportedProtocolVersion: -32022,
});

/** How long a host may keep the server's description, the same for everyone: the life of the process, which the binary fixes. */
const DESCRIPTION_KEPT = Object.freeze({ ttlMs: 3_600_000, cacheScope: 'public' });

/**
 * How long a host may keep a list of tools, one caller's: minutes, since another command may put another credential in the profile meanwhile;
 * and no time at all for one made without knowing its caller, which it may ask again at once.
 */
const LIST_KEPT = Object.freeze({ ttlMs: 300_000, cacheScope: 'private' });
const LIST_UNKEPT = Object.freeze({ ttlMs: 0, cacheScope: 'private' });

/**
 * The most a list waits for what its caller may call: past what a core within reach takes to answer one read, a first connection's handshakes
 * among it, and well within the few seconds a host gives a request, past which it would have no list at all.
 */
export const CALLER_WAIT_MS = 2_000;

/**
 * The most the calls that may write are waited for once the server ends: past what a core within reach takes to admit a write, its text masked
 * first, and a second short of the four that the hosts of the protocol's own SDKs leave a server, two between closing its input and a SIGTERM and
 * two to a SIGKILL. So an answer that comes reaches its host, and one that does not is said.
 */
export const LAST_WRITES_MS = 3_000;

/** Why a request in flight is aborted where its host gave it up, which is answered nothing; what only reads, given up as the server ends, is aborted with no reason. */
const CANCELLED = Symbol('cancelled');
/** Why a call that may write is aborted where the server ends before its answer comes, which it is answered. */
const ENDED = Symbol('ended');

type Message = { readonly jsonrpc?: unknown; readonly id?: unknown; readonly method?: unknown; readonly params?: unknown };

/** A tool as `tools/list` lists it: the view's definition, its name, description, schemas and annotations. */
export function toolDefinition(tool: McpToolView): Readonly<Record<string, unknown>> {
    return { name: tool.name, description: tool.description, inputSchema: tool.inputSchema, outputSchema: tool.outputSchema, annotations: tool.annotations };
}

/** A refusal of the protocol a request's handling makes: JSON-RPC's code, the refusal and its next step, and what its data adds. */
type Refusal = { readonly code: number; readonly refusal: McpRefusal; readonly data?: Readonly<Record<string, unknown>> };

/** A refusal thrown from inside a request's handling, answered as the protocol's error it carries. */
class Refused extends Error {
    readonly answer: Refusal;

    constructor(answer: Refusal) {
        super(answer.refusal.message);
        this.answer = answer;
    }
}

/** Why a request's `_meta` does not carry what a request of 2026-07-28 must, or null. */
function metaProblem(params: unknown): Refusal | null {
    const version = revisionCarried(params);
    if (version === null) return { code: RPC.invalidParams, refusal: MCP_REFUSALS.meta, data: { supported: MCP_REVISIONS } };
    if (version !== MCP_REVISION) return { code: RPC.unsupportedProtocolVersion, refusal: MCP_REFUSALS.version, data: { supported: MCP_REVISIONS, requested: versionRequested(version) } };
    return null;
}

/** The ids of a call, kept for its arguments; and in `open` how many of the calls made under them may have written: under way, or ended with no word that nothing was. */
type KeptIds = { readonly ids: Readonly<Record<string, string>>; readonly until: number; open: number };

/**
 * The ids a call's operation mints -- its key, a UUIDv4, and a write's memory id -- made here for the call's arguments and kept for them
 * MCP_KEEPS_SECONDS, the two together: the same call asked again within them, its answer lost, finds its operation; other arguments, or
 * past them, other ids. The arguments are kept as a MAC under a secret of the process, never as they were written.
 */
export function mintedFor(now: () => number): (tool: string, operation: ClientOperation, input: Readonly<Record<string, unknown>>) => KeptIds {
    const secret = randomBytes(32);
    const kept = new Map<string, KeptIds>();
    return (tool, operation, input) => {
        const at = now();
        // Kept in the order they were minted, each for as long: the first still live ends the sweep.
        for (const [call, entry] of kept) {
            if (entry.until > at) break;
            kept.delete(call);
        }
        const minted = operation.inputs.filter((declared) => declared.minted && declared.in !== 'reply');
        if (minted.length === 0) return { ids: {}, until: at, open: 0 };
        // An argument left out is its declared default: two calls the operation reads as one, `publishToSpace` false and none, are one call.
        const read = operation.inputs.filter((declared) => !declared.minted).map((declared) => input[declared.name] ?? (declared.schema as { readonly default?: Json }).default ?? null);
        // Its objects' keys sorted at every depth, arrays as they are: two calls of one content are one, whatever order a host wrote it in.
        const call = createHmac('sha256', secret).update(sortedJson([tool, ...read] as Json[])).digest('hex');
        const held = kept.get(call);
        if (held !== undefined) return held;
        const ids = Object.fromEntries(minted.map((declared) => [declared.name, declared.in === 'header' ? randomUUID() : newMemoryId()]));
        const entry = { ids, until: at + MCP_KEEPS_SECONDS * 1000, open: 0 };
        kept.set(call, entry);
        return entry;
    };
}

/**
 * The tools the server's caller may call: a key's by its operations, as the core answers of it (`gb auth status`; McpToolView, keyOperation:
 * what the core refuses a key by); every one where no key calls, since a person may call each, asked of nobody. Asked with no retry, whose
 * pause would hold the list and the process past its end. Null where that cannot be known -- a key that does not read, a keychain that fails, a
 * core away or busy, no answer in CALLER_WAIT_MS, the list given up meanwhile --, whatever stopped it: a list fails for none of them.
 */
async function toolsOfCaller(host: McpHost, signal: AbortSignal): Promise<readonly McpToolView[] | null> {
    const bound = AbortSignal.any([signal, (host.endsIn ?? AbortSignal.timeout)(CALLER_WAIT_MS)]);
    const ended = new Promise<null>((resolve) => { bound.addEventListener('abort', () => resolve(null), { once: true }); });
    const key = host.key?.(bound) ?? Promise.resolve(null);
    const asked = async () => {
        const client = await key;
        if (client === null) return MCP_TOOLS;
        const { operations } = await client.call('getCurrentCredential', {}, { signal: bound });
        return operations === undefined ? null : MCP_TOOLS.filter(({ keyOperation }) => keyOperation === null || operations.some((operation) => operation === keyOperation));
    };
    const tools = await Promise.race([asked().catch(() => null), ended]);
    // What reads the key ends with the bound, a keychain's tool that waits on a person among it, and its end is waited for: none outlives its
    // list, nor the process.
    await key.catch(() => null);
    return tools;
}

/** How long a call's ids are kept for its arguments (mintedFor), as its step says it. */
const KEPT = `${MCP_KEEPS_SECONDS / 60} minutes`;

/** What the SDK says of a write that one of its tries may have made, in its refusal's step, or nothing: its words, which end the step, and never this server's. */
const writtenSaid = ({ nextStep }: GenesysBrainError): string | undefined => [CLIENT_STEPS.written_under, CLIENT_STEPS.perhaps_written].find((said) => nextStep?.includes(said) === true);
/** Whether the SDK says of a write that it was not made, none of its tries sent: at a sentence's start or inside one. */
const unsent = ({ nextStep }: GenesysBrainError): boolean => nextStep?.includes(CLIENT_STEPS.not_written.slice(1)) === true;
/** Whether a refusal says of its call that nothing was written: none of its tries was sent, or the core refused it before it wrote, and the SDK says of none of them that it may have. */
const wroteNothing = (error: GenesysBrainError): boolean => unsent(error) || (NOTHING_WRITTEN.has(error.code) && writtenSaid(error) === undefined);

/**
 * THE STEP OF A REFUSED CALL in this server's own words, where the tables' names what its tools take none of: an Idempotency-Key and an id,
 * which it mints and keeps for a call's arguments (mintedFor), so that a write is said by its arguments, its time and the server's own run;
 * the masker's certificates and a client to make anew, which it reads and makes at each call, its anchor's file read then; and Retry-After,
 * which no refusal of its client carries. `unwritten` where nothing was, by the call or by the same one before it: it is called again, however
 * long after. None where its code's step is its own.
 */
function calledAgain(tool: string, reads: boolean, unwritten: boolean, error: GenesysBrainError): string | undefined {
    const { code, action, problem } = error;
    const written = writtenSaid(error);
    const read = `Call ${tool} again`;
    const same = `the same call within ${KEPT} of the first, with the same arguments and while this server goes on running, is the same write. `
        + `Any other is another write: where you may not search, stop and tell your person; where you may, ${LOOK_FOR_A_WRITE}.`;
    // A write may have been made where the SDK says so, of an answer it refused or of a try that had none, and where the core failed inside.
    const perhaps = !reads && !unsent(error) && (code === 'internal' || written !== undefined || (code === 'unavailable' && problem === null));
    const steps: Readonly<Record<string, string>> = {
        ...doorSteps({ read, written: '', anew: `put it in the place of the one this server's profile names, then call ${tool} again` }),
        unavailable: `${read} in a minute.`,
        reply_signature_invalid: `${read}; if it persists, report it with the requestId: the signature of the rendering does not verify.`,
        reply_signing_key_unknown: `${read}, a minute later where it is refused still: the rendering is signed by a key no certificate the client verified names.`,
        anchor_malformed: `${read}; if it persists, report it to the operator: the masker's certificates are malformed, and nothing is sealed to a key they do not certify.`,
        anchor_signature_invalid: `${read}; if it persists, report it to the operator: the signature of the masker's certificates does not verify, and is never trusted.`,
        anchor_expired: `Set this machine's clock right, or ask the operator to renew the masker's certificates, then call ${tool} again.`,
    };
    const own = (): string | undefined => {
        // A refusal the client made alone, as the SDK says its own table's (stepOfCode): never a peer's problem of that name.
        if (problem === null && Object.hasOwn(steps, code)) return steps[code];
        if (code === 'internal') return INTERNAL_AT_A_TOOL;
        if (code === 'ingress_key_rotated') return `${read}: the masker's key changed meanwhile, and the call is then sealed to its current one.`;
        if (code === 'idempotency_key_reused' && !perhaps) return `${read} once ${KEPT} have passed since the first call with these arguments: it is then another write.`;
        if (action !== 'retry') return undefined;
        const when = againWhen(code, 'a minute');
        return unwritten ? `Nothing was written: call ${tool} again ${when}.` : `${read} ${when}${reads || perhaps ? '.' : `: ${same}`}`;
    };
    if (!perhaps) return own();
    // First its cause's own step, this server's or the one the SDK says before that of the write, where it says one.
    const first = own() ?? (written === undefined ? stepSaid(error) : stepSaid(error)?.split(written, 1)[0]?.trimEnd()) ?? '';
    return `${first}${first === '' ? '' : ' '}The write may have been made: ${same}`;
}

/**
 * What a call that may write is answered where the server ends before its answer comes. The ids it was sent under end with the server
 * (mintedFor), so that the same call asked of another is another write: whether this one was made is looked for first, unless no client was
 * made to send it.
 */
const cutShort = (tool: string, sent: boolean): GenesysBrainError => refusedHere('interrupted', 'none', 'The server ended before the call\'s answer came', undefined, {
    nextStep: sent ? `The write may have been made: where you may not search, stop and tell your person; where you may, ${LOOK_FOR_A_WRITE}.`
        : `Nothing was written: call ${tool} again once the server runs.`,
});

/** Whether a request may write: a call of a tool whose operation does more than read. */
const mayWrite = (method: string, params: unknown): boolean => {
    const tool = method === 'tools/call' ? MCP_TOOLS.find(({ name }) => name === (params as { readonly name?: unknown } | null | undefined)?.name) : undefined;
    return tool !== undefined && !OPERATIONS[tool.operationId as OperationId].safe;
};

/** A tool's call, to its result: the structured answer and its text, or the refusal with isError. */
async function callTool(host: McpHost, mint: ReturnType<typeof mintedFor>, params: Readonly<Record<string, unknown>>, signal: AbortSignal): Promise<Readonly<Record<string, unknown>>> {
    const tool = MCP_TOOLS.find((t) => t.name === params.name);
    // A tool this server does not hold named by its place, params.name, never as written: the host's text, a model's among it.
    if (tool === undefined) throw new Refused({ code: RPC.invalidParams, refusal: MCP_REFUSALS.tool });
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    const operation = OPERATIONS[tool.operationId as OperationId];
    // A refusal as the CLI prints it (output.ts, printRefusal), with the next step of its cause beside it: arguments that do not hold the
    // tool's to give again by its input schema, a call to make again in this server's words, any other the one the SDK gives it, the core's among them.
    const refused = (error: GenesysBrainError, unwritten = false) => {
        const step = calledAgain(tool.name, operation.safe, unwritten, error) ?? stepOf(error, toolArgumentsStep(tool.name));
        // What the SDK sent a write under is this server's to keep (mintedFor), and no argument of its tools'.
        const { write: _, ...printed } = printedProblem(error);
        const problem = { ...printed, ...(step === null ? {} : { nextStep: step }) };
        return { isError: true, content: [{ type: 'text', text: jsonText(problem) }] };
    };
    const errors = validate(args as Json, tool.inputSchema as Json, resolverOf(tool.inputSchema as Json), '$', 0, false);
    if (errors.length > 0) return refused(refusedHere('invalid_request', 'fix_request', 'The tool\'s arguments do not hold its input schema', errors.slice(0, 3).join('; ')));
    // The tool's input is the operation's: a search's consent goes into its envelope; an ingest's is masked always, as its envelope says. The
    // project and the Spaces a call names none of are the manifest's, as a command takes them after its flags.
    const input: Record<string, unknown> = {};
    for (const declared of operation.inputs) if (args[declared.name] !== undefined) input[declared.name] = args[declared.name];
    withManifest(host.manifest ?? null, (name) => operation.inputs.some((declared) => declared.name === name), input);
    // A write's door's own defaults, before the ids are minted, so that a call that spells them out is the same call as one that leaves them out.
    if (tool.operationId === 'ingestMemory') for (const [name, value] of Object.entries(MCP_WRITING)) input[name] ??= value;
    const kept = mint(tool.name, operation as ClientOperation, input);
    Object.assign(input, kept.ids);
    kept.open += 1;
    let client: GenesysBrain | null = null;
    try {
        client = await host.client(tool.operationId as OperationId, signal);
        const answer = await client.call(tool.operationId as OperationId, input as never, { signal });
        heldToPrintedDepth(answer);
        // Its text as the CLI writes its JSON, and its structured content written so by the message that carries it; after them, of a write
        // whose Space the manifest chose among several, which it went to: its host shows the agent a result, and not this server's stderr.
        const went = wentTo(host.manifest ?? null, operation as ClientOperation, args.spaceId !== undefined, 'spaceId');
        // A write answered with the job of the same call made before it, and not of a try of its own, says in its text what to do once that job has ended.
        const { repeated, state } = answer as { readonly repeated?: unknown; readonly state?: unknown };
        const step = tool.operationId === 'ingestMemory' && kept.open > 1 && repeated === true ? earlierJobStep(String(state), MCP_KEEPS_SECONDS / 60) : undefined;
        const text = jsonText(step === undefined ? answer : { ...answer as object, nextStep: step });
        return { content: [text, ...(went === null ? [] : [went])].map((said) => ({ type: 'text', text: said })), structuredContent: answer };
    } catch (error) {
        if (signal.reason === ENDED) return refused(cutShort(tool.name, client !== null));
        if (!(error instanceof GenesysBrainError)) throw error;
        // Nothing was written where no client was made to send it, or by the refusal's own word.
        if (client === null || wroteNothing(error)) kept.open -= 1;
        return refused(error, !operation.safe && kept.open === 0);
    }
}

/** The server, until its stdin closes or its signal ends it, its host's input left open or not, and the calls that may write have been answered: 0. */
export async function serveMcp(host: McpHost): Promise<number> {
    const mint = mintedFor(host.now ?? Date.now);
    const serverInfo = { name: 'genesysbrain', version: host.version };
    // Whether a host opened with an `initialize`: from then on a message whose _meta names no revision is an older one's.
    let opened = false;
    const inFlight = new Map<string, { readonly controller: AbortController; readonly writes: boolean }>();
    const pending = new Set<Promise<void>>();
    // Every message as the CLI writes its JSON: no secret the process knows in it, the controls JSON leaves raw as escapes.
    const send = (message: Readonly<Record<string, unknown>>) => host.out(`${jsonText({ jsonrpc: '2.0', ...message })}\n`);
    // An error names the request's id when it read one a request may carry, as the host wrote it, and no id otherwise: MCP's error
    // response has a RequestId, a string or a number, or none (schema, JSONRPCErrorResponse) -- never base JSON-RPC's null, which a
    // host reading MCP's messages by that schema refuses as no message at all, and which JSON writes for a number that is not finite.
    const fail = (id: unknown, { code, refusal, data }: Refusal) => send({
        ...(id === undefined ? {} : { id }), error: { code, message: refusal.message, data: { ...data, nextStep: refusal.nextStep } },
    });

    const handle = async (read: McpRead): Promise<void> => {
        const message = read.message as Message;
        const { id, method, params } = message;
        // The request's id as the host wrote it, where it is one a request may carry; undefined where it is not.
        const own = idWritten(read, 'id');
        // A response -- a result or an error, no method -- is no request: stdio's client writes none to its server (MCP 2026-07-28,
        // basic/transports/stdio), and none is answered. Every message is JSON-RPC 2.0's and says so; a request that does not is
        // refused, a notification that does not is no message.
        if (typeof method !== 'string' && ('result' in message || 'error' in message)) return;
        if ((message as { readonly jsonrpc?: unknown }).jsonrpc !== '2.0') {
            if (id === undefined) return;
            return fail(own, { code: RPC.invalidRequest, refusal: MCP_REFUSALS.notJsonRpc });
        }
        if (typeof method !== 'string') return fail(own, { code: RPC.invalidRequest, refusal: MCP_REFUSALS.notJsonRpc });
        const notification = id === undefined;
        if (notification) {
            if (method === 'notifications/cancelled') inFlight.get(JSON.stringify(idWritten(read, 'params', 'requestId')))?.controller.abort(CANCELLED);
            return;
        }
        if (own === undefined) return fail(undefined, { code: RPC.invalidRequest, refusal: MCP_REFUSALS.id });
        // Today's revision where the request's _meta names one. Without it, an older host's `initialize` -- or its ping, the one request it
        // may send before --, and whatever comes once it opened; anything else lacks what a request of today's carries.
        const older = !namesRevision(params) && (opened || method === 'initialize' || method === 'ping');
        const dressed = (result: Readonly<Record<string, unknown>>, kept?: Readonly<Record<string, unknown>>) => (older ? result : todaysResult(result, serverInfo, kept));
        if (older) {
            if (method === 'ping') return send({ id: own, result: {} });
            if (method === 'initialize') {
                const result = initialized(params, serverInfo);
                if (result === null) return fail(own, { code: RPC.invalidParams, refusal: MCP_REFUSALS.opening, data: { supported: MCP_REVISIONS } });
                opened = true;
                return send({ id: own, result });
            }
        } else {
            if (method === 'initialize') {
                const requested = versionRequested((params as { readonly protocolVersion?: unknown }).protocolVersion);
                return fail(own, { code: RPC.unsupportedProtocolVersion, refusal: MCP_REFUSALS.initialize, data: { supported: MCP_REVISIONS, requested } });
            }
            const problem = metaProblem(params);
            if (problem !== null) return fail(own, problem);
            if (method === 'server/discover') return send({ id: own, result: dressed({ supportedVersions: MCP_REVISIONS, capabilities: MCP_CAPABILITIES }, DESCRIPTION_KEPT) });
        }
        const key = JSON.stringify(own);
        const controller = new AbortController();
        inFlight.set(key, { controller, writes: mayWrite(method, params) });
        try {
            if (method === 'tools/list') {
                const tools = await toolsOfCaller(host, controller.signal);
                if (controller.signal.reason === CANCELLED) return;
                return send({ id: own, result: dressed({ tools: (tools ?? MCP_TOOLS).map(toolDefinition) }, tools === null ? LIST_UNKEPT : LIST_KEPT) });
            }
            if (method === 'tools/call') {
                // Params that are no object name no tool, as an empty one's do.
                const result = await callTool(host, mint, params !== null && typeof params === 'object' ? params as Readonly<Record<string, unknown>> : {}, controller.signal);
                if (!controller.signal.aborted || controller.signal.reason === ENDED) send({ id: own, result: dressed(result) });
                return;
            }
            return fail(own, { code: RPC.methodNotFound, refusal: older ? MCP_REFUSALS.olderMethod : MCP_REFUSALS.method });
        } catch (error) {
            // A failure of the server's own is internal's, its next step that code's: a system call's by the call and its code, any other
            // by the code's title, none of its words (failureOf).
            const failed = { code: RPC.internalError, refusal: { message: failureOf(error) ?? PROBLEMS.internal.title, nextStep: FAILED_AT_A_TOOL }, data: { code: 'internal' } };
            if (!controller.signal.aborted) fail(own, error instanceof Refused ? error.answer : failed);
        } finally {
            inFlight.delete(key);
        }
    };

    const lines = host.lines()[Symbol.asyncIterator]();
    for (;;) {
        if (host.signal.aborted) break;
        const next = await nextLine(lines, host.signal);
        if (next === null || next.done === true) break;
        const line = next.value;
        if (line.trim() === '') continue;
        let read: McpRead;
        try {
            read = readMessage(line);
        } catch {
            fail(undefined, { code: RPC.parseError, refusal: MCP_REFUSALS.notJson });
            continue;
        }
        if (read.message === null || typeof read.message !== 'object' || Array.isArray(read.message)) {
            fail(undefined, { code: RPC.invalidRequest, refusal: MCP_REFUSALS.notObject });
            continue;
        }
        const running = handle(read).catch((error: unknown) => {
            printDiagnostic(host)`gb mcp: a message was not answered: ${failureSaid(error)}`;
            printStepOf(host, error);
        });
        pending.add(running);
        void running.finally(() => pending.delete(running));
    }
    // The stdin closed, or a signal came: no other message is read. What only reads is given up, and what may write is waited for, since the
    // core may have made it and its host would not know: each is answered as it ends, or, at the bound, that it was cut short.
    const writing = [...inFlight.values()].filter(({ writes }) => writes);
    for (const { controller, writes } of inFlight.values()) if (!writes) controller.abort();
    if (writing.length > 0) {
        const bound = (host.endsIn ?? AbortSignal.timeout)(LAST_WRITES_MS);
        bound.addEventListener('abort', () => { for (const { controller } of writing) controller.abort(ENDED); }, { once: true });
    }
    await Promise.allSettled([...pending]);
    return 0;
}
