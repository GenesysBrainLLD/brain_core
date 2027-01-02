// The database client and its connection, for whatever owns a schema: one of three places allowed to import the ORM, with a
// service's src/schema/ and src/repositories/, and one of two allowed to import a Postgres driver (.dependency-cruiser.cjs). It
// holds no tables; the driver is `postgres`, one package and no dependency of its own. The statement policy
// below decides how every statement runs. The pool is this client's, a driver's client of one connection each, so that a request's
// statements end with the request (`forRequest`): one asked for once it has ended is never sent, one waiting for a connection leaves
// the queue, one not yet run never runs, and one the server runs is cancelled there, its connection kept until its own answer says how
// it ended (`settled`) or the policy's bound passes, then closed and never handed on. One that carries its request's time (REQUEST_TIME_LEFT)
// is waited for past that time: its own comparison on the server refuses it after that time, but for what its commit waits on
// (maskedIngest.ts, `late`). A request that ends as it should adds no statement, round trip or connection (statementPolicy.test.ts counts
// them); a statement a serialization failure or a deadlock refused is sent once more while its request lasts, and any client's that the
// rebuild of an index refused (conflictOfARebuild).

import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';

/** A schema-agnostic Drizzle client. Repositories pass it the tables they own. */
export type Database = PostgresJsDatabase;

/** A transaction handle: what `Database.transaction` passes to its callback. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Either one; a read that must see a transaction's locks is given the transaction. */
export type Executor = Database | Transaction;

/** The path the client's statements resolve names under: the catalog's, and pg_temp, which listed last is searched last for a table or a
 * type and never for a function or an operator. With extensions on the path, an operator or a function of exact types made there stands for
 * the catalog's polymorphic or coerced one in the repositories' statements whatever the path's order: an && on text[] answering false
 * empties the entity-anchor lookup, a > of a double and an integer every nearest search, a -> of two jsonb fails every statement holding
 * a -> of a literal. So a repository writes the extensions' names with their schema. Not behind the switch: the other value is that defect. */
export const SERVICE_SEARCH_PATH = 'pg_catalog, pg_temp';

/**
 * How the product's statements run on the server: whether the client prepares them, under which plan a prepared one
 * runs, how long the server lets one run, and how long the server waits on a connection that has gone silent. Each a
 * startup parameter of the connection or an option of the driver: nothing is sent per request.
 */
export type StatementPolicy = {
    /**
     * Each statement with parameters sent outside a transaction prepared on its connection, as a named statement: one round trip at each
     * run after its first, where an unnamed one costs two at every run. A transaction's statements go through the driver's transaction,
     * which this does not reach: unprepared, as Drizzle asks for one given no name.
     */
    readonly prepare: boolean;
    /**
     * The plan a prepared statement runs under: the server's own choice, which takes the generic plan once its estimate is
     * not much above the custom plans' (after five), or a custom plan at every run, planned for its parameters.
     */
    readonly planCacheMode: 'auto' | 'force_custom_plan';
    /** The longest the server lets one statement run, in milliseconds, its own bound beside a request's deadline; null for none. */
    readonly statementTimeoutMs: number | null;
    /**
     * The longest the server lets one statement wait for a lock, in milliseconds, a bound apart from its run's; null for none, as a
     * request's client has: its deadline ends a wait on a lock. A client whose statements run for no request, and may run long, sets one,
     * so that a lock another holds ends the wait at once rather than at the run's bound.
     */
    readonly lockTimeoutMs: number | null;
    /**
     * How often the server looks, while a statement runs, whether its client is still connected, in milliseconds; null
     * for never. A statement whose client has gone is ended there: one of a request that ended, whose cancel never
     * reached the server, on the connection the request closed.
     */
    readonly clientConnectionCheckIntervalMs: number | null;
    /**
     * The longest the server lets a session in a transaction wait for its client's next statement, in milliseconds; null
     * for none. Past it the server ends the session: the transaction rolls back and its locks go -- one whose COMMIT the
     * network lost, which the server would otherwise keep open until it saw its client gone.
     */
    readonly idleInTransactionSessionTimeoutMs: number | null;
    /**
     * The server's TCP keepalives on the session's connection, in whole seconds and a count: the silence before its first probe, the pause
     * between two, and how many go unanswered before it ends the session; null for the system's own. Set on its socket at login, over TCP
     * only: a Unix socket ignores them.
     */
    readonly tcpKeepalivesIdleSeconds: number | null;
    readonly tcpKeepalivesIntervalSeconds: number | null;
    readonly tcpKeepalivesCount: number | null;
    /**
     * How long a statement the server runs when its request ends is waited for, its cancel sent, in milliseconds past that end -- past its
     * request's time, for one that carries it (REQUEST_TIME_LEFT) --: then the request ends `unknown` and the connection is closed. Under
     * the HTTP boundary's grace (services/core/src/http/server.ts, DEADLINE_GRACE_MS), so that the route, not the boundary, answers.
     */
    readonly endedStatementBoundMs: number;
};

/**
 * The policy every client gets unless its caller says otherwise: not prepared, a custom plan each run, the request's deadline as a
 * statement's bound and a lock's, the client looked for every second, an idle transaction ended past a minute, TCP keepalives -- the
 * server's, startup parameters.
 */
export const STATEMENT_POLICY: StatementPolicy = Object.freeze({
    prepare: false,
    planCacheMode: 'force_custom_plan',
    statementTimeoutMs: 20_000,
    lockTimeoutMs: null,
    clientConnectionCheckIntervalMs: 1_000,
    idleInTransactionSessionTimeoutMs: 60_000,
    tcpKeepalivesIdleSeconds: 60,
    tcpKeepalivesIntervalSeconds: 10,
    tcpKeepalivesCount: 6,
    endedStatementBoundMs: 500,
});

export type DatabaseHandle = {
    readonly db: Database;
    /** The policy every statement of this client runs under. */
    readonly statements: StatementPolicy;
    /**
     * A client for one request, its statements ended with `signal` as the file's header says, each then rejecting with 57014, `settled`
     * and the server's refusal its cause, and sent once more on a serialization failure, a deadlock or an index's rebuild while it holds; `timeLeft`, what
     * REQUEST_TIME_LEFT reads. A transaction's own statements go through its connection, neither ended nor sent again.
     */
    forRequest(signal: AbortSignal, timeLeft?: () => number): Database;
    /** How the pool's connections stand, now: what each answer's line and each attempt's of the central logger hold of the pool. */
    connections(): PoolState;
    /**
     * Listens on `channel`, on a connection of its own, outside the pool: `onNotify` for each notification, and `onListen` each time the
     * listening is in force -- at its start, and again after its connection closed, the notifications sent meanwhile lost, so that the
     * caller looks again for what they announced. It listens again after LISTEN_RETRY_PAUSES_MS; resolves once the first LISTEN is in force.
     */
    listen(channel: string, handlers: ListenHandlers): Promise<Listening>;
    /**
     * `work` run on a connection of its own, outside the pool, opened for it and ended after, under the same startup parameters: what must
     * reach the server while every pooled connection is held, a closing worker's hand-back of its jobs among it.
     */
    aside<T>(work: (db: Database) => Promise<T>): Promise<T>;
    /** Ends every pooled connection, every listening and every connection aside. A process that forgets it does not exit. */
    close(): Promise<void>;
};

/** What a listening calls. Each is the caller's, and what it throws is its own. */
export type ListenHandlers = { readonly onNotify: () => void; readonly onListen: () => void };

