// The hosted MCP: POST /mcp at the edge, in the masker's process, Streamable HTTP, one JSON-RPC 2.0 request a POST and its answer application/json, of
// both the protocol's eras (packages/surface/src/mcp.ts); hand-written, the masker reaching no package. It keeps nothing from a request to the next, an
// older host's `initialize` neither: no session is minted, and each request says its revision itself, today's (MCP 2026-07-28) in its header and its _meta,
// an older one in its header, or by neither, as an opening does. The revision chooses how a message is read and its answer dressed, and nothing else. Its
// tools are the MCP view's hosted ones (packages/surface/emitted/mcp.json) whose operations the edge serves -- the ingest, a job's state, the Spaces, the
// search --, each run through the edge's own work (../work.ts) under the hosted MCP's audience, edge-mcp, its arguments held to the tool's input schema
// first. Before the body: an Origin not configured 403 on every method of the route; the bearer's form, else 401 with the challenge that names the
// Protected Resource Metadata; GB-End-User, a key's alone, 400; the media; an MCP-Protocol-Version that is none of the revisions'. Then, of today's, the
// request's _meta, Mcp-Method and Mcp-Name. The credential, live for edge-mcp, before any answer that grants anything: a tool's call by its own admission or
// read, the other methods by the credential's read alone; refused, 401 with invalid_token. A protocol's error, a body the edge's reader refuses and the
// edge's refusals around it at its route among them (rpcRefusal), is JSON-RPC's, its next step in its data; a tool's, the edge's or the core's, its result
// with isError, in its text its code, its cause's next step and its Spaces' positions. A search asked in clear is told each family's exit by its admission's
// policy, HOST_UNVERIFIED for a host no administrator approved; the ingest masked, a job metadata. An ingest's key and its
// memory's id are drawn of the call itself, and made its caller's once the core has read whose its credential is, in the admission: the same call made
// again soon is the same write (sameCall.ts), and where its job has ended, its result says so.

import type { IncomingHttpHeaders } from 'node:http';
import { resolverOf, validate, type Json } from '../../../../../packages/surface/src/jsonSchema.ts';
import {
    MCP_CAPABILITIES, MCP_KEEPS_SECONDS, MCP_REVISION, MCP_REVISIONS, idWritten, initialized, namesRevision, revisionCarried, revisionNamed, todaysResult, type McpRead,
} from '../../../../../packages/surface/src/mcp.ts';
import {
    EDGE_DETAILS, INTERNAL_AT_A_TOOL, LOOK_FOR_A_WRITE, MCP_REFUSALS, PROBLEMS, againWhen, earlierJobStep, problemOf, toolArgumentsStep, versionRequested,
    type McpRefusal, type ProblemCode,
} from '../../../../../packages/surface/src/problems.ts';
import { EDGE_RETRY_AFTER_SECONDS, type EdgeAnswer, type EdgeExtras } from '../answers.ts';
import { MCP_WRITING } from '../../../../../packages/masker-wire/src/index.ts';
import { namesEndUser, presentedCredential, readEdgeIngest, readEdgeSearch } from '../request.ts';
import { edgeCredential, edgeIngest, edgeJob, edgeSearch, edgeSpaces, type EdgeClock, type EdgeWork } from '../work.ts';
import { callOf, drawnOf } from './sameCall.ts';

/** JSON-RPC's codes, and MCP's own (basic/index; the Streamable HTTP transport). */
export const RPC = Object.freeze({
    parseError: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internalError: -32603,
    headerMismatch: -32020, unsupportedProtocolVersion: -32022,
});

/** How long a host may keep the server's description and its tools: they change with a release alone. */
const KEPT = Object.freeze({ ttlMs: 3_600_000, cacheScope: 'public' });

/** A hosted tool as tools/list lists it, and the operation it runs. */
type HostedTool = { readonly definition: Readonly<Record<string, unknown>>; readonly operationId: string; readonly inputSchema: Json };

/** The memory's id that every ingest's arguments are read under, before its own is drawn of them: no write has it. */
const UNDRAWN = '0'.repeat(32);

