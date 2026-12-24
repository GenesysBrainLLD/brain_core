// The revisions of MCP both servers speak, the local one (apps/cli/src/mcp/server.ts) and the hosted one (services/masker/src/edge/mcp/server.ts),
// and how each tells which one a message is of: a server of both eras (MCP 2026-07-28, basic/versioning, "Backward Compatibility with
// Initialization-Based Versions"). Today's revision is stateless, and each of its requests names it in its _meta; an older one is opened with
// `initialize`, and none of its messages names it there. The revision chooses how a message is read and how its answer is dressed, and nothing
// below it knows which it was: each server has one path to each tool. It imports nothing.

/** Today's revision: each request names it, with the client's capabilities, in its _meta, and no request opens the server. */
export const MCP_REVISION = '2026-07-28';

/** The older revisions, which a host opens with `initialize`, the newest first. */
export const MCP_OLDER_REVISIONS: readonly string[] = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);

/** Every revision both servers speak, the newest first: what the MCP view, server/discover and the refusal of any other list. */
export const MCP_REVISIONS: readonly string[] = Object.freeze([MCP_REVISION, ...MCP_OLDER_REVISIONS]);

/** What a server says it is: its name and its release. */
export type McpServerInfo = { readonly name: string; readonly version: string };

/** What a server has for a host, whatever the revision: tools, and no word of a list that changed (`listChanged`), which a host asks again. */
export const MCP_CAPABILITIES = Object.freeze({ tools: Object.freeze({}) });

type Members = Readonly<Record<string, unknown>>;

/** A value's members where it is an object, none otherwise. */
const members = (value: unknown): Members => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Members : {});

/** The member of a request's _meta that names its revision, as every request of today's does and none of an older one's. */
const REVISION_MEMBER = 'io.modelcontextprotocol/protocolVersion';

/** Whether a message's params name a revision in their _meta. */
export const namesRevision = (params: unknown): boolean => Object.hasOwn(members(members(params)._meta), REVISION_MEMBER);

/** The revision a message's params name in their _meta, as written there; undefined where they name none. */
export const revisionNamed = (params: unknown): unknown => members(members(params)._meta)[REVISION_MEMBER];

/**
 * What an `initialize` is answered: the revision it asks for where that is one of the older ones, else the newest of them, which the host
 * takes or leaves (2025-11-25, basic/lifecycle, "Version Negotiation"), with what the server has and is. Null where it asks for none.
 */
export function initialized(params: unknown, serverInfo: McpServerInfo): Members | null {
    const asked = members(params).protocolVersion;
    if (typeof asked !== 'string') return null;
    return { protocolVersion: MCP_OLDER_REVISIONS.includes(asked) ? asked : MCP_OLDER_REVISIONS[0], capabilities: MCP_CAPABILITIES, serverInfo };
}

/**
 * A result as today's revision sends it: complete, with whether and how long a host may keep it, and the server's name in its _meta. An older
 * revision's is the result alone: its schemas know neither of the first two, and its server is named once, by the answer to its `initialize`.
 */
export const todaysResult = (result: Members, serverInfo: McpServerInfo, kept: Members = {}): Members =>
    ({ resultType: 'complete', ...result, ...kept, _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo } });
