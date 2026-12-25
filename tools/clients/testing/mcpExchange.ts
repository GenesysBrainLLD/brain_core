// A host's exchange with the local MCP server in this process (apps/cli/src/mcp/server.ts), as a stdio host has it: each request sent once the
// one before it is answered, a notification at once, the stdin closed after the last. What the suites of the server's eras and of its list
// drive it with; the server as a process of its own is tools/clients/mcp.test.ts's.

import { serveMcp, type McpHost } from '../../../apps/cli/src/mcp/server.ts';

/** A message as a host writes it: JSON-RPC's, or anything a line can hold. */
export type Sent = Readonly<Record<string, unknown>>;
/** What a request was answered with: the message, and its line as it was written. */
export type Answered = {
    readonly line: string;
    readonly result?: Readonly<Record<string, unknown>>;
    readonly error?: { readonly code: number; readonly message: string; readonly data: Readonly<Record<string, unknown>> };
};

/** The answers to `messages`, by their ids, from a server of `client`. */
export async function exchanged(messages: readonly Sent[], client: McpHost['client'], over: Partial<McpHost> = {}): Promise<ReadonlyMap<unknown, Answered>> {
    const answers = new Map<unknown, Answered>();
    const waiting = new Map<unknown, () => void>();
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, client, ...over,
        out: (line) => {
            const { id, ...message } = JSON.parse(line) as { readonly id?: unknown } & Omit<Answered, 'line'>;
            answers.set(id, { ...message, line });
            waiting.get(id)?.();
        },
        lines: async function* () {
            for (const message of messages) {
                const answered = message.id === undefined ? null : new Promise<void>((resolve) => { waiting.set(message.id, resolve); });
                yield JSON.stringify(message);
                await answered;
            }
        },
    });
    return answers;
}