/** The hosted tools of the MCP view whose every operation the edge serves, in the view's order. */
export function hostedTools(view: Uint8Array, served: ReadonlySet<string>): readonly HostedTool[] {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(view)) as { readonly tools?: ReadonlyArray<Record<string, unknown>> };
    const out: HostedTool[] = [];
    for (const tool of parsed.tools ?? []) {
        const operations = Array.isArray(tool.operations) ? tool.operations as ReadonlyArray<{ readonly operationId?: unknown }> : [];
        if (tool.server !== 'hosted' || operations.length !== 1 || !operations.every((o) => typeof o.operationId === 'string' && served.has(o.operationId))) continue;
        out.push({
            definition: { name: tool.name, description: tool.description, inputSchema: tool.inputSchema, outputSchema: tool.outputSchema, annotations: tool.annotations },
            operationId: String(operations[0]?.operationId), inputSchema: tool.inputSchema as Json,
        });
    }
    return out;
}

export type HostedMcpOptions = {
    /** The MCP view's bytes as emitted (packages/surface/emitted/mcp.json). */
    readonly view: Uint8Array;
    /** The operations the edge's served document holds. */
    readonly served: ReadonlySet<string>;
    readonly work: EdgeWork;
    /** The edge's public origin: its Protected Resource Metadata is under it. */
    readonly publicOrigin: string;
    /** The Origins a browser's host may come from: none at launch. */
    readonly origins: readonly string[];
    /** What the server names itself in serverInfo. */
    readonly version: string;
};

/**
 * What the edge's server hands the hosted MCP of a request: its headers, a reader of its body that holds it to the edge's bounds, what
 * moves its deadline to an answer's, once a search's arguments ask for one (../work.ts), and what it tells the request's id once read, as its
 * host wrote it, the id a refusal of the edge's after it names (rpcRefusal).
 */
export type McpRequest = {
    readonly headers: IncomingHttpHeaders;
    readonly body: () => Promise<{ readonly ok: true; readonly value: McpRead } | { readonly ok: false; readonly answer: EdgeAnswer }>;
    readonly lengthen: () => void;
    readonly identify?: (id: unknown) => void;
    /** The request's clock at the edge, its ingest's pace (work.ts, EdgeClock). */
    readonly clock?: EdgeClock;
};

const rpcAnswer = (status: number, message: Readonly<Record<string, unknown>>): EdgeAnswer => ({ status, body: { jsonrpc: '2.0', ...message }, rpc: true });
/** A refusal of the protocol: JSON-RPC's error, its message and in its data its next step, beside what the data adds. */
const rpcError = (status: number, id: unknown, code: number, refusal: McpRefusal, data?: Readonly<Record<string, unknown>>): EdgeAnswer =>
    rpcAnswer(status, { ...(id === undefined ? {} : { id }), error: { code, message: refusal.message, data: { ...data, nextStep: refusal.nextStep } } });

/** The refusals of the protocol the hosted MCP makes of a request's transport, beside those both servers make (MCP_REFUSALS). */
const HOSTED_REFUSALS = Object.freeze({
    origin: { message: 'an Origin this server does not take', nextStep: 'Send the request with no Origin, as a host that is no browser does.' },
    endUser: { message: "GB-End-User is an API key's alone, never a host's", nextStep: "Send the request without GB-End-User: an end user is named by an API key's request alone." },
    media: { message: 'a request is application/json', nextStep: 'Send the request as application/json.' },
    versionHeader: { message: `MCP-Protocol-Version is required of a request whose _meta names its version, ${MCP_REVISION} here`,
        nextStep: `Send the request with MCP-Protocol-Version: ${MCP_REVISION}, the version its _meta names too.` },
    versionMeta: { message: `MCP-Protocol-Version is not the request's _meta version, ${MCP_REVISION} here`,
        nextStep: `Send the request's _meta naming ${MCP_REVISION} and its MCP-Protocol-Version the same; a host of an older revision names none in its _meta.` },
    method: { message: "Mcp-Method is not the request's method", nextStep: "Send Mcp-Method as the request's method." },
    name: { message: "Mcp-Name is not the tool's name", nextStep: "Send Mcp-Name as the tool's name the request's params.name gives." },
} satisfies Record<string, McpRefusal>);