/** A listening in force: `stop` ends it and closes its connection. */
export type Listening = { stop(): Promise<void> };

/** How the pool's connections stand at one moment. */
export type PoolState = {
    /** Connections a statement or a transaction holds, or still opening for the statement of a request that ended. */
    readonly held: number;
    /** Connections nothing holds. */
    readonly idle: number;
    /** Statements and transactions waiting for a connection. */
    readonly waiting: number;
    /**
     * Connections let go, never to be handed out again, whose closing has not ended on the client's side. A statement
     * whose cancel never reached the server runs on, on its backend, after its connection has closed, until its end or
     * the policy's bound: the server's own count says those (pg_stat_activity), not this.
     */
    readonly letGo: number;
};

export type ConnectOptions = {
    /** Pool size: the most connections the client holds at once, a closed one aside while it closes. 10 unless given. */
    readonly max?: number;
    /** The statement policy, STATEMENT_POLICY unless a field is given. */
    readonly statements?: Partial<StatementPolicy>;
    /** Arms a listening's pause before it listens again, and returns what disarms it: setTimeout's unless a test drives its own. */
    readonly timer?: (ms: number, fire: () => void) => () => void;
    /** Each connection never ended for its age, as a listening's: a client whose session holds settings of its own -- the upkeep's
     * bounds (services/core/src/repositories/upkeep.ts, boundMaintenance) -- keeps that session while it lasts. The driver's lifetime,
     * half an hour to an hour, unless given. */
    readonly ageless?: true;
};

/**
 * How long a client's end waits for a statement still on one of its connections before it closes them, in seconds: a process's clients end
 * side by side at its end, after its requests drained, within its 27 s (services/core/src/process/own.ts, END_MS).
 */
export const CLIENT_END_SECONDS = 5;

/**
 * A listening's pauses before it listens again once its connection has closed: the first, doubling at each failure up to the last. The
 * driver's own listening asks a server that refuses connections -- restarting, out of them, its database gone -- again at once, without
 * end (listening.test.ts). Provisional.
 */
export const LISTEN_RETRY_PAUSES_MS = Object.freeze({ first: 100, last: 5_000 });

/** A statement policy refused at construction: a misconfigured client is not a failed statement. */
export class StatementPolicyError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'StatementPolicyError';
    }
}

function policyOf(given: Partial<StatementPolicy> | undefined): StatementPolicy {
    const policy = { ...STATEMENT_POLICY, ...given };
    if (typeof policy.prepare !== 'boolean') throw new StatementPolicyError('a policy prepares its statements or does not');
    if (policy.planCacheMode !== 'auto' && policy.planCacheMode !== 'force_custom_plan') {
        throw new StatementPolicyError(`a prepared statement's plan is 'auto' or 'force_custom_plan', not ${String(policy.planCacheMode)}`);
    }
    millisecondsOrNone(policy.statementTimeoutMs, 'a statement timeout');
    millisecondsOrNone(policy.lockTimeoutMs, 'a lock timeout');
    millisecondsOrNone(policy.clientConnectionCheckIntervalMs, 'a client connection check interval');
    millisecondsOrNone(policy.idleInTransactionSessionTimeoutMs, 'a bound on a session idle in a transaction');
    millisecondsOrNone(policy.endedStatementBoundMs, 'a bound on a statement whose request ended');
    keepaliveOrNone(policy.tcpKeepalivesIdleSeconds, MOST_KEEPALIVE_SECONDS, 'a keepalive\'s idle time, in seconds');
    keepaliveOrNone(policy.tcpKeepalivesIntervalSeconds, MOST_KEEPALIVE_SECONDS, 'a keepalive\'s interval, in seconds');
    keepaliveOrNone(policy.tcpKeepalivesCount, MOST_KEEPALIVE_PROBES, 'a keepalive\'s count of probes');
    return Object.freeze(policy);
}

/** A setting of the server's in milliseconds, which it reads as an int: a whole number from 1 to 2147483647, or none. */
function millisecondsOrNone(value: number | null, what: string): void {
    if (value !== null && !(Number.isSafeInteger(value) && value >= 1 && value <= 2_147_483_647)) {
        throw new StatementPolicyError(`${what} is a whole number of milliseconds from 1 to 2147483647, or none: ${String(value)}`);
    }
}

/** The longest idle time and interval Linux's sockets take (MAX_TCP_KEEPIDLE, MAX_TCP_KEEPINTVL), and macOS's too. */
const MOST_KEEPALIVE_SECONDS = 32_767;

/** The most probes Linux's sockets take (MAX_TCP_KEEPCNT), and macOS's too. */
const MOST_KEEPALIVE_PROBES = 127;

/**
 * A keepalive setting the server's socket takes on every system the client meets: a whole number from 1 to `most`, or
 * none. The server reads 0 as the system's own, and keeps the system's own for a value the system refuses, with nothing
 * but a line of its log: that is the value a policy may not ask for.
 */
function keepaliveOrNone(value: number | null, most: number, what: string): void {
    if (value !== null && !(Number.isSafeInteger(value) && value >= 1 && value <= most)) {
        throw new StatementPolicyError(`${what} is a whole number from 1 to ${most}, or none: ${String(value)}`);
    }
}

/**
 * The startup parameters a client sets on every connection, read by the server once, at login: the path; the level of a statement sent outside a
 * transaction; no plan compiled (`jit`), which a server built for it does at every run of a statement estimated past 100,000, inlined and optimized
 * past 500,000; and the policy's plan, bounds, check of the client and TCP keepalives. A suite's client of the repositories is given them too.
 */
export function startupParameters(policy: StatementPolicy = STATEMENT_POLICY): Record<string, string> {
    return {
        // Sent as a parameter of each connection's startup, the path costs no statement and no round trip, and it outranks what the
        // database and the role set: services/core/db/ddl.sql sets `pg_catalog, extensions, pg_temp` on the database.
        search_path: SERVICE_SEARCH_PATH,
        // A write of one statement opens no transaction, so no BEGIN names its level (READ_COMMITTED), and answers right at that level alone: what
        // it waited for is read again, and a key another wrote meanwhile is a conflict it names, where another level refuses it, 40001.
        default_transaction_isolation: 'read committed',
        jit: 'off',
        plan_cache_mode: policy.planCacheMode,
        ...(policy.statementTimeoutMs === null ? {} : { statement_timeout: String(policy.statementTimeoutMs) }),
        ...(policy.lockTimeoutMs === null ? {} : { lock_timeout: String(policy.lockTimeoutMs) }),
        ...(policy.clientConnectionCheckIntervalMs === null ? {} : { client_connection_check_interval: String(policy.clientConnectionCheckIntervalMs) }),
        ...(policy.idleInTransactionSessionTimeoutMs === null ? {}
            : { idle_in_transaction_session_timeout: String(policy.idleInTransactionSessionTimeoutMs) }),
        ...(policy.tcpKeepalivesIdleSeconds === null ? {} : { tcp_keepalives_idle: String(policy.tcpKeepalivesIdleSeconds) }),
        ...(policy.tcpKeepalivesIntervalSeconds === null ? {} : { tcp_keepalives_interval: String(policy.tcpKeepalivesIntervalSeconds) }),
        ...(policy.tcpKeepalivesCount === null ? {} : { tcp_keepalives_count: String(policy.tcpKeepalivesCount) }),
    };
}

