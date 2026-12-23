// The server's own log of the statements a client sends, and of the details it writes beside them -- a statement's parameters --, read by a suite.
//
// The server's statement log reaches a test as notices: a superuser session with log_statement set to all and
// client_min_messages to log is sent each line the server logs for it. The product's client drops every notice, by
// design (packages/db/src/index.ts), so its session is reached through a relay that reads them off the wire, in the
// clear, on their way to it. The client is expected to open in the clear, which the product's client does unless its
// URL asks for TLS, and the URL's user must be a superuser, as the installing role the suites connect as is: only a
// superuser may set log_statement for a session. One relay for every suite that counts statements.

import { Buffer } from 'node:buffer';
import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

export type StatementLog = {
    /** A URL to the relay, asking the server for its statement log, for the database `databaseUrl` names. */
    readonly url: string;
    /** The statements the server logged for the relay's sessions, in order: their text, never their parameters. */
    readonly statements: () => string[];
    /** The details the server logged beside them, in order: an extended query's parameters, as the server writes them, among them. */
    readonly details: () => string[];
    /** Each statement with the detail of its own notice, its parameters where it has them: what a suite reads one statement's values from. */
    readonly logged: () => Array<{ readonly statement: string; readonly detail: string }>;
    clear(): void;
    /**
     * Resolves once the statements read so far hold `holds`: at once if they do, else at the notice that makes them. A session's
     * statement reaches the suite on the relay's socket, which nothing orders against another socket's answer -- a lock's wait read
     * on the server, say --: a suite that must have read a statement before it counts others waits here, never on a clock.
     */
    until(holds: (statements: readonly string[]) => boolean): Promise<void>;
    close(): Promise<void>;
};

/** One field of a NoticeResponse body: a code byte, then a string ended by a zero byte. */
function field(body: Buffer, code: string): string {
    for (let at = 0; at < body.length && body[at] !== 0;) {
        const end = body.indexOf(0, at + 1);
        if (end < 0) break;
        if (body[at] === code.charCodeAt(0)) return body.toString('utf8', at + 1, end);
        at = end + 1;
    }
    return '';
}

/**
 * A relay to the server `databaseUrl` names that keeps the messages of the notices the server sends, and a URL to it
 * that asks the server for its statement log. Every message the server sends is a type byte and a length that counts
 * itself; a notice is 'N'.
 */
export async function statementLog(databaseUrl: string): Promise<StatementLog> {
    const server = new URL(databaseUrl);
    const notices: Array<{ readonly message: string; readonly detail: string }> = [];
    // "statement: <text>" for the simple protocol, "execute <name>: <text>" for the extended one.
    const statements = () => notices.flatMap(({ message }) => /^(?:statement|execute [^:]+): ([\s\S]*)$/.exec(message)?.slice(1) ?? []);
    const waiting: Array<{ readonly holds: (statements: readonly string[]) => boolean; readonly told: () => void }> = [];
    const tell = () => {
        for (const w of [...waiting]) {
            if (w.holds(statements())) { waiting.splice(waiting.indexOf(w), 1); w.told(); }
        }
    };
    const sockets = new Set<Socket>();
    const relay = createServer((client) => {
        // Forward every part of a reply promptly, including the notices that precede the result.
        client.setNoDelay(true);
        const upstream = connect(Number(server.port || 5432), server.hostname.replace(/^\[|\]$/g, ''));
        sockets.add(client).add(upstream);
        let pending = Buffer.alloc(0);
        upstream.on('data', (chunk: Buffer) => {
            pending = Buffer.concat([pending, chunk]);
            while (pending.length >= 5 && pending.length >= 1 + pending.readUInt32BE(1)) {
                const end = 1 + pending.readUInt32BE(1);
                if (pending[0] === 0x4e) notices.push({ message: field(pending.subarray(5, end), 'M'), detail: field(pending.subarray(5, end), 'D') });
                pending = pending.subarray(end);
            }
            if (waiting.length > 0) tell();
            client.write(chunk);
        });
        client.on('data', (chunk: Buffer) => upstream.write(chunk));
        const end = () => { client.destroy(); upstream.destroy(); };
        client.on('close', end).on('error', end);
        upstream.on('close', end).on('error', end);
    });
    await new Promise<void>((resolve) => relay.listen(0, '127.0.0.1', resolve));
    const url = new URL(databaseUrl);
    url.hostname = '127.0.0.1';
    url.port = String((relay.address() as AddressInfo).port);
    url.searchParams.set('log_statement', 'all');
    url.searchParams.set('client_min_messages', 'log');
    return {
        url: url.toString(),
        statements,
        details: () => notices.flatMap(({ detail }) => (detail === '' ? [] : [detail])),
        logged: () => notices.flatMap(({ message, detail }) => {
            const statement = /^(?:statement|execute [^:]+): ([\s\S]*)$/.exec(message)?.[1];
            return statement === undefined ? [] : [{ statement, detail }];
        }),
        clear: () => { notices.length = 0; },
        until: (holds) => new Promise<void>((resolve) => { if (holds(statements())) resolve(); else waiting.push({ holds, told: resolve }); }),
        close: () => new Promise<void>((resolve) => { for (const socket of sockets) socket.destroy(); relay.close(() => resolve()); }),
    };
}