/**
 * THE STEP OF A CALL THAT MAY BE MADE AGAIN, in this server's own words, since the table's names two things its host does not have. An
 * Idempotency-Key: this server draws a write's of the call itself (sameCall.ts), so the step of one that may have been made (EdgeAnswer,
 * unconfirmed) says for how long the same call is the same write, and what to do past that; any other's says that this call wrote nothing, since
 * the same one before it may have. And Retry-After, a header a tool's result has no place for: the step says the seconds, or that a Space's
 * rekeying is to end first, whose length nobody knows.
 */
const perhapsWritten = (answer: EdgeAnswer): string => `The write may have been made, but no answer gave its job's id. Call genesysbrain_ingest again in ${secondsOf(answer)}: `
    + `within ${MCP_KEEPS_SECONDS / 60} minutes of the first call, with the same arguments, it is the same write. Past them it may be another: first ${LOOK_FOR_A_WRITE}.`
    + (answer.problem === 'internal' ? ' Where it fails so again, report it to the operator.' : '');
/** A code's own step, `internal`'s without the key the table's names. */
const stepOf = (code: ProblemCode): string => (code === 'internal' ? INTERNAL_AT_A_TOOL : PROBLEMS[code].nextStep);
const secondsOf = ({ headers }: EdgeAnswer): string => {
    const seconds = headers?.['retry-after'] ?? String(EDGE_RETRY_AFTER_SECONDS);
    return `${seconds} second${seconds === '1' ? '' : 's'}`;
};
/** A tool's answer's, for its result: a refusal's, none where its code's step is its own; or that of a write given an earlier call's job (earlierJobStep). */
function calledAgain({ definition, operationId }: HostedTool, answer: EdgeAnswer): string | undefined {
    const { problem: code } = answer;
    if (answer.status < 400) {
        const { repeated, state } = answer.body as { readonly repeated?: unknown; readonly state?: unknown };
        return repeated === true ? earlierJobStep(String(state), (2 * MCP_KEEPS_SECONDS) / 60) : undefined;
    }
    if (answer.unconfirmed === true) return perhapsWritten(answer);
    if (code === undefined || PROBLEMS[code].action !== 'retry') return undefined;
    return `${operationId === 'edgeIngestMemory' ? 'Nothing was written by this call: call' : 'Call'} ${String(definition.name)} again ${againWhen(code, secondsOf(answer))}.`;
}
/** A refusal's around the tools, at the route, where what the request asked may not have been read. */
function sentAgain(answer: EdgeAnswer, code: ProblemCode): string {
    if (answer.unconfirmed === true) return perhapsWritten(answer);
    return code === 'unavailable' || code === 'deadline_exceeded' ? `Send the request again in ${secondsOf(answer)}: if it was a write, it wrote nothing.` : stepOf(code);
}

/**
 * A problem of the REST edge's as JSON-RPC's error, any other answer as it is: the parse error for a body that does not parse, an internal
 * error for a 5xx or a 429, else an invalid request; its code, issues and next step in its data, its status, headers and line's problem kept,
 * the request's id where it was read. A body the edge's reader refuses, a credential's read refused, the edge's refusals at the route.
 */
export function rpcRefusal(answer: EdgeAnswer, id?: unknown): EdgeAnswer {
    if (answer.problem === undefined) return answer;
    const code = answer.problem;
    const rpc = code === 'malformed_body' ? RPC.parseError : answer.status >= 500 || answer.status === 429 ? RPC.internalError : RPC.invalidRequest;
    const issues = (answer.body as { readonly issues?: unknown } | undefined)?.issues;
    return { ...answer, ...rpcError(answer.status, id, rpc, { message: problemOf(code).title, nextStep: sentAgain(answer, code) }, { code, ...(issues === undefined ? {} : { issues }) }) };
}

/**
 * An answer of the hosted MCP's that refuses -- JSON-RPC's error, or a tool's result -- with the request's id in it, `requestId`, beside what it
 * says: an MCP's host shows neither its person nor its model the header every answer names it by. Any other answer as it is.
 */
