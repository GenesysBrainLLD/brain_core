// What both MCP servers, the local one (apps/cli/src/mcp/server.ts) and the hosted one (services/masker/src/edge/mcp/server.ts), read of a
// message the same way: the id its answer says back, as its host wrote it; and which of the revisions both speak it is of, as a server of
// both eras tells (MCP 2026-07-28, basic/versioning, "Backward Compatibility with Initialization-Based Versions"). Today's revision is
// stateless, and each of its requests names it in its _meta; an older one is opened with `initialize`, and none of its messages names it
// there. The revision chooses how a message is read and how its answer is dressed, and nothing below it knows which it was: each server has
// one path to each tool. It imports nothing.

/** Today's revision: each request names it, with the client's capabilities, in its _meta, and no request opens the server. */
export const MCP_REVISION = '2026-07-28';

/** The older revisions, which a host opens with `initialize`, the newest first. */
export const MCP_OLDER_REVISIONS: readonly string[] = Object.freeze(['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']);

/** Every revision both servers speak, the newest first: what the MCP view, server/discover and the refusal of any other list. */
export const MCP_REVISIONS: readonly string[] = Object.freeze([MCP_REVISION, ...MCP_OLDER_REVISIONS]);

/**
 * How long a write's ids are one write's, for the same call of an MCP server: a host gives a call up past its own timeout, a minute in the common
 * SDKs, and its model asks again within its turn, so five minutes find the job of a retry whose answer was lost; two writes meant alike merge
 * within them, and the core keeps the key's job a day, longer. The local server keeps the ids it minted so long (apps/cli/src/mcp/server.ts), the
 * hosted one draws them of the call (services/masker/src/edge/mcp/sameCall.ts).
 */
export const MCP_KEEPS_SECONDS = 300;

/** What a server says it is: its name and its release. */
export type McpServerInfo = { readonly name: string; readonly version: string };

/** What a server has for a host, whatever the revision: tools, and no word of a list that changed (`listChanged`), which a host asks again. */
export const MCP_CAPABILITIES = Object.freeze({ tools: Object.freeze({}) });

type Members = Readonly<Record<string, unknown>>;

/** A value's members where it is an object, none otherwise. */
const members = (value: unknown): Members => (value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Members : {});

/** A message as a server reads it: what JSON.parse makes of its text, and the text, where a number stands as its host wrote it. */
export type McpRead = { readonly message: unknown; readonly text: string };

/** A message's text read, or what JSON.parse throws of a text that is no JSON. */
export const readMessage = (text: string): McpRead => ({ message: JSON.parse(text) as unknown, text });

/**
 * The text a member of an object stands as in `text`, the object's own, which JSON.parse has read: the last of its name, as JSON.parse takes it;
 * null where it holds none. One walk of the text, a nested value passed by its brackets, which costs about what the parse did: the hosted server
 * reads a message before its credential, and a reviver, called at each value, would let whoever has none make it cost many times as much.
 */
function memberText(text: string, name: string): string | null {
    let [depth, key, from]: [number, string, number | null] = [0, '', null];
    let found: string | null = null;
    for (let at = 0; at < text.length; at += 1) {
        const unit = text[at];
        if (unit === '"') {
            const start = at;
            for (at += 1; text[at] !== '"'; at += 1) if (text[at] === '\\') at += 1;
            if (depth === 1 && from === null) key = text.slice(start, at + 1);
        } else if (unit === '{' || unit === '[') {
            depth += 1;
        } else if (unit === ':') {
            if (depth === 1) from = at + 1;
        } else if (unit === ',' || unit === '}' || unit === ']') {
            if (depth === 1 && from !== null) {
                if (key === `"${name}"` || (key.includes('\\') && JSON.parse(key) === name)) found = text.slice(from, at).trim();
                from = null;
            }
            if (unit !== ',') depth -= 1;
        }
    }
    return found;
}

/** JSON.rawJSON, which the lib this tree compiles against does not declare yet (Node 24 has it): a value JSON writes as the text given. */
const rawJson = (JSON as unknown as { readonly rawJSON: (text: string) => unknown }).rawJSON;

/**
 * The id a message holds at `path` -- its request's own, `id`, or the one a cancellation names, `params.requestId` --, as an answer writes it
 * back: a string, or a number in its host's own digits, which a double does not keep: it reads 9007199254740993, 1e-400 and 1.0 as
 * 9007199254740992, 0 and 1. Undefined for what is no id a request may carry (RequestId): any other value, or a number JSON reads as no
 * finite one, 1e400, and would write as null.
 */
export function idWritten({ message, text }: McpRead, ...path: readonly string[]): unknown {
    const id = path.reduce((at, name) => members(at)[name], message);
    if (typeof id !== 'number' || !Number.isFinite(id)) return typeof id === 'string' ? id : undefined;
    return rawJson(path.reduce((at, name) => memberText(at, name) ?? '', text));
}

/** The members of a request's _meta that name its revision, as every request of today's does and none of an older one's, and its client's capabilities. */
const REVISION_MEMBER = 'io.modelcontextprotocol/protocolVersion';
const CAPABILITIES_MEMBER = 'io.modelcontextprotocol/clientCapabilities';

/** Whether a message's params name a revision in their _meta. */
export const namesRevision = (params: unknown): boolean => Object.hasOwn(members(members(params)._meta), REVISION_MEMBER);

/** The revision a message's params name in their _meta, as written there; undefined where they name none. */
export const revisionNamed = (params: unknown): unknown => members(members(params)._meta)[REVISION_MEMBER];

/** The revision a request names in its _meta as one of today's must, a text with its client's capabilities beside it; null where either is not there. */
export function revisionCarried(params: unknown): string | null {
    const [revision, capabilities] = [revisionNamed(params), members(members(params)._meta)[CAPABILITIES_MEMBER]];
    return typeof revision === 'string' && capabilities !== null && typeof capabilities === 'object' ? revision : null;
}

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