/** The startup parameters a URL's query may name only as the client sets them, in its spelling and with its value, a name the client does
 * not set refused whatever its value: the client's own; the three the driver sets itself, which the query would replace (postgres 3.4.9,
 * src/index.js, parseOptions; src/connection.js, StartupMessage); the bounds, the check of the client and the TCP keepalives, set by the
 * policy or not; the role a session runs as; and the options string, through which `-c` sets any of them. */
const GUARDED: readonly string[] = [
    'search_path', 'default_transaction_isolation', 'jit', 'plan_cache_mode', 'statement_timeout', 'lock_timeout', 'client_connection_check_interval', 'idle_in_transaction_session_timeout',
    'tcp_keepalives_idle', 'tcp_keepalives_interval', 'tcp_keepalives_count', 'user', 'database', 'client_encoding', 'role',
    'session_authorization', 'options',
];

const NUL = String.fromCharCode(0);

/** A parser of the driver's: a value's text to the value; one marked `array` is handed the text past its first character. */
type Parser = ((text: string) => unknown) & { array?: boolean };

/**
 * What a driver's client holds of its options that the driver's types do not name (postgres 3.4.9, src/index.js, parseOptions): its
 * parsers by type, and its record of the catalog's array types, each by its element's type.
 */
type DriverOptions = { readonly parsers: Record<string, Parser | undefined>; readonly shared: { typeArrayMap: Record<string, number> } };

/** The array types the driver leaves unread, each with its element's type, by the OIDs the catalog fixes (pg_type.dat): timestamp[], date[],
 * timestamptz[] and numeric[], which Drizzle reads as their texts on the client it is handed, setting their writing too (drizzle-orm 0.45.4,
 * postgres-js/driver.js, construct); and record[], a pseudo-type's array, outside the category by which the driver reads the catalog's array
 * types (postgres 3.4.9, src/connection.js, fetchArrayTypes). */
const LEFT_UNREAD: ReadonlyArray<readonly [array: number, element: number]> = [[1115, 1114], [1182, 1082], [1185, 1184], [1231, 1700], [2287, 2249]];

/** box[], the one array type of the catalog whose elements a semicolon parts, its element's delimiter (pg_type.dat); a comma parts the others'. */
const BOX_ARRAY = 1020;

/** Sets on a driver's client, before its first statement, how it reads every array type: an element NULL as null, every other, quoted or
 * not, at any depth, by its element type's parser on that client, as a value of that type alone reads (readArray). At a connection's first
 * connect the driver records each array type of the catalog by its element's, then sets its own reader, which hands a NULL element to that
 * parser as the text NULL (postgres 3.4.9, src/connection.js, addArrayType): the record sets the client's, which no later write replaces.
 * Those the driver leaves unread (LEFT_UNREAD) are set at once. */
export function setArrayTypes(client: postgres.Sql): void {
    const options = client.options as unknown as DriverOptions;
    const reads = (array: number, element: number | string): void => {
        const delimiter = array === BOX_ARRAY ? SEMICOLON : COMMA;
        const read: Parser = Object.assign((text: string) => readArray(text, options.parsers, element, delimiter), { array: true });
        Object.defineProperty(options.parsers, array, { get: () => read, set: () => {}, enumerable: true, configurable: true });
    };
    for (const [array, element] of LEFT_UNREAD) reads(array, element);
    options.shared.typeArrayMap = new Proxy(options.shared.typeArrayMap, {
        set: (map, element, array: number) => {
            reads(array, String(element));
            return Reflect.set(map, element, array);
        },
    });
}

/**
 * An array's dimensions as the server writes them before its elements where a subscript does not start at 1, `[0:1]={a,b}`, its first
 * bracket read: what no element holds, for one that holds a brace is quoted.
 */