export function rpcNamed(answer: EdgeAnswer, requestId: string): EdgeAnswer {
    if (answer.rpc !== true) return answer;
    const body = answer.body as Readonly<Record<string, unknown>>;
    const error = body.error as { readonly data?: object } | undefined;
    if (error !== undefined) return { ...answer, body: { ...body, error: { ...error, data: { ...error.data, requestId } } } };
    const result = body.result as { readonly isError?: unknown; readonly content?: ReadonlyArray<{ readonly text: string }> } | undefined;
    if (result?.isError !== true) return answer;
    const content = result.content!.map(({ text, ...part }) => ({ ...part, text: JSON.stringify({ ...JSON.parse(text) as object, requestId }) }));
    return { ...answer, body: { ...body, result: { ...result, content } } };
}

/** A header's value as sent: MCP-Protocol-Version's and Mcp-Method's, which the transport takes in no other form. */
const headerValue = (headers: IncomingHttpHeaders, name: string): string | undefined => (typeof headers[name] === 'string' ? headers[name] : undefined);

/** Mcp-Name's value, a base64 sentinel decoded (=?base64?...?=): the one header here the transport lets carry it. */
function mcpName(headers: IncomingHttpHeaders): string | undefined {
    const value = headerValue(headers, 'mcp-name');
    if (value === undefined) return undefined;
    const sentinel = /^=\?base64\?([A-Za-z0-9+/=]+)\?=$/.exec(value);
    return sentinel === null ? value : Buffer.from(sentinel[1] as string, 'base64').toString('utf8');
}

