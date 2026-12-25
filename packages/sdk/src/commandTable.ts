// The shape of the tables of the CLI's commands and the local MCP server's tools (generatedCommands.ts), beside table.ts's of the operations
// they run on: what the generator writes (tools/clients/generate.ts) and those two read. The SDK's own modules read neither.

import type { TableJson } from './table.ts';

/** An output of a CLI command, as the CLI's view declares it (packages/surface/emitted/cli.json). */
export type CliOutput = {
    readonly status: string;
    readonly kind: 'response' | 'projection' | 'empty' | 'decrypted';
    readonly omit?: readonly string[];
    readonly store?: { readonly kinds: readonly string[]; readonly default: string; readonly fileFlag?: string };
    /** What a projection prints, a schema of its own: the response's members but the secrets, and `stored`. */
    readonly stdout?: TableJson;
    /** For an answer encrypted for a reply key: its profile and where the key travels, the projection made of the plaintext opened. */
    readonly reply?: { readonly profile: string; readonly replyKey: { readonly in: string; readonly property?: string; readonly member?: string } };
};

/** A command of the CLI over an operation the core serves. */
export type CliCommandView = { readonly command: string; readonly operationId: string; readonly session: 'data' | 'admin' | 'any' | null; readonly outputs: readonly CliOutput[] };

/** A command of the CLI's own, calling no operation but the exchange `gb --admin` opens its session with. */
export type LocalCommandView = {
    readonly command: string;
    /** The line it reads, each flag it takes: what its help says it takes. */
    readonly usage: string;
    readonly description: string;
    /** What its user does once it ran. */
    readonly nextStep: string;
    readonly calls: string | null;
    readonly use: string | null;
    readonly stores: readonly string[];
};

/** A tool of the local MCP server, as the MCP view declares it (packages/surface/emitted/mcp.json), and what its call asks of a key. */
export type McpToolView = {
    readonly name: string;
    readonly description: string;
    readonly operationId: string;
    /** What a key's operations must hold for the core to take the tool's call; null where a live key is enough. */
    readonly keyOperation: string | null;
    readonly annotations: TableJson;
    readonly inputSchema: TableJson;
    readonly outputSchema: TableJson;
};