const DIMENSIONS = /^-?\d+:-?\d+\](?:\[-?\d+:-?\d+\])*=\{/;

/** The characters an array's text is read by, as charCodeAt gives them: no character is made a string of its own to be compared. */
const OPEN = 123;
const CLOSE = 125;
const QUOTE = 34;
const BACKSLASH = 92;
const COMMA = 44;
const SEMICOLON = 59;
const MINUS = 45;
const ZERO = 48;
const NINE = 57;

/** An array as the server writes it, its opening brace -- or its dimensions (DIMENSIONS) -- read: elements apart by `delimiter`, a nested
 * array within braces, an element quoted with its quotes and backslashes escaped. NULL, unquoted, is the null element, which the server
 * writes so alone -- an element whose text is NULL in any case it quotes --; every other element's text is read by its type's parser in
 * `parsers`, if any. No list pays for what it does not hold: the empty list looks up no parser, and only a text whose first character
 * may start a bound, a digit or a minus, is matched against DIMENSIONS. */
function readArray(text: string, parsers: DriverOptions['parsers'], element: number | string, delimiter: number): unknown[] {
    const out: unknown[] = [];
    const first = text.charCodeAt(0);
    if (first === CLOSE) return out;
    const from = (first >= ZERO && first <= NINE) || first === MINUS ? DIMENSIONS.exec(text)?.[0].length ?? 0 : 0;
    readList(text, from, parsers[element], delimiter, out);
    return out;
}

/** The elements of a list, from `from` past its opening brace, read into `out` as readArray reads them: where its closing brace ends. The
 * server writes no empty list but a whole array's, `{}`, which readArray answers: a list within another holds one element at least. */
function readList(text: string, from: number, parse: Parser | undefined, delimiter: number, out: unknown[]): number {
    let at = from;
    while (at < text.length) {
        const c = text.charCodeAt(at);
        if (c === OPEN) {
            const inner: unknown[] = [];
            at = readList(text, at + 1, parse, delimiter, inner);
            out.push(inner);
        } else if (c === QUOTE) {
            let value = '';
            let start = at + 1;
            for (at = start; at < text.length && text.charCodeAt(at) !== QUOTE; at += 1) {
                if (text.charCodeAt(at) === BACKSLASH) {
                    value += text.slice(start, at);
                    at += 1;
                    start = at;
                }
            }
            value += text.slice(start, at);
            out.push(parse === undefined ? value : parse(value));
            at += 1;
        } else {
            const start = at;
            while (at < text.length) {
                const d = text.charCodeAt(at);
                if (d === delimiter || d === CLOSE) break;
                at += 1;
            }
            const value = text.slice(start, at);
            out.push(value === 'NULL' ? null : parse === undefined ? value : parse(value));
        }
        at += 1;
        if (text.charCodeAt(at - 1) !== delimiter) return at;
    }
    return at;
}

/** Open a pooled client on `url`. A transaction Drizzle opens on the client runs at READ COMMITTED unless it asks for another level
 * (`READ_COMMITTED`, below), and so does a statement sent outside one; the driver's own begin(options, fn) goes out as it is given.
 * Every connection starts under the startup parameters above. A URL that names a GUARDED parameter, in any case, with another value than
 * the client's own, or holds a NUL in its query, its user, its password or its database, is refused before any connection opens. The rest
 * of the URL -- its host, its TLS, its timeouts -- is the deploy's. */
export function connectDatabase(url: string, options: ConnectOptions = {}): DatabaseHandle {
    const policy = policyOf(options.statements);
    const parameters = startupParameters(policy);
    const max = options.max ?? 10;
    if (!Number.isSafeInteger(max) || max < 1) throw new TypeError(`a pool holds one connection at least: ${String(max)}`);
    const open = (): postgres.Sql => {
        const closed = new Set<() => void>();
        const client = postgres(url, {
            // `onnotice` is silenced because the driver otherwise writes every NOTICE to stdout, which in a test run interleaves with the
            // reporter and in a service is a log line nobody asked for. Whether a statement is prepared, whether the driver reads the array
            // types it parses arrays with, and whether it logs statements, are the client's: those switches, which a URL could turn, are
            // set here.
            max: 1, ...(options.ageless === true ? { max_lifetime: null } : {}), onnotice: () => {}, prepare: true, fetch_types: true, debug: false,
            connection: parameters, onclose: () => { for (const told of [...closed]) told(); },
        });
        WHEN_CLOSED.set(client, closed);
        // Drizzle sets the parsers it reads its rows with on the client it is handed (drizzle-orm 0.45.4,
        // postgres-js/driver.js, construct), and the client its arrays' (setArrayTypes): on each connection's own, which reads the rows.
        drizzle(client);
        setArrayTypes(client);
        return client;
    };
    const first = open();
    // The driver lets a parameter in the URL's query replace one its options name, and one it sets itself -- the user, the database, the
    // client's encoding (postgres 3.4.9, src/index.js, parseOptions; src/connection.js, StartupMessage) --; the server reads most names in
    // any case, the last of a name winning; and the startup message is pairs ended by NUL bytes, so a NUL in a name or a value of the query
    // makes pairs of its own. A parameter the client sets, named as it spells it with its value, is admitted; any other GUARDED one refused.
    const replaced = Object.entries(first.options.connection)
        .filter(([name, value]) => name.includes(NUL) || String(value).includes(NUL) || (GUARDED.includes(name.toLowerCase()) && parameters[name] !== value))
        .map(([name]) => JSON.stringify(name));
    // A NUL in the user or the database makes startup pairs of its own; in the password, it ends what the authentication message sends.
    const nulInTheUrl = [first.options.user, first.options.database, first.options.pass].some((part) => String(part ?? '').includes(NUL));
    if (replaced.length > 0 || nulInTheUrl) {
        void first.end({ timeout: 0 });
        throw new StatementPolicyError(nulInTheUrl
            ? 'the database URL holds a NUL in its user, its password or its database'
            : `the database URL names ${replaced.join(', ')}, which the client sets on every connection`);
    }
    const pool = new ConnectionPool(open, max, first);
    const timer = options.timer ?? ((ms: number, fire: () => void) => {
        const armed = setTimeout(fire, ms);
        return () => clearTimeout(armed);
    });
    const listenings = new Set<() => Promise<void>>();
    const asides = new Set<postgres.Sql>();
    const ending: Ending = { boundMs: policy.endedStatementBoundMs, timer };
    return {
        db: drizzle(pooledClient(pool, policy, null, ending, null)),
        statements: policy,
        forRequest: (signal: AbortSignal, timeLeft?: () => number) => drizzle(pooledClient(pool, policy, signal, ending, timeLeft ?? null)),
        connections: () => pool.state(),
        listen: async (channel: string, handlers: ListenHandlers): Promise<Listening> => {
            const told = (handler: () => void) => {
                try {
                    handler();
                } catch {
                    // the caller's own
                }
            };
            let started = false;
            let stopped = false;
            let failures = 0;
            let disarm: (() => void) | null = null;
            // A connection of its own, never ended for its age (the driver ends none for its idleness unless told), opened
            // again for each statement: the LISTEN, sent here, and sent again after the pause once the connection has closed.
            // The driver reads `onnotify` from its options, as its own listening sets it (postgres 3.4.9, src/index.js,
            // parseOptions and listen), though its types do not name it.
            const listening = {
                max: 1, max_lifetime: null, onnotice: () => {}, fetch_types: false, debug: false, connection: parameters,
                onnotify: (name: string) => { if (name === channel) told(handlers.onNotify); },
                onclose: () => { if (started) again(); },
            };
            const client = postgres(url, listening);
            const text = `LISTEN "${channel.replace(/"/g, '""')}"`;
            const listenOnce = async () => {
                await client.unsafe(text);
                // In force: a pause armed meanwhile -- by a refused connection whose close came after this attempt began --
                // is stale, and would leave the next close to it.
                disarm?.();
                disarm = null;
                failures = 0;
                told(handlers.onListen);
            };
            function again(): void {
                if (stopped || disarm !== null) return;
                const ms = Math.min(LISTEN_RETRY_PAUSES_MS.last, LISTEN_RETRY_PAUSES_MS.first * 2 ** failures);
                failures += 1;
                disarm = timer(ms, () => {
                    disarm = null;
                    if (!stopped) listenOnce().catch(() => again());
                });
            }
            try {
                await listenOnce();
            } catch (error) {
                stopped = true;
                await client.end({ timeout: 0 }).catch(() => {});
                throw error;
            }
            started = true;
            let ending: Promise<void> | null = null;
            const stop = () => {
                ending ??= (async () => {
                    stopped = true;
                    disarm?.();
                    disarm = null;
                    listenings.delete(stop);
                    await client.end({ timeout: CLIENT_END_SECONDS }).catch(() => {});
                })();
                return ending;
            };
            listenings.add(stop);
            return Object.freeze({ stop });
        },
        aside: async <T>(work: (db: Database) => Promise<T>): Promise<T> => {
            const client = open();
            asides.add(client);
            try {
                return await work(drizzle(client));
            } finally {
                asides.delete(client);
                await client.end({ timeout: CLIENT_END_SECONDS }).catch(() => {});
            }
        },
        close: async () => {
            await Promise.all([pool.close(), ...[...listenings].map((stop) => stop()), ...[...asides].map((client) => client.end({ timeout: CLIENT_END_SECONDS }).catch(() => {}))]);
        },
    };
}

// The level every transaction runs at, named in its BEGIN: the stages rest on READ COMMITTED, reading their facts under row locks
// (services/core/src/repositories/documentStages.ts), which a default of the server, the database, the role or the session would
// otherwise decide, and Drizzle's own `{ isolationLevel }` costs a SET TRANSACTION, one round trip more on every attempt. A level a
// caller names stays the caller's. services/core/src/repositories/transactionLevel.test.ts is red under another default if Drizzle
// stops opening its transactions through this begin.
const READ_COMMITTED = 'isolation level read committed';

/**
 * What Drizzle is handed: each unsafe() a statement on a connection of the pool's, prepared when the policy prepares and never otherwise --
 * Drizzle's own word, which asks it of a statement given a name and forbids it to every other, is not taken --, and each begin() a
 * transaction on one, at READ COMMITTED unless named (above). Ended with `signal` when it is a request's: a statement as `forRequest` says,
 * a transaction only while it waits for its connection.
 */
function pooledClient(pool: ConnectionPool, policy: StatementPolicy, signal: AbortSignal | null, ending: Ending, timeLeft: (() => number) | null): postgres.Sql {
    return {
        // Where Drizzle sets its parsers on the client it is handed: each connection's client has them (connectDatabase).
        options: { parsers: {}, serializers: {} },
        unsafe: (query: string, params?: unknown, options?: Record<string, unknown>) =>
            new PooledStatement(pool, signal, [query, params, { ...options, prepare: policy.prepare }], ending, timeLeft),
        begin: async (options: unknown, fn?: unknown) => {
            const client = await pool.acquire(signal);
            if (signal?.aborted) {
                pool.release(client);
                throw cancelledByTheRequest();
            }
            const [level, callback] = typeof options === 'function' ? [READ_COMMITTED, options] : [options as string, fn];
            const session = sessionOf(client);
            try {
                const done = await Promise.race([client.begin(level, session.guarded(callback as TransactionCallback) as never), session.endedAt]);
                pool.release(client);
                return done;
            } catch (failure) {
                // A transaction whose session ended -- under a statement, at its BEGIN or at its COMMIT -- leaves its
                // connection dead: let go and closed, never handed back for a next statement to meet the dead backend.
                if (session.ended() || endsTheSession(failure)) {
                    pool.letGo(client);
                    pool.closeConnection(client);
                } else pool.release(client);
                throw failure;
            } finally {
                session.forget();
            }
        },
    } as unknown as postgres.Sql;
}

/** A transaction's callback, as Drizzle hands it to begin(), and as a savepoint's is handed its client. */
type TransactionCallback = (tx: postgres.TransactionSql) => unknown;

/** What a statement of a transaction whose session has ended rejects with, never sent. */
function sessionEnded(): Error {
    return Object.assign(new Error('the transaction\'s session ended: its connection closed under it'), { code: 'CONNECTION_CLOSED' });
}

/**
 * Whether a failure says that the transaction's session is gone: the driver's, its connection closed or ended under it,
 * or the server's FATAL, with which it ends the session -- an operator's or a failover's 57P01, a session idle in a
 * transaction past its bound, 25P03 --, as it came or as the cause of what a caller made of it.
 */
function endsTheSession(failure: unknown): boolean {
    for (let at: unknown = failure, depth = 0; at !== null && typeof at === 'object' && depth < 8; at = (at as { cause?: unknown }).cause, depth++) {
        const code = (at as { code?: unknown }).code;
        if (code === 'CONNECTION_CLOSED' || code === 'CONNECTION_ENDED' || code === 'CONNECTION_DESTROYED') return true;
        if (at instanceof postgres.PostgresError && (at.severity === 'FATAL' || at.severity === 'PANIC')) return true;
    }
    return false;
}

/** A transaction's watch on its connection's session. When the server ends it under one of the callback's statements, postgres.js 3.4.9
 * rejects that statement and then sends ROLLBACK on the closed socket, its write from an Immediate throwing, uncaught, and the Node process
 * ends: the server's idle-in-transaction bound ends a session so whenever the network holds a statement of a transaction past it. */
function sessionOf(client: postgres.Sql) {
    const listeners = WHEN_CLOSED.get(client);
    let ended = false;
    let fail: (failure: unknown) => void = () => {};
    const endedAt = new Promise<never>((_, reject) => { fail = reject; });
    endedAt.catch(() => {});
    const told = () => { ended = true; };
    listeners?.add(told);
    const watch = {
        endedAt,
        ended: () => ended,
        forget: () => { listeners?.delete(told); },
        guarded: (callback: TransactionCallback): TransactionCallback => {
            // Let go once the driver has called it, which it does once: the driver keeps the function it is handed for as long
            // as it keeps the transaction's frames (lettingGoOnFailure), and the callback holds the transaction's inputs -- a
            // family's request, its extraction, its job.
            let pending: TransactionCallback | null = callback;
            return async (tx) => {
                const own = pending;
                pending = null;
                if (own === null) throw new Error('a transaction\'s callback runs once');
                let done: unknown;
                // The callback that meets its session's end never settles -- whether it rejects with that end, or its own code caught the
                // failure and it would resolve --, and the driver sends nothing after it: the transaction rejects with that end here.
                try {
                    done = await own(guardedClient(tx));
                } catch (failure) {
                    lettingGoOfFrames(failure);
                    if (!ended && !endsTheSession(failure)) throw failure;
                    ended = true;
                    fail(failure);
                    return new Promise<never>(() => {});
                }
                // A callback whose own code caught its statement's failure and went on to settle: the driver, holding that
                // failure, would send its ROLLBACK all the same.
                if (ended) {
                    fail(sessionEnded());
                    return new Promise<never>(() => {});
                }
                return done;
            };
        },
    };
    /** The driver's transaction client, whose statements stop at its session's end. */
    function guardedClient(tx: postgres.TransactionSql): postgres.TransactionSql {
        // A statement the callback asks once the session has ended -- its connection closed while it ran code of its own, or its code going
        // on after a statement's failure -- rejects at once, never sent, where the driver would write it on the closed socket the same way.
        const refused = () => Promise.reject(sessionEnded());
        return {
            unsafe: (...args: Parameters<postgres.TransactionSql['unsafe']>) => (ended
                ? { then: (onFulfilled: never, onRejected: never) => refused().then(onFulfilled, onRejected), values: refused }
                : lettingGoOnFailure(tx.unsafe(...args))),
            savepoint: (callback: TransactionCallback) => (ended ? refused() : tx.savepoint(watch.guarded(callback) as never)),
        } as unknown as postgres.TransactionSql;
    }
    return watch;
}

/**
 * A statement of a transaction as Drizzle drives it, its arguments, an array Drizzle makes for this run alone, and their Bind text emptied in
 * place once it fails, as the driver and V8 keep a failure where no caller reaches it (failedStatementHeap.test.ts); its code, severity and
 * cause, all its readers read, stay.
 */
function lettingGoOnFailure(statement: postgres.PendingQuery<postgres.Row[]>) {
    const own = {
        values: () => {
            statement.values();
            return own;
        },
        then: (onFulfilled?: ((value: unknown) => unknown) | null, onRejected?: ((reason: unknown) => unknown) | null) =>
            statement.then(onFulfilled, (failure: unknown) => {
                letGoOfParameters(statement);
                if (typeof onRejected !== 'function') throw failure;
                return onRejected(failure);
            }),
    };
    return own;
}

/** A failed statement's arguments, and their text as its Bind sent them, emptied in place: the driver's failure names both. */
function letGoOfParameters(statement: object): void {
    const own = statement as { args?: unknown; parameters?: unknown };
    for (const list of [own.args, own.parameters]) if (Array.isArray(list) && !Object.isFrozen(list)) list.length = 0;
}

/**
 * The stack of what a transaction's callback threw, and of each cause under it, read: V8 keeps an error's frames, with their closures and
 * receivers, until its stack is read, and the driver keeps what the callback threw until the next transaction on its connection (postgres
 * 3.4.9, src/index.js, begin), so those frames would keep a family's ciphertexts and its inputs (failedStatementHeap.test.ts).
 */
function lettingGoOfFrames(failure: unknown): void {
    for (let at: unknown = failure, depth = 0; at !== null && typeof at === 'object' && depth < 8; at = (at as { cause?: unknown }).cause, depth++) {
        try {
            void (at as { stack?: unknown }).stack;
        } catch {
            // a stack of its own that throws: nothing to let go
        }
    }
}

/**
 * What a connection's client calls when its connection closes, as the driver tells it (`onclose`): the closing of an
 * opening that failed, which reaches no statement.
 */
const WHEN_CLOSED = new WeakMap<postgres.Sql, Set<() => void>>();

/** A waiter for a connection, which leaves the queue when its request ends. */
type Waiting = {
    readonly resolve: (client: postgres.Sql) => void;
    readonly reject: (reason: unknown) => void;
    readonly signal: AbortSignal | null;
    readonly leave: () => void;
};

/**
 * How a statement whose request ended came to its end on the server, by its own answer -- a result, the cancel's 57014, another refusal
 * of the server's --, none within the policy's bound or a connection that failed under it, or never run; and `late`, its own refusal once
 * its request's time (REQUEST_TIME_LEFT) had passed, which its caller names from the server's code, the rejection's cause.
 */
export const ENDED_STATEMENTS = Object.freeze(['completed', 'cancelled', 'failed', 'unknown', 'not_sent', 'late'] as const);
export type EndedStatement = typeof ENDED_STATEMENTS[number];

/** What a statement, or a wait for a connection, rejects with once its request has ended: 57014, how the statement ended, and why. */
function cancelledByTheRequest(settled: EndedStatement = 'not_sent', cause?: unknown): Error {
    const ended = new Error('canceling statement due to user request: the request ended', cause === undefined ? undefined : { cause });
    return Object.assign(ended, { code: '57014', settled });
}

/** How long an ended statement is waited for, and the timer that bounds the wait: the policy's and the client's. */
type Ending = { readonly boundMs: number; readonly timer: (ms: number, fire: () => void) => () => void };

/** The longest wait a timer takes, in milliseconds: setTimeout's. */
const LONGEST_WAIT_MS = 2_147_483_647;

/** How a statement the server runs ends, by its own answer at its ReadyForQuery (postgres 3.4.9, src/connection.js), its refusal kept; `unknown` past `ms`. */
function settledWithin(statement: PromiseLike<unknown>, ending: Ending, ms: number): Promise<{ readonly settled: EndedStatement; readonly cause?: unknown }> {
    return new Promise((resolve) => {
        let disarm = () => {};
        const settle = (ended: { readonly settled: EndedStatement; readonly cause?: unknown }) => { disarm(); resolve(ended); };
        disarm = ending.timer(Math.min(ms, LONGEST_WAIT_MS), () => resolve({ settled: 'unknown' }));
        Promise.resolve(statement).then(() => settle({ settled: 'completed' }), (error: unknown) => settle({
            settled: !(error instanceof postgres.PostgresError) ? 'unknown' : error.code === '57014' ? 'cancelled' : 'failed', cause: error,
        }));
    });
}

/**
 * A statement's text parameter: the whole milliseconds its request has left (`forRequest`'s `timeLeft`, at least 0), written when the
 * driver writes its Bind -- its connection come, its parameters' types asked: the driver writes a text as '' + value then (postgres 3.4.9,
 * src/connection.js, Bind) --; '' for a statement of no request's time, any other client's. A statement compares it with its clock.
 */
export const REQUEST_TIME_LEFT = Object.freeze({ [Symbol.toPrimitive]: (): string => '' });

/** A request's time left in whole milliseconds, from 0 to the longest wait a timer takes. */
function millisecondsLeft(timeLeft: () => number): number {
    const left = timeLeft();
    return Number.isFinite(left) && left > 0 ? Math.min(Math.floor(left), LONGEST_WAIT_MS) : 0;
}

/** A statement's parameters as the driver is handed them, REQUEST_TIME_LEFT its request's own; and whether they carry its time. */
function withTimeLeft(params: unknown, timeLeft: (() => number) | null): { readonly params: unknown; readonly carries: boolean } {
    if (timeLeft === null || !Array.isArray(params) || !params.includes(REQUEST_TIME_LEFT)) return { params, carries: false };
    const left = { [Symbol.toPrimitive]: (): string => String(millisecondsLeft(timeLeft)) };
    return { params: params.map((param: unknown) => (param === REQUEST_TIME_LEFT ? left : param)), carries: true };
}

/** What a statement or a transaction asked of a closed client rejects with, as the driver's closed pool rejects. */
function clientClosed(): Error {
    return Object.assign(new Error('the database client was closed'), { code: 'CONNECTION_ENDED' });
}

/**
 * The driver's read of a connection's array types, which it sends as the connection opens and whose promise nothing holds (postgres
 * 3.4.9, src/connection.js, fetchArrayTypes): a connection the pool's close ends while that read waits rejects it, its query on the error.
 */
const ARRAY_TYPES_READ = 'select b.oid, b.typarray from pg_catalog.pg_type a left join pg_catalog.pg_type b on b.oid = a.typelem where a.typcategory = \'A\' group by b.oid, b.typarray order by b.oid';

/** Whether a rejection nothing held is the driver's read of the array types, ended by the close. */
function endedArrayTypesRead(reason: unknown): boolean {
    const { code, query } = (reason ?? {}) as { readonly code?: unknown; readonly query?: unknown };
    return code === 'CONNECTION_DESTROYED' && typeof query === 'string' && query.replace(/\s+/g, ' ').trim() === ARRAY_TYPES_READ;
}

/** The pools' closes under way in this process: while one is, a rejection nothing holds is held if it is the ended read, raised otherwise. */
let closesUnderWay = 0;
const heldWhileClosing = (reason: unknown): void => { if (!endedArrayTypesRead(reason)) throw reason; };

/**
 * The connections of one client, each a client of the driver's with `max: 1`, held by one statement or one transaction
 * at a time; made when a statement needs one and none is free, up to `max`. A closed one is replaced the same way.
 */
class ConnectionPool {
    readonly #open: () => postgres.Sql;
    readonly #max: number;
    /** Every connection's client the pool has made and not let go. */
    readonly #clients = new Set<postgres.Sql>();
    /** The ones nothing holds, the last handed back first. */
    readonly #idle: postgres.Sql[] = [];
    readonly #waiting: Waiting[] = [];
    /** The ones let go and not yet closing. */
    readonly #letGo = new Set<postgres.Sql>();
    /** What closing the ones let go returns, until they have closed: `close()` waits for it. */
    readonly #closing = new Set<Promise<void>>();
    #ended = false;

    constructor(open: () => postgres.Sql, max: number, first: postgres.Sql) {
        this.#open = open;
        this.#max = max;
        this.#clients.add(first);
        this.#idle.push(first);
    }

    /** A connection for one statement or one transaction; a wait for one ends with 57014 when `signal` aborts. */
    acquire(signal: AbortSignal | null): Promise<postgres.Sql> {
        if (this.#ended) return Promise.reject(clientClosed());
        if (signal?.aborted) return Promise.reject(cancelledByTheRequest());
        const idle = this.#idle.pop();
        if (idle !== undefined) return Promise.resolve(idle);
        if (this.#clients.size < this.#max) return Promise.resolve(this.#made());
        return new Promise<postgres.Sql>((resolve, reject) => {
            const waiting: Waiting = {
                resolve, reject, signal,
                leave: () => {
                    const at = this.#waiting.indexOf(waiting);
                    if (at !== -1) this.#waiting.splice(at, 1);
                    reject(cancelledByTheRequest());
                },
            };
            signal?.addEventListener('abort', waiting.leave, { once: true });
            this.#waiting.push(waiting);
        });
    }

    state(): PoolState {
        return Object.freeze({
            held: this.#clients.size - this.#idle.length,
            idle: this.#idle.length,
            waiting: this.#waiting.length,
            letGo: this.#letGo.size + this.#closing.size,
        });
    }

    /** A connection handed back: to the first waiting, or to the idle ones. */
    release(client: postgres.Sql): void {
        if (this.#ended || !this.#clients.has(client)) return;
        const next = this.#nextWaiting();
        if (next !== undefined) next.resolve(client);
        else this.#idle.push(client);
    }

    /** A connection the pool never hands out again; another is made for the first waiting. It is closed by `close`. */
    letGo(client: postgres.Sql): void {
        if (!this.#clients.delete(client)) return;
        this.#letGo.add(client);
        if (this.#ended) return;
        const next = this.#nextWaiting();
        if (next !== undefined) next.resolve(this.#made());
    }

    /** Closes a connection let go, at once: whatever it runs is ended, and it never answers again. */
    closeConnection(client: postgres.Sql): void {
        if (!this.#letGo.delete(client)) return;
        const closing: Promise<void> = client.end({ timeout: 0 }).catch(() => {}).finally(() => { this.#closing.delete(closing); });
        this.#closing.add(closing);
    }

    /**
     * Ends every connection, the ones let go included, and waits for each to close. What the ends reject of the driver's own read of the
     * array types (endedArrayTypesRead) the close holds; any other rejection nothing holds meanwhile is the process's, as Node raises it.
     */
    async close(): Promise<void> {
        this.#ended = true;
        for (const waiting of this.#waiting.splice(0)) {
            waiting.signal?.removeEventListener('abort', waiting.leave);
            waiting.reject(clientClosed());
        }
        this.#idle.length = 0;
        const all = [...this.#clients, ...this.#letGo];
        this.#clients.clear();
        this.#letGo.clear();
        if (closesUnderWay++ === 0) process.on('unhandledRejection', heldWhileClosing);
        try {
            await Promise.all([...all.map((each) => each.end({ timeout: CLIENT_END_SECONDS })), ...this.#closing]);
            // A rejection nothing holds is told once the turn that made it is over.
            await new Promise((resolve) => { setImmediate(resolve); });
        } finally {
            if (--closesUnderWay === 0) process.off('unhandledRejection', heldWhileClosing);
        }
    }

    #made(): postgres.Sql {
        const client = this.#open();
        this.#clients.add(client);
        return client;
    }

    /**
     * The first waiting whose request still holds. One whose request has ended and which has not been told yet -- an
     * abort tells its listeners in the order they listened, and a statement of the same request that held a connection
     * and lets it go is told before its waiting --, leaves the queue with 57014 and is never handed a connection.
     */
    #nextWaiting(): Waiting | undefined {
        for (let next = this.#waiting.shift(); next !== undefined; next = this.#waiting.shift()) {
            next.signal?.removeEventListener('abort', next.leave);
            if (next.signal?.aborted !== true) return next;
            next.reject(cancelledByTheRequest());
        }
        return undefined;
    }
}

/** The SQLSTATEs a request's statement on its own is sent once more for: a serialization failure and a deadlock. */
const SENT_AGAIN = new Set(['40001', '40P01']);

/**
 * How the name of an index that a concurrent rebuild makes beside another ends, and that of the one it has replaced, until it drops it: each takes the writes
 * and refuses a key it holds, by its own name.
 */
const BESIDE_ANOTHER = /_cc(?:new|old)[0-9]*$/;

/** A unique rule's name as the schema gives it, where the violation names the index a rebuild keeps beside the rule's own. */
export const ruleNamed = (constraint: string): string => constraint.replace(BESIDE_ANOTHER, '');

/**
 * Whether a failure is a unique violation that the rebuild of an index may have made of a write no violation was due to. INSERT ... ON CONFLICT takes the key
 * in the index it was planned with, and REINDEX CONCURRENTLY keeps another beside it that refuses the key too: of two writes of one key at once the second
 * ends in 23505, which names the other index, or the rule itself once the two are swapped (Postgres's manual, INSERT). The first has committed by then, so that
 * the same write sent again finds its row; nothing of it was written. A violation that was due is met again, and comes out as it is.
 */
export function conflictOfARebuild(failure: unknown): boolean {
    for (let at: unknown = failure, depth = 0; at !== null && typeof at === 'object' && depth < 8; at = (at as { cause?: unknown }).cause, depth += 1) {
        const { code, constraint_name: rule, query } = at as { code?: unknown; constraint_name?: unknown; query?: unknown };
        if (code === '23505') return (typeof rule === 'string' && BESIDE_ANOTHER.test(rule)) || (typeof query === 'string' && /\bON\s+CONFLICT\b/i.test(query));
    }
    return false;
}

/**
 * A text that may open a transaction: one that holds the word BEGIN or START, in any case, the only two a transaction block opens with
 * (START TRANSACTION's two words parted by any white space or comment; AND CHAIN only after one of them), asked about before its
 * connection is handed back (`asksTheServer`). A word in a literal or a comment costs the question too, and refuses nothing.
 */
const NAMES_A_TRANSACTION = /\b(?:begin|start)\b/i;

/**
 * Whether the server is asked what a statement left on its connection, once it has its answer: after a text of the simple protocol (no
 * parameters, maybe several statements) that may open a transaction, which its answer cannot tell -- `BEGIN; INSERT ...` answers as its
 * INSERT (statementPolicy.test.ts holds each form). No statement of the product's holds either word: none pays the question's round trip.
 */
function asksTheServer(query: string, params: unknown): boolean {
    return !(Array.isArray(params) && params.length > 0) && NAMES_A_TRANSACTION.test(query);
}

/** What a statement left on its connection, as the server says: a savepoint is refused outside a transaction (25P01), taken in an open one,
 * and refused in a failed one (25P02). 'none', 'open' -- the failed one included --, or what failed the question itself, the connection's
 * failure, which says nothing of the transaction. No clock is read: on a clock that moves in ticks,
 * now() compared with statement_timestamp() reads as no transaction where one is open. */
async function transactionLeft(client: postgres.Sql): Promise<'none' | 'open' | Error> {
    try {
        await client.unsafe('SAVEPOINT genesysbrain_transaction_left');
        return 'open';
    } catch (error) {
        if (error instanceof postgres.PostgresError) {
            if (error.code === '25P01') return 'none';
            if (error.code === '25P02') return 'open';
        }
        return error instanceof Error ? error : new Error(String(error));
    }
}

/**
 * What a statement that leaves a transaction open rejects with: a transaction is opened with begin(), on one connection for all of its
 * statements. The driver refuses a BEGIN only in a pool of several connections (postgres 3.4.9, src/connection.js, CommandComplete), so
 * this client does, once the server says one is open (`transactionLeft`), and closes the connection, which would carry it to the next statement.
 */
function unsafeTransaction(): Error {
    return Object.assign(new Error('UNSAFE_TRANSACTION: a transaction is opened with begin(), never by a statement of its own'), { code: 'UNSAFE_TRANSACTION' });
}

/**
 * A statement of the product's, as Drizzle drives it: unsafe(query, params), then `.values()` or not, then awaited. Made when it is
 * awaited, on a connection the pool hands it, handed back once it has its answer -- a row or the server's refusal -- and let go on any
 * other failure. A request's ends with the request's signal; refused with 40001 or 40P01 while the signal holds, it is sent once more, and so is any refused by
 * an index's rebuild (conflictOfARebuild).
 */
class PooledStatement implements PromiseLike<unknown> {
    readonly #pool: ConnectionPool;
    readonly #signal: AbortSignal | null;
    readonly #args: readonly [string, unknown, unknown];
    readonly #ending: Ending;
    /** Its request's milliseconds left, what REQUEST_TIME_LEFT reads; null for a statement of no request's time. */
    readonly #timeLeft: (() => number) | null;
    #values = false;
    #settled: Promise<unknown> | null = null;
    /** The driver's statement of the last attempt: what a connection closed under it keeps. */
    #made: object | null = null;

    constructor(pool: ConnectionPool, signal: AbortSignal | null, args: readonly [string, unknown, unknown], ending: Ending, timeLeft: (() => number) | null) {
        this.#pool = pool;
        this.#signal = signal;
        this.#args = args;
        this.#ending = ending;
        this.#timeLeft = timeLeft;
    }

    values(): this {
        this.#values = true;
        return this;
    }

    then<A = unknown, B = never>(onfulfilled?: ((value: unknown) => A | PromiseLike<A>) | null,
        onrejected?: ((reason: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
        this.#settled ??= this.#run();
        return this.#settled.then(onfulfilled, onrejected);
    }

    async #run(): Promise<unknown> {
        try {
            return await this.#attempts();
        } catch (error) {
            // Failed for good, never sent again: its parameters let go before Drizzle makes its error of it, as a transaction's
            // statement lets them go (lettingGoOnFailure). A connection closed under it keeps it, and the first transaction
            // of the process to commit keeps its connection.
            if (this.#made !== null) letGoOfParameters(this.#made);
            throw error;
        }
    }

    async #attempts(): Promise<unknown> {
        const signal = this.#signal;
        try {
            return await this.#once();
        } catch (error) {
            const asked = signal !== null && SENT_AGAIN.has((error as { code?: unknown } | null)?.code as string);
            if (signal?.aborted === true || !(asked || conflictOfARebuild(error))) throw error;
            return this.#once();
        }
    }

    /**
     * One statement sent on a connection of its own. The signal is read when the connection comes, and listened to from
     * then on: a request that ended while the connection came hands it back, nothing sent on it.
     */
    async #once(): Promise<unknown> {
        const signal = this.#signal;
        const pool = this.#pool;
        const client = await pool.acquire(signal);
        if (signal?.aborted) {
            pool.release(client);
            throw cancelledByTheRequest();
        }
        const [query, params, options] = this.#args;
        const sent = withTimeLeft(params, this.#timeLeft);
        const made = client.unsafe(query, sent.params as never[], options as never);
        this.#made = made;
        const statement = this.#values ? made.values() : made;
        return new Promise<unknown>((resolve, reject) => {
            let ended = false;
            const end = () => {
                ended = true;
                // Not run: not sent, or its parameters' types still asked, the Execute the driver writes when they come never written.
                const driven = statement as { state?: unknown; describeFirst?: unknown };
                if (driven.state == null || driven.describeFirst === true) {
                    driven.describeFirst = false;
                    endedWithItsRequest(pool, client, statement);
                    reject(cancelledByTheRequest('not_sent'));
                    return;
                }
                // Run by the server: its cancel sent, its connection kept until its own answer or the bound -- past its request's time, for
                // one that carries it --, then closed, never handed on.
                cancelHolding(statement);
                const waitMs = (sent.carries && this.#timeLeft !== null ? millisecondsLeft(this.#timeLeft) : 0) + this.#ending.boundMs;
                void settledWithin(statement, this.#ending, waitMs).then(({ settled, cause }) => {
                    pool.letGo(client);
                    pool.closeConnection(client);
                    reject(cancelledByTheRequest(settled, cause));
                });
            };
            signal?.addEventListener('abort', end, { once: true });
            // The request's end is listened to until the connection is handed back or let go, the server's answer to
            // the question below included.
            const asks = asksTheServer(query, params);
            Promise.resolve(statement).then(async (result: unknown) => {
                if (ended) return;
                const left = asks ? await transactionLeft(client) : 'none';
                if (ended) return;
                signal?.removeEventListener('abort', end);
                if (left === 'none') {
                    pool.release(client);
                    resolve(result);
                    return;
                }
                pool.letGo(client);
                pool.closeConnection(client);
                reject(left === 'open' ? unsafeTransaction() : left);
            }, async (error: unknown) => {
                if (ended) return;
                const refused = error instanceof postgres.PostgresError;
                const left = refused && asks ? await transactionLeft(client) : refused ? 'none' : 'open';
                if (ended) return;
                signal?.removeEventListener('abort', end);
                if (left === 'none') {
                    pool.release(client);
                } else {
                    pool.letGo(client);
                    pool.closeConnection(client);
                }
                reject(error);
            }).catch(reject);
        });
    }
}

/** Ends a statement whose request ended while it held its connection: the statement is cancelled -- on the server by the protocol's cancel,
 * which can now reach no statement but this one; one not yet sent is marked so, and the driver never sends it --, and its connection is
 * closed and let go, the pool making another for whoever waits. Now, when the server runs the statement. When the connection is still
 * opening for it, once the driver reaches the statement, which it then skips, or once the opening fails and its connection closes (the
 * driver tells `onclose`), whichever comes first, and the connection keeps its place in the pool until then. */
function endedWithItsRequest(pool: ConnectionPool, client: postgres.Sql, statement: object): void {
    if ((statement as { state?: unknown }).state != null) {
        cancelHolding(statement);
        pool.letGo(client);
        pool.closeConnection(client);
        return;
    }
    const closed = WHEN_CLOSED.get(client);
    let done = false;
    // Closed sooner, while the new connection reads the array types, the driver leaves a rejection nothing holds, which ends the process
    // (postgres 3.4.9, src/connection.js, fetchArrayTypes); and let go sooner, a connection whose server closes it cleanly at every
    // opening, which the driver opens again at once and for ever (src/connection.js, closed, which then tells no one), would be one more
    // each request, where its place bounds them.
    const goes = () => {
        if (done) return;
        done = true;
        closed?.delete(goes);
        pool.letGo(client);
        pool.closeConnection(client);
    };
    // An opening the driver completes after the server refused its read of the array types reaches neither, and keeps its place until the
    // connection's lifetime ends, the driver's rejection of that read ending the process first.
    closed?.add(goes);
    closedOnceReached(statement, goes);
    cancelHolding(statement);
}

/**
 * Calls `reached` once the driver reads a statement's cancel mark, which it reads on the way to sending it (postgres
 * 3.4.9, src/connection.js, execute), and which keeps it from being sent.
 */
function closedOnceReached(statement: object, reached: () => void): void {
    const own = statement as { cancelled: unknown };
    let cancelled = own.cancelled;
    let called = false;
    Object.defineProperty(own, 'cancelled', {
        configurable: true, enumerable: true,
        get: () => {
            if (cancelled && !called) {
                called = true;
                reached();
            }
            return cancelled;
        },
        set: (value: unknown) => { cancelled = value; },
    });
}

/** A driver's canceller: what its statement's cancel() calls (postgres 3.4.9, src/index.js, cancel). */
type Canceller = (query: object) => unknown;

/**
 * Cancels a driver's statement, as its cancel() does, holding what the cancel request itself rejects with: cancel() drops that promise
 * (postgres 3.4.9, src/query.js), which rejects when the request cannot reach the server, and a rejection nothing holds ends a Node
 * process. Called once; the statement rejects on its own, with its own code (statementPolicy.test.ts, the cancel's own failure).
 */
export function cancelHolding(statement: object): void {
    const own = statement as { canceller?: Canceller | null };
    const canceller = own.canceller;
    if (typeof canceller !== 'function') return;
    own.canceller = null;
    holding(canceller, statement);
}

function holding(canceller: Canceller, statement: object): void {
    Promise.resolve(canceller(statement)).catch(() => {});
}
