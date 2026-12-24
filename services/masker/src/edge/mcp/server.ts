// The hosted MCP (MCP 2026-07-28): POST /mcp at the edge, in the masker's process, stateless, Streamable HTTP, one JSON-RPC 2.0 request a POST and its
// answer application/json; hand-written, the masker reaching no package. Its tools are the MCP view's hosted ones (packages/surface/emitted/mcp.json)
// whose operations the edge serves -- the ingest, a job's state, the Spaces, the search --, each run through the edge's own work (../work.ts) under the
// hosted MCP's audience, edge-mcp, its arguments held to the tool's input schema first. Before the body: an Origin not configured 403 on every method of
// the route; the bearer's form, else 401 with the challenge that names the Protected Resource Metadata; GB-End-User, a key's alone, 400; the media;
// MCP-Protocol-Version. Then the request's _meta, Mcp-Method and Mcp-Name. The credential, live for edge-mcp, before any answer that grants anything:
// a tool's call by its own admission or read, the other methods by the credential's read alone; refused, 401 with invalid_token. A protocol's error,
// a body the edge's reader refuses and the edge's refusals around it at its route among them (rpcRefusal), is JSON-RPC's, its next step in its data;
// a tool's, the edge's or the core's, its result with isError, in its text its code, its cause's next step and its Spaces' positions. A search asked
// in clear is told each family's exit by its admission's policy, HOST_UNVERIFIED for a host no administrator approved; the ingest masked, a job metadata.

import { randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { resolverOf, validate, type Json } from '../../../../../packages/surface/src/jsonSchema.ts';
import { PASSED_DETAILS, MCP_REFUSALS, MCP_REVISION, PROBLEMS, problemOf, toolArgumentsStep, versionRequested, type McpRefusal, type ProblemCode } from '../../../../../packages/surface/src/problems.ts';
import type { IngestPayload } from '../../envelope/payload.ts';
import type { EdgeAnswer, EdgeExtras } from '../answers.ts';
import { MCP_WRITING, newMemoryId } from '../../../../../packages/masker-wire/src/index.ts';
import { namesEndUser, presentedCredential, readEdgeIngest, readEdgeSearch } from '../request.ts';
import { edgeCredential, edgeIngest, edgeJob, edgeSearch, edgeSpaces, type EdgeClock, type EdgeWork } from '../work.ts';

/** JSON-RPC's codes, and MCP's own (basic/index; the Streamable HTTP transport). */
export const RPC = Object.freeze({
    parseError: -32700, invalidRequest: -32600, methodNotFound: -32601, invalidParams: -32602, internalError: -32603,
    headerMismatch: -32020, unsupportedProtocolVersion: -32022,
});

/** How long a host may keep the server's description and its tools: they change with a release alone. */
const TTL_MS = 3_600_000;

/** A hosted tool as tools/list lists it, and the operation it runs. */
type HostedTool = { readonly definition: Readonly<Record<string, unknown>>; readonly operationId: string; readonly inputSchema: Json };

/** The ids an ingest's call mints, new at each call: its operation's key, a lowercase UUIDv4, and a memory id of a client's form. */
export const mintedPair = (): { readonly idempotencyKey: string; readonly memoryId: string } => ({ idempotencyKey: randomUUID(), memoryId: newMemoryId() });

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
 * moves its deadline to an answer's, once a search's arguments ask for one (../work.ts), and what it tells the request's id once read, the
 * id a refusal of the edge's after it names (rpcRefusal).
 */
export type McpRequest = {
    readonly headers: IncomingHttpHeaders;
    readonly body: () => Promise<{ readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly answer: EdgeAnswer }>;
    readonly lengthen: () => void;
    readonly identify?: (id: string | number | undefined) => void;
    /** The request's clock at the edge, its ingest's pace (work.ts, EdgeClock). */
    readonly clock?: EdgeClock;
};

const rpcAnswer = (status: number, message: Readonly<Record<string, unknown>>): EdgeAnswer => ({ status, body: { jsonrpc: '2.0', ...message }, rpc: true });
/** A refusal of the protocol: JSON-RPC's error, its message and in its data its next step, beside what the data adds. */
const rpcError = (status: number, id: unknown, code: number, refusal: McpRefusal, data?: Readonly<Record<string, unknown>>): EdgeAnswer =>
    rpcAnswer(status, { ...(id === undefined ? {} : { id }), error: { code, message: refusal.message, data: { ...data, nextStep: refusal.nextStep } } });

/** The refusals of the protocol the hosted MCP makes of a request's transport, beside those both servers make (MCP_REFUSALS). */
const HOSTED_REFUSALS = Object.freeze({
    origin: { message: 'an Origin this server does not take', nextStep: "Send the request with no Origin, as a host that is no browser does, or from one the edge's operator allows." },
    endUser: { message: "GB-End-User is an API key's alone, never a host's", nextStep: "Send the request without GB-End-User: an end user is named by an API key's request alone." },
    media: { message: 'a request is application/json', nextStep: 'Send the request as application/json.' },
    versionHeader: { message: `MCP-Protocol-Version is required: this server speaks MCP ${MCP_REVISION} alone`,
        nextStep: `Send the request with MCP-Protocol-Version: ${MCP_REVISION}, the version its _meta names too.` },
    versionMeta: { message: `MCP-Protocol-Version is not the request's _meta version: this server speaks MCP ${MCP_REVISION} alone`,
        nextStep: `Send the request's _meta naming ${MCP_REVISION}, the version its MCP-Protocol-Version names.` },
    method: { message: "Mcp-Method is not the request's method", nextStep: "Send Mcp-Method as the request's method." },
    name: { message: "Mcp-Name is not the tool's name", nextStep: "Send Mcp-Name as the tool's name the request's params.name gives." },
} satisfies Record<string, McpRefusal>);

/**
 * A problem of the REST edge's as JSON-RPC's error, any other answer as it is: the parse error for a body that does not parse, an internal
 * error for a 5xx or a 429, else an invalid request; its code, issues and next step in its data, its status, headers and line's problem kept,
 * the request's id where it was read. A body the edge's reader refuses, a credential's read refused, the edge's refusals at the route.
 */
export function rpcRefusal(answer: EdgeAnswer, id?: string | number): EdgeAnswer {
    if (answer.problem === undefined) return answer;
    const code = answer.problem;
    const rpc = code === 'malformed_body' ? RPC.parseError : answer.status >= 500 || answer.status === 429 ? RPC.internalError : RPC.invalidRequest;
    const issues = (answer.body as { readonly issues?: unknown } | undefined)?.issues;
    return { ...answer, ...rpcError(answer.status, id, rpc, { message: problemOf(code).title, nextStep: PROBLEMS[code].nextStep }, { code, ...(issues === undefined ? {} : { issues }) }) };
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

const isRequestId = (id: unknown): id is string | number => typeof id === 'string' || (typeof id === 'number' && Number.isFinite(id));

/** The hosted MCP's server: what it answers a POST /mcp, and the calls to the core it made. */
export function createHostedMcp(options: HostedMcpOptions) {
    const tools = hostedTools(options.view, options.served);
    const serverInfo = { 'io.modelcontextprotocol/serverInfo': { name: 'genesysbrain-edge', version: options.version } };
    const challenge = `Bearer resource_metadata="${options.publicOrigin}/.well-known/oauth-protected-resource/mcp"`;
    /** A credential the core refused: the challenge with RFC 6750's invalid_token, as the REST edge's (OAuth 2.1, 5.3.1). */
    const refusedChallenge = `Bearer error="invalid_token", resource_metadata="${options.publicOrigin}/.well-known/oauth-protected-resource/mcp"`;
    const origins = new Set(options.origins);

    /**
     * A tool's refusal as its result: isError, in its text the problem's code and action, its cause's next step -- its code's, or the tool
     * called again by its input schema for arguments that do not hold it -- and, of its extras, the positions of the Spaces it is about.
     */
    const refusedResult = (code: ProblemCode, { detail, spacePositions, nextStep = PROBLEMS[code].nextStep }: { readonly detail?: string; readonly nextStep?: string } & Pick<EdgeExtras, 'spacePositions'> = {}) => {
        const { title, action, retryable } = problemOf(code);
        const said = { code, title, action, retryable, detail, spacePositions, nextStep };
        return { resultType: 'complete', isError: true, content: [{ type: 'text', text: JSON.stringify(said) }], _meta: serverInfo };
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
     * where the reader refused the arguments, else its code's --; an answer's refusal with what to do next as the core wrote it
     * (PASSED_DETAILS), and no other text.
     */
    const answeredResult = (answer: EdgeAnswer, nextStep?: string) => {
        if (answer.status >= 400) {
            const written = (answer.body as { readonly detail?: unknown } | undefined)?.detail;
            const detail = placesOf(answer.body) ?? (typeof written === 'string' && PASSED_DETAILS.includes(written) ? written : undefined);
            const code = (answer.problem ?? 'internal') as ProblemCode;
            return refusedResult(code, { ...(detail === undefined ? {} : { detail }), spacePositions: (answer.body as EdgeExtras | undefined)?.spacePositions, ...(nextStep === undefined ? {} : { nextStep }) });
        }
        return { resultType: 'complete', content: [{ type: 'text', text: JSON.stringify(answer.body) }], structuredContent: answer.body, _meta: serverInfo };
    };
    /** The 401 of a credential the core refused -- another audience's, ended, revoked, minted by no one --, with the challenge. */
    const reauthorize = (answer: EdgeAnswer): EdgeAnswer => ({ ...answer, headers: { ...answer.headers, 'www-authenticate': refusedChallenge } });
    /**
     * A tool's work answered: its result, and the refusal and the audit line released behind it for the line, as the REST edge's line names
     * them; or, where the core refused the credential, the 401 with the challenge, which tells the host to be authorized again (the
     * specification's authorization), never a result it would read as the tool's.
     */
    const worked = (answer: EdgeAnswer, coreCalls: number) => (answer.status === 401 ? { error: reauthorize(answer), coreCalls }
        : { result: answeredResult(answer), coreCalls, ...(answer.refusal === undefined ? {} : { refusal: answer.refusal }), ...(answer.released === undefined ? {} : { released: answer.released }) });

    async function callTool(params: Readonly<Record<string, unknown>>, digest: string, lengthen: () => void, signal: AbortSignal, clock?: EdgeClock): Promise<{ readonly result: unknown; readonly coreCalls: number; readonly refusal?: string; readonly released?: string } | { readonly error: EdgeAnswer; readonly coreCalls: number }> {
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
            return worked(read.answer, read.coreCalls);
        }
        if (tool.operationId === 'edgeListSpaces') {
            const read = await edgeSpaces(options.work, { digest, audience: 'edge-mcp', projectId: String(args.projectId) }, signal);
            return worked(read.answer, read.coreCalls);
        }
        if (tool.operationId === 'edgeSearch') {
            const { projectId, ...body } = args;
            const read = readEdgeSearch(body);
            if (!read.ok) return { result: answeredResult(read.answer, toolArgumentsStep(String(tool.definition.name))), coreCalls: 0 };
            const searched = await edgeSearch(options.work, { digest, audience: 'edge-mcp', projectId: String(projectId), consent: read.consent, payload: read.payload, lengthen }, signal);
            return worked(searched.answer, searched.coreCalls);
        }
        // The ingest: its payload by the edge's reader, the consent masked alone; its key and its memory id minted here, a new pair at each call,
        // since no replica keeps a call: a host's retry is another write.
        const { projectId, spaceId, ...body } = args;
        const minted = mintedPair();
        const read = readEdgeIngest({ ...MCP_WRITING, ...body, memoryId: minted.memoryId });
        if (!read.ok) return { result: answeredResult(read.answer, toolArgumentsStep(String(tool.definition.name))), coreCalls: 0 };
        const ingested = await edgeIngest(options.work, {
            digest, audience: 'edge-mcp', projectId: String(projectId), spaceId: String(spaceId), idempotencyKey: minted.idempotencyKey, payload: read.payload as IngestPayload,
            ...(clock === undefined ? {} : { clock }),
        }, signal);
        return worked(ingested.answer, ingested.coreCalls);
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
            const version = headerValue(headers, 'mcp-protocol-version');
            if (version === undefined) return done(rpcError(400, undefined, RPC.headerMismatch, HOSTED_REFUSALS.versionHeader, { supported: [MCP_REVISION] }));
            if (version !== MCP_REVISION) return done(rpcError(400, undefined, RPC.unsupportedProtocolVersion, MCP_REFUSALS.version, { supported: [MCP_REVISION], requested: versionRequested(version) }));
            const read = await request.body();
            if (!read.ok) return done(rpcRefusal(read.answer));
            const message = read.value as { readonly jsonrpc?: unknown; readonly id?: unknown; readonly method?: unknown; readonly params?: unknown };
            if (message === null || typeof message !== 'object' || Array.isArray(message)) return done(rpcError(400, undefined, RPC.invalidRequest, MCP_REFUSALS.notObject));
            const id = isRequestId(message.id) ? message.id : undefined;
            request.identify?.(id);
            if (message.jsonrpc !== '2.0' || typeof message.method !== 'string') return done(rpcError(400, id, RPC.invalidRequest, MCP_REFUSALS.notJsonRpc));
            /** A method no other call admits answered once the credential holds for edge-mcp: its read alone, one call; else its refusal. */
            const admitted = async (answer: () => EdgeAnswer, at?: string | number) => {
                const read = await edgeCredential(options.work, { digest: credential.digest, audience: 'edge-mcp' }, signal);
                if (read.answer.status === 200) return done(answer(), read.coreCalls);
                if (read.answer.status === 401) return done(reauthorize(read.answer), read.coreCalls);
                return done(rpcRefusal(read.answer, at), read.coreCalls);
            };
            // A notification: nothing to answer but its acceptance, and this revision's host sends none on HTTP.
            if (message.id === undefined) return admitted(() => ({ status: 202 }));
            if (id === undefined) return done(rpcError(400, undefined, RPC.invalidRequest, MCP_REFUSALS.id));
            const { method } = message;
            if (method === 'initialize') {
                const requested = versionRequested((message.params as { readonly protocolVersion?: unknown } | null | undefined)?.protocolVersion);
                return done(rpcError(400, id, RPC.unsupportedProtocolVersion, MCP_REFUSALS.initialize, { supported: [MCP_REVISION], requested }));
            }
            const params = (message.params ?? {}) as Readonly<Record<string, unknown>>;
            const meta = params !== null && typeof params === 'object' ? params._meta as Readonly<Record<string, unknown>> | undefined : undefined;
            const metaVersion = meta?.['io.modelcontextprotocol/protocolVersion'];
            const capabilities = meta?.['io.modelcontextprotocol/clientCapabilities'];
            if (typeof metaVersion !== 'string' || capabilities === null || typeof capabilities !== 'object') return done(rpcError(400, id, RPC.invalidParams, MCP_REFUSALS.meta, { supported: [MCP_REVISION] }));
            if (metaVersion !== version) return done(rpcError(400, id, RPC.headerMismatch, HOSTED_REFUSALS.versionMeta, { supported: [MCP_REVISION] }));
            if (headerValue(headers, 'mcp-method') !== method) return done(rpcError(400, id, RPC.headerMismatch, HOSTED_REFUSALS.method));
            if (method === 'tools/call' && mcpName(headers) !== params.name) return done(rpcError(400, id, RPC.headerMismatch, HOSTED_REFUSALS.name));
            if (method === 'server/discover') {
                return admitted(() => rpcAnswer(200, { id, result: { resultType: 'complete', supportedVersions: [MCP_REVISION], capabilities: { tools: {} }, ttlMs: TTL_MS, cacheScope: 'public', _meta: serverInfo } }), id);
            }
            if (method === 'tools/list') {
                return admitted(() => rpcAnswer(200, { id, result: { resultType: 'complete', tools: tools.map((tool) => tool.definition), ttlMs: TTL_MS, cacheScope: 'public', _meta: serverInfo } }), id);
            }
            if (method === 'tools/call') {
                const called = await callTool(params, credential.digest, request.lengthen, signal, request.clock);
                if ('error' in called) return done(called.error.rpc === true ? { ...called.error, body: { ...(called.error.body as object), id } } : called.error, called.coreCalls);
                return done({
                    ...rpcAnswer(200, { id, result: called.result }), ...(called.refusal === undefined ? {} : { refusal: called.refusal }),
                    ...(called.released === undefined ? {} : { released: called.released }),
                }, called.coreCalls);
            }
            return done(rpcError(404, id, RPC.methodNotFound, MCP_REFUSALS.method));
        },
    });
}