/** The hosted MCP's server: what it answers a POST /mcp, and the calls to the core it made. */
export function createHostedMcp(options: HostedMcpOptions) {
    const tools = hostedTools(options.view, options.served);
    const serverInfo = { name: 'genesysbrain-edge', version: options.version };
    const challenge = `Bearer resource_metadata="${options.publicOrigin}/.well-known/oauth-protected-resource/mcp"`;
    /** A credential the core refused: the challenge with RFC 6750's invalid_token, as the REST edge's (OAuth 2.1, 5.3.1). */
    const refusedChallenge = `Bearer error="invalid_token", resource_metadata="${options.publicOrigin}/.well-known/oauth-protected-resource/mcp"`;
    const origins = new Set(options.origins);

    /**
     * A tool's refusal as its result: isError, in its text the problem's code and action, its cause's next step -- its code's, or the tool
     * called again by its input schema for arguments that do not hold it -- and, of its extras, the positions of the Spaces it is about.
     */
    const refusedResult = (code: ProblemCode, { detail, spacePositions, nextStep = stepOf(code) }: { readonly detail?: string; readonly nextStep?: string } & Pick<EdgeExtras, 'spacePositions'> = {}) => {
        const { title, action, retryable } = problemOf(code);
        const said = { code, title, action, retryable, detail, spacePositions, nextStep };
        return { isError: true, content: [{ type: 'text', text: JSON.stringify(said) }] };
    };
    /**
     * The arguments a refusal is about, each by its place as the input schema's refusals name theirs, with the form or the next step its
     * issue says, which the edge writes and no caller: never what was written there.
     */
    const placesOf = (body: unknown): string | undefined => {
        const issues = (body as { readonly issues?: ReadonlyArray<{ readonly name?: string; readonly path?: string; readonly code: string; readonly message?: string }> } | undefined)?.issues;
        if (issues === undefined || issues.length === 0) return undefined;
        const placed = issues.map((issue) => `${issue.name === undefined ? `$${(issue.path ?? '').split('/').join('.')}` : `$.${issue.name}`}: ${issue.code}${issue.message === undefined ? '' : ` (${issue.message})`}`);
        return `the tool's arguments: ${placed.join('; ')}`;
    };
    /**
     * A tool's answer as its result: a refusal, the edge's reader's, the masker's or the core's, with its cause's next step -- `nextStep`
     * where the reader refused the arguments or the call may be made again (calledAgain), else its code's --; what to do next as the core or
     * the edge wrote it, where one did (EDGE_DETAILS), and no other text. An answer's own step, where it has one, is in its text alone, which a model
     * reads: what a program reads, its structured content, is the operation's answer and nothing more.
     */
    const answeredResult = (answer: EdgeAnswer, nextStep?: string) => {
        if (answer.status >= 400) {
            const written = (answer.body as { readonly detail?: unknown } | undefined)?.detail;
            const detail = placesOf(answer.body) ?? (typeof written === 'string' && EDGE_DETAILS.includes(written) ? written : undefined);
            const code = (answer.problem ?? 'internal') as ProblemCode;
            return refusedResult(code, { ...(detail === undefined ? {} : { detail }), spacePositions: (answer.body as EdgeExtras | undefined)?.spacePositions, ...(nextStep === undefined ? {} : { nextStep }) });
        }
        return { content: [{ type: 'text', text: JSON.stringify(nextStep === undefined ? answer.body : { ...answer.body as object, nextStep }) }], structuredContent: answer.body };
    };
    /** The 401 of a credential the core refused -- another audience's, ended, revoked, minted by no one --, with the challenge. */
    const reauthorize = (answer: EdgeAnswer): EdgeAnswer => ({ ...answer, headers: { ...answer.headers, 'www-authenticate': refusedChallenge } });
    /** What a tool's answer tells the edge's line, as the REST edge's names it: its refusal, the place of a payload off its form, the audit line released behind it. */
    const toldLine = ({ refusal, place, released }: Pick<EdgeAnswer, 'refusal' | 'place' | 'released'>) => ({
        ...(refusal === undefined ? {} : { refusal }), ...(place === undefined ? {} : { place }), ...(released === undefined ? {} : { released }),
    });
    /**
     * A tool's work answered: its result, and what the line tells of it; or, where the core refused the credential, the 401 with the
     * challenge, which tells the host to be authorized again (the specification's authorization), never a result it would read as the tool's.
     */
    const worked = (tool: HostedTool, answer: EdgeAnswer, coreCalls: number) => (answer.status === 401 ? { error: reauthorize(answer), coreCalls }
        : { result: answeredResult(answer, calledAgain(tool, answer)), coreCalls, ...toldLine(answer) });
    /** Arguments the edge's reader refused, before any call of the core's: the tool's to give again, and what the line tells of them. */
    const unread = (tool: HostedTool, answer: EdgeAnswer) => ({ result: answeredResult(answer, toolArgumentsStep(String(tool.definition.name))), coreCalls: 0, ...toldLine(answer) });

    async function callTool(params: Readonly<Record<string, unknown>>, digest: string, lengthen: () => void, signal: AbortSignal, clock?: EdgeClock): Promise<{ readonly result: Readonly<Record<string, unknown>>; readonly coreCalls: number; readonly refusal?: string; readonly place?: string; readonly released?: string } | { readonly error: EdgeAnswer; readonly coreCalls: number }> {
        const tool = tools.find((t) => t.definition.name === params.name);
        // A tool this server does not hold named by its place, params.name, never as written: the host's text, a model's among it.
        if (tool === undefined) return { error: rpcError(200, undefined, RPC.invalidParams, MCP_REFUSALS.tool), coreCalls: 0 };
        const args = (params.arguments ?? {}) as Readonly<Record<string, unknown>>;
        const errors = args !== null && typeof args === 'object' && !Array.isArray(args) ? validate(args as Json, tool.inputSchema, resolverOf(tool.inputSchema), '$', 0, false) : ['$: the arguments are an object'];
        // Each argument off the schema named by its place and the form the schema gives it, as the validator says them: never a value, nor a name
        // the model wrote where no argument is declared.
        if (errors.length > 0) {
            return { result: refusedResult('invalid_request', { detail: `the tool's arguments do not hold its input schema: ${errors.slice(0, 3).join('; ')}`, nextStep: toolArgumentsStep(String(tool.definition.name)) }), coreCalls: 0 };
        }
        if (tool.operationId === 'edgeGetJob') {
            const read = await edgeJob(options.work, {
                digest, audience: 'edge-mcp', projectId: String(args.projectId), jobId: String(args.jobId),
                fields: typeof args.fields === 'string' ? args.fields.split(',') : null,
            }, signal);
            return worked(tool, read.answer, read.coreCalls);
        }
        if (tool.operationId === 'edgeListSpaces') {
            const read = await edgeSpaces(options.work, { digest, audience: 'edge-mcp', projectId: String(args.projectId) }, signal);
            return worked(tool, read.answer, read.coreCalls);
        }
        if (tool.operationId === 'edgeSearch') {
            const { projectId, ...body } = args;
            const read = readEdgeSearch(body);
            if (!read.ok) return unread(tool, read.answer);
            const searched = await edgeSearch(options.work, { digest, audience: 'edge-mcp', projectId: String(projectId), consent: read.consent, payload: read.payload, lengthen }, signal);
            return worked(tool, searched.answer, searched.coreCalls);
        }
        // The ingest: its payload by the edge's reader, the consent masked alone; its key and its memory's id drawn of the call, by the time it came at,
        // so that the same call made again soon is the same write.
        const { projectId, spaceId, ...body } = args;
        const read = readEdgeIngest({ ...MCP_WRITING, ...body, memoryId: UNDRAWN });
        if (!read.ok) return unread(tool, read.answer);
        const { payload } = read;
        const scope = { projectId: String(projectId), spaceId: String(spaceId) };
        const { custody, clock: now } = options.work.deps;
        const drawn = drawnOf(custody.callMacs(callOf(scope.projectId, scope.spaceId, payload)), now());
        const ingested = await edgeIngest(options.work, { digest, audience: 'edge-mcp', ...scope, payload, drawn, ...(clock === undefined ? {} : { clock }) }, signal);
        return worked(tool, ingested.answer, ingested.coreCalls);
    }

    /** An Origin the server does not take, 403; null for none or a configured one. The edge's server asks it on every method of the route. */
    const refusedOrigin = (headers: IncomingHttpHeaders): EdgeAnswer | null => {
        const origin = headers.origin;
        return origin !== undefined && !origins.has(String(origin)) ? rpcError(403, undefined, RPC.invalidRequest, HOSTED_REFUSALS.origin) : null;
    };

    return Object.freeze({
        tools: () => tools.map((tool) => tool.definition),
        refusedOrigin,
        async serve(request: McpRequest, signal: AbortSignal): Promise<{ readonly answer: EdgeAnswer; readonly coreCalls: number }> {
            const done = (answer: EdgeAnswer, coreCalls = 0) => ({ answer, coreCalls });
            const { headers } = request;
            const foreign = refusedOrigin(headers);
            if (foreign !== null) return done(foreign);
            const credential = presentedCredential(headers, challenge);
            if (!credential.ok) return done(credential.answer);
            if (namesEndUser(headers)) return done(rpcError(400, undefined, RPC.invalidRequest, HOSTED_REFUSALS.endUser));
            const media = headers['content-type'];
            if (typeof media !== 'string' || media.split(';')[0]?.trim().toLowerCase() !== 'application/json') return done(rpcError(415, undefined, RPC.invalidRequest, HOSTED_REFUSALS.media));
            const supported = MCP_REVISIONS;
            const version = headerValue(headers, 'mcp-protocol-version');
            if (version !== undefined && !supported.includes(version)) return done(rpcError(400, undefined, RPC.unsupportedProtocolVersion, MCP_REFUSALS.version, { supported, requested: versionRequested(version) }));
            const read = await request.body();
            if (!read.ok) return done(rpcRefusal(read.answer));
            const message = read.value.message as { readonly jsonrpc?: unknown; readonly id?: unknown; readonly method?: unknown; readonly params?: unknown };
            if (message === null || typeof message !== 'object' || Array.isArray(message)) return done(rpcError(400, undefined, RPC.invalidRequest, MCP_REFUSALS.notObject));
            // The request's id as the host wrote it, which each message of JSON-RPC's from here on names, the edge's own refusals among them.
            const id = idWritten(read.value, 'id');
            request.identify?.(id);
            // No header names a revision: an older host's opening, or any request of one of 2025-03-26 or before, whose revision has no such header. Today's
            // requires it, of the request whose _meta names a revision.
            const named = namesRevision(message.params);
            if (version === undefined && named) return done(rpcError(400, id, RPC.headerMismatch, HOSTED_REFUSALS.versionHeader, { supported }));
            if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') return done(rpcError(400, id, RPC.invalidRequest, MCP_REFUSALS.notJsonRpc));
            /** A method no other call admits answered once the credential holds for edge-mcp: its read alone, one call; else its refusal. */
            const admitted = async (answer: () => EdgeAnswer, at?: unknown) => {
                const read = await edgeCredential(options.work, credential.digest, signal);
                if (read.answer.status === 200) return done(answer(), read.coreCalls);
                if (read.answer.status === 401) return done(reauthorize(read.answer), read.coreCalls);
                return done(rpcRefusal(read.answer, at), read.coreCalls);
            };
            // A notification: nothing to answer but its acceptance. An older host sends one once it opened, a host of today's none on HTTP.
            if (message.id === undefined) return admitted(() => ({ status: 202 }));
            if (id === undefined) return done(rpcError(400, undefined, RPC.invalidRequest, MCP_REFUSALS.id));
            const { method } = message;
            const params = (message.params ?? {}) as Readonly<Record<string, unknown>>;
            const today = version === MCP_REVISION;
            const answered = (result: Readonly<Record<string, unknown>>, kept?: Readonly<Record<string, unknown>>) => rpcAnswer(200, { id, result: today ? todaysResult(result, serverInfo, kept) : result });
            if (today) {
                if (method === 'initialize') return done(rpcError(400, id, RPC.unsupportedProtocolVersion, MCP_REFUSALS.initialize, { supported, requested: versionRequested(params.protocolVersion) }));
                const carried = revisionCarried(params);
                if (carried === null) return done(rpcError(400, id, RPC.invalidParams, MCP_REFUSALS.meta, { supported }));
                if (carried !== version) return done(rpcError(400, id, RPC.headerMismatch, HOSTED_REFUSALS.versionMeta, { supported }));
                if (headerValue(headers, 'mcp-method') !== method) return done(rpcError(400, id, RPC.headerMismatch, HOSTED_REFUSALS.method));
                if (method === 'tools/call' && mcpName(headers) !== params.name) return done(rpcError(400, id, RPC.headerMismatch, HOSTED_REFUSALS.name));
                if (method === 'server/discover') return admitted(() => answered({ supportedVersions: supported, capabilities: MCP_CAPABILITIES }, KEPT), id);
            } else {
                // A _meta names today's revision alone: the header's own there is one this server serves otherwise, any other the header's mismatch.
                if (named && revisionNamed(params) === version) return done(rpcError(400, id, RPC.unsupportedProtocolVersion, MCP_REFUSALS.version, { supported, requested: versionRequested(version) }));
                if (named) return done(rpcError(400, id, RPC.headerMismatch, HOSTED_REFUSALS.versionMeta, { supported }));
                if (method === 'initialize') {
                    const opening = initialized(params, serverInfo);
                    return opening === null ? done(rpcError(200, id, RPC.invalidParams, MCP_REFUSALS.opening, { supported })) : admitted(() => answered(opening), id);
                }
                if (method === 'ping') return admitted(() => answered({}), id);
            }
            if (method === 'tools/list') return admitted(() => answered({ tools: tools.map((tool) => tool.definition) }, KEPT), id);
            if (method === 'tools/call') {
                const called = await callTool(params, credential.digest, request.lengthen, signal, request.clock);
                if ('error' in called) return done(called.error.rpc === true ? { ...called.error, body: { ...(called.error.body as object), id } } : called.error, called.coreCalls);
                return done({ ...answered(called.result), ...toldLine(called) }, called.coreCalls);
            }
            // A status of its own in today's revision; an older host reads a 404 as its session's end, and a request's error under 200 alone.
            return done(today ? rpcError(404, id, RPC.methodNotFound, MCP_REFUSALS.method) : rpcError(200, id, RPC.methodNotFound, MCP_REFUSALS.olderMethod));
        },
    });
}
