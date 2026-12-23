// A relay between a suite's client and the server that holds, loses and counts what crosses it, as a network late with it or that drops it would, no
// sleep standing for either. It holds each new connection before any of its bytes reach the server, so that a request ends while the pool still opens
// the one its statement waits for; or the cancel requests alone, each a connection of its own whose first packet is a CancelRequest; a session's
// message that holds a text, or the Sync after a statement that does, its implicit transaction left open and its locks held, each with what follows it
// on that session; and an answer of the server's that holds a text, with what follows it there. It loses such an answer, the session closed as it
// comes, the server having done what it answers: the client's side with a FIN, never a reset, which postgres.js 3.4.9 takes, an answer unread on its
// socket, for a close already handled, the ROLLBACK its transaction queued then waiting until its request ends. It counts the connections, the
// client's round trips -- a client writing after the server has answered it -- and, when asked, the length of each Bind a session sends, as the
// server reads it.

import { connect, createServer, type AddressInfo, type Socket } from 'node:net';

export type HeldRelay = {
    /** A URL to the relay, for the database `databaseUrl` names. */
    readonly url: string;
    /** Whether the connections that reach the relay from now on are held: every one, or the cancel requests alone. */
    hold(on: boolean): void;
    /** Lets every held connection, and every held message, through, in the order it came; how many. */
    release(): number;
    /**
     * Resets every held connection, and every session with a message held, as a network that drops it would: its client
     * sees ECONNRESET; how many.
     */
    reset(): number;
    /**
     * Resolves when the next message that holds the text the relay was given is held; with `holdingSync`, once its statement has run and
     * the server has answered it -- its Sync held, never at its Execute passed on, before the server has run it. Rejects, naming the statement,
     * where it came behind another its session has not had answered: the server answers that one first, no word that this one ran.
     */
    nextHeld(): Promise<void>;
    /**
     * Resolves once every connection let through from a hold has closed: for a cancel request, once the server has
     * answered it, which it does by closing the connection after it has signalled the backend the request names.
     */
    drained(): Promise<void>;
    /** Resolves when the next connection reaches the relay, held or not. */
    nextAccepted(): Promise<void>;
    /**
     * Arms the relay to lose the next answer of the server that holds `text`, once, on whichever session it comes: that session closed,
     * on the client's side with a FIN and on the server's, as a network that dropped it, where the server has done what the answer says.
     * Resolves once it is lost.
     */
    loseNextAnswer(text: string): Promise<void>;
    /**
     * Arms the relay to hold, from the server's next answer that holds `text` on, what the server sends on that answer's session, as a network
     * late with it. Resolves once that answer has come whole -- what it answers done, its client not having heard --, with what lets it through.
     */
    holdNextAnswer(text: string): Promise<() => void>;
    /**
     * What reached the relay: the sessions -- connections that open one --, the cancel requests, and the client's round
     * trips, the times it wrote on a connection after the server had written on it.
     */
    counts(): { readonly connections: number; readonly cancels: number; readonly roundTrips: number };
    /**
     * With `countingBinds`, each Bind the sessions sent, in order: the first characters of the statement its session last
     * parsed, and its length word, as the server reads it against its bound on a message.
     */
    binds(): ReadonlyArray<{ readonly statement: string; readonly bytes: number }>;
    close(): Promise<void>;
};

export type HeldRelayOptions = {
    /** What `hold(true)` holds: every new connection (the default), or the cancel requests alone. */
    readonly holding?: 'every' | 'cancel';
    /** And, while `hold(true)`, a session's message that holds this text, with what follows it on that session. */
    readonly holdingText?: string;
    /**
     * Or, while `hold(true)`, the Sync after the Execute of a statement whose Parse holds this text, with what follows it on that session: the
     * statement run in the server's own time, its implicit transaction left open (`nextHeld`, once the server has answered its Execute). With it,
     * no connection is ever held, and a session whose Sync the suite released goes on unread.
     */
    readonly holdingSync?: string;
    /** And the Binds the sessions send, measured (`binds`): their messages read one by one, as with `holdingSync`. */
    readonly countingBinds?: boolean;
};

/** The code a CancelRequest carries after its length, 16 (PostgreSQL's protocol, 55.7). */
const CANCEL_REQUEST_CODE = 80877102;

/** Whether what the server sent ends with its answer's last message, a ReadyForQuery: its type's byte, its length, the transaction's state. */
function endsReady(sent: readonly Buffer[]): boolean {
    const last = Buffer.concat(sent).subarray(-6);
    return last.length === 6 && last[0] === 'Z'.charCodeAt(0) && last.readInt32BE(1) === 5;
}

/** A Flush message: its type's byte and its length (PostgreSQL's protocol, 55.7). */
const FLUSH = Buffer.from([0x48, 0, 0, 0, 4]);

/** The codes of the requests a client may send before its startup message, an SSLRequest and a GSSENCRequest. */
const ENCRYPTION_REQUEST_CODES: ReadonlySet<number> = new Set([80877103, 80877104]);

export async function heldRelay(databaseUrl: string, options: HeldRelayOptions = {}): Promise<HeldRelay> {
    const target = new URL(databaseUrl);
    const sockets = new Set<Socket>();
    const held: Array<() => void> = [];
    const heldSockets = new Map<() => void, Socket>();
    const accepting: Array<() => void> = [];
    const heldText = options.holdingText === undefined ? null : Buffer.from(options.holdingText, 'utf8');
    const syncText = options.holdingSync === undefined ? null : Buffer.from(options.holdingSync, 'utf8');
    const framing = syncText !== null || options.countingBinds === true;
    const binds: Array<{ readonly statement: string; readonly bytes: number }> = [];
    const heldMessages: Array<() => void> = [];
    const heldMessageSockets = new Map<() => void, Socket>();
    const holdingMessages: Array<{ readonly resolve: () => void; readonly reject: (refused: Error) => void }> = [];
    // A statement refused its hold before a lesson asked for it: what its next nextHeld rejects with.
    const refusals: Error[] = [];
    const refuse = (refused: Error) => {
        const waiting = holdingMessages.splice(0);
        if (waiting.length === 0) refusals.push(refused);
        for (const { reject } of waiting) reject(refused);
    };
    const releasedOpen = new Set<Socket>();
    const draining: Array<() => void> = [];
    const settleDrained = () => { if (releasedOpen.size === 0) for (const resolve of draining.splice(0)) resolve(); };
    // The answer to lose, once armed, and who waits for its loss.
    let losing: { readonly text: Buffer; readonly lost: () => void } | null = null;
    // The answer to hold, once armed, and who waits for it to be held.
    let delaying: { readonly text: Buffer; readonly held: (letThrough: () => void) => void } | null = null;
    let holding = false;
    let connections = 0;
    let cancels = 0;
    let roundTrips = 0;
    const relay = createServer((client) => {
        // A reply from the statement log can reach this relay in several parts.
        client.setNoDelay(true);
        sockets.add(client);
        const early: Buffer[] = [];
        let upstream: Socket | null = null;
        let decided = false;
        let answered = false;
        // What the server sent on this session since an answer of it was held, and who waits for that answer to come whole.
        let late: Buffer[] | null = null;
        let whole: (letThrough: () => void) => void = () => {};
        const end = () => {
            client.destroy();
            upstream?.destroy();
            if (releasedOpen.delete(client)) settleDrained();
        };
        const toClient = (chunk: Buffer) => {
            answered = true;
            client.write(chunk);
        };
        const open = () => {
            if (client.destroyed) return;
            upstream = connect(Number(target.port || 5432), target.hostname.replace(/^\[|\]$/g, ''));
            sockets.add(upstream);
            // What came before the server's connection was open goes through the framing too, the startup message first among it, so that
            // the framing never reads a later message as a startup.
            for (const chunk of early.splice(0)) {
                if (framing && !unread) framed(chunk);
                else upstream.write(chunk);
            }
            upstream.on('data', (chunk: Buffer) => {
                if (framing) answeredRun(chunk);
                if (losing !== null && chunk.includes(losing.text)) {
                    const { lost } = losing;
                    losing = null;
                    client.destroy();
                    upstream?.destroy();
                    lost();
                    return;
                }
                if (delaying !== null && chunk.includes(delaying.text)) {
                    late = [];
                    whole = delaying.held;
                    delaying = null;
                }
                if (late === null) return toClient(chunk);
                late.push(chunk);
                if (!endsReady(late)) return;
                whole(() => {
                    const sent = late ?? [];
                    late = null;
                    for (const each of sent) toClient(each);
                });
            });
            upstream.on('close', end).on('error', end);
        };
        const decide = (hold: boolean) => {
            decided = true;
            if (!hold) {
                open();
                return;
            }
            const letThrough = () => {
                if (!client.destroyed) releasedOpen.add(client);
                open();
            };
            held.push(letThrough);
            heldSockets.set(letThrough, client);
        };
        let head = Buffer.alloc(0);
        let kind: 'cancel' | 'session' | null = null;
        // A message held, and what came after it on this session, written on when the suite releases it.
        let paused: Buffer[] | null = null;
        // With a Sync to hold, the session's messages read one by one, whatever chunks carry them: the requests before its
        // startup message, the startup message, then each typed message; a session released goes on unread.
        let pending = Buffer.alloc(0);
        let startup = true;
        let marked = false;
        let executed = false;
        let unread = false;
        // The server's side, read one message at a time while the client's is framed: a byte for each encryption request before the startup,
        // then typed messages. Whether the held statement's Execute has been answered -- its CommandComplete, an ErrorResponse, an
        // EmptyQueryResponse or a PortalSuspended --, and whether a held Sync waits for that answer to say its statement ran.
        let serverSkip = 0;
        let serverPending = Buffer.alloc(0);
        let running = false;
        let ran = false;
        let awaitingRun = false;
        // What the session has sent and the server not yet answered: Syncs and Queries its ReadyForQuery has not met, and Executes since its
        // last Sync. A statement held behind any is refused: the server's answer to what came before would be read as its run.
        let unanswered = 0;
        let executes = 0;
        const resolveHeld = () => { for (const { resolve } of holdingMessages.splice(0)) resolve(); };
        const answeredRun = (chunk: Buffer) => {
            serverPending = Buffer.concat([serverPending, chunk]);
            const skipped = Math.min(serverSkip, serverPending.length);
            serverSkip -= skipped;
            serverPending = serverPending.subarray(skipped);
            while (serverPending.length >= 5 && serverPending.length >= 1 + serverPending.readInt32BE(1)) {
                const type = String.fromCharCode(serverPending[0]);
                serverPending = serverPending.subarray(1 + serverPending.readInt32BE(1));
                if (type === 'Z' && unanswered > 0) unanswered -= 1;
                if (!running || !'CEIs'.includes(type)) continue;
                running = false;
                ran = true;
                if (awaitingRun) {
                    awaitingRun = false;
                    resolveHeld();
                }
            }
        };
        // The text each statement of the session was parsed with, by its name: a Bind names the statement it binds, which a
        // prepared one parsed long before; and the last one parsed.
        const parsed = new Map<string, string>();
        let statement = '';
        const framed = (chunk: Buffer) => {
            pending = Buffer.concat([pending, chunk]);
            for (;;) {
                if (startup) {
                    if (pending.length < 8 || pending.length < pending.readInt32BE(0)) return;
                    const length = pending.readInt32BE(0);
                    const code = pending.readInt32BE(4);
                    upstream!.write(pending.subarray(0, length));
                    pending = pending.subarray(length);
                    if (ENCRYPTION_REQUEST_CODES.has(code)) serverSkip += 1;
                    else startup = false;
                    continue;
                }
                if (pending.length < 5 || pending.length < 1 + pending.readInt32BE(1)) return;
                const end = 1 + pending.readInt32BE(1);
                const type = String.fromCharCode(pending[0]);
                if (type === 'P') {
                    // Its statement's name, ended by a zero byte, then its text, ended by another.
                    const text = pending.indexOf(0, 5) + 1;
                    statement = pending.toString('utf8', text, Math.min(pending.indexOf(0, text), text + 80));
                    parsed.set(pending.toString('utf8', 5, text - 1), statement);
                    marked = syncText !== null && pending.subarray(0, end).includes(syncText);
                    executed = false;
                }
                if (type === 'B') {
                    // Its portal's name, then its statement's, each ended by a zero byte.
                    const named = pending.indexOf(0, 5) + 1;
                    binds.push({ statement: parsed.get(pending.toString('utf8', named, pending.indexOf(0, named))) ?? '', bytes: pending.readInt32BE(1) });
                }
                if (type === 'E' && marked && holding && (unanswered > 0 || executes > 0)) {
                    marked = false;
                    refuse(new Error(`the relay holds no Sync of "${statement}": its session sent it behind another the server has not answered`));
                } else if (type === 'E' && marked && holding) {
                    executed = true;
                    running = true;
                    ran = false;
                }
                if (type === 'S' && executed) {
                    executed = false;
                    paused = [pending];
                    pending = Buffer.alloc(0);
                    const letThrough = () => {
                        unread = true;
                        for (const each of paused ?? []) upstream?.write(each);
                        paused = null;
                    };
                    heldMessages.push(letThrough);
                    heldMessageSockets.set(letThrough, client);
                    // The server writes its answers out at a Sync or a Flush, and the driver sends none between its Execute and its Sync
                    // (postgres 3.4.9, src/connection.js, ExecuteUnnamed): a Flush in the Sync's place, which asks for no answer of its
                    // own, has the server's answer to the Execute come once the statement has run.
                    upstream!.write(FLUSH);
                    if (ran) resolveHeld();
                    else awaitingRun = true;
                    return;
                }
                if (type === 'E') executes += 1;
                if (type === 'S' || type === 'Q') {
                    unanswered += 1;
                    executes = 0;
                }
                upstream!.write(pending.subarray(0, end));
                pending = pending.subarray(end);
            }
        };
        client.on('data', (chunk: Buffer) => {
            if (answered) roundTrips++;
            answered = false;
            // The first eight bytes say what the connection is: its first packet's length and code.
            if (kind === null) {
                head = Buffer.concat([head, chunk]);
                if (head.length >= 8) {
                    kind = head.readInt32BE(0) === 16 && head.readInt32BE(4) === CANCEL_REQUEST_CODE ? 'cancel' : 'session';
                    if (kind === 'cancel') cancels++;
                    else connections++;
                }
            }
            if (paused !== null) {
                paused.push(chunk);
                return;
            }
            if (upstream && heldText !== null && holding && chunk.includes(heldText)) {
                paused = [chunk];
                const letThrough = () => {
                    for (const each of paused ?? []) upstream?.write(each);
                    paused = null;
                };
                heldMessages.push(letThrough);
                heldMessageSockets.set(letThrough, client);
                for (const { resolve } of holdingMessages.splice(0)) resolve();
                return;
            }
            if (upstream && framing && !unread) {
                framed(chunk);
                return;
            }
            if (upstream) {
                upstream.write(chunk);
                return;
            }
            early.push(chunk);
            if (!decided && kind !== null && options.holding === 'cancel') decide(holding && kind === 'cancel');
        });
        client.on('close', end).on('error', end);
        if (options.holding !== 'cancel') decide(holding && !framing);
        for (const resolve of accepting.splice(0)) resolve();
    });
    await new Promise<void>((resolve) => relay.listen(0, '127.0.0.1', resolve));
    const url = new URL(databaseUrl);
    url.hostname = '127.0.0.1';
    url.port = String((relay.address() as AddressInfo).port);
    return {
        url: url.toString(),
        hold: (on) => { holding = on; },
        release: () => {
            const all = [...held.splice(0), ...heldMessages.splice(0)];
            for (const open of all) open();
            return all.length;
        },
        reset: () => {
            const connections = held.splice(0);
            for (const letThrough of connections) heldSockets.get(letThrough)?.resetAndDestroy();
            const messages = heldMessages.splice(0);
            for (const letThrough of messages) heldMessageSockets.get(letThrough)?.resetAndDestroy();
            return connections.length + messages.length;
        },
        nextHeld: () => {
            const refused = refusals.shift();
            return refused !== undefined ? Promise.reject(refused) : new Promise<void>((resolve, reject) => { holdingMessages.push({ resolve, reject }); });
        },
        drained: () => new Promise<void>((resolve) => {
            draining.push(resolve);
            settleDrained();
        }),
        nextAccepted: () => new Promise<void>((resolve) => { accepting.push(resolve); }),
        loseNextAnswer: (text) => new Promise<void>((resolve) => { losing = { text: Buffer.from(text, 'utf8'), lost: resolve }; }),
        holdNextAnswer: (text) => new Promise((resolve) => { delaying = { text: Buffer.from(text, 'utf8'), held: resolve }; }),
        counts: () => ({ connections, cancels, roundTrips }),
        binds: () => [...binds],
        close: () => new Promise<void>((resolve) => {
            for (const socket of sockets) socket.destroy();
            relay.close(() => resolve());
        }),
    };
}
