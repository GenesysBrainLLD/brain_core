// The product's data restored alone, from a cluster the copies recovered into the installation's database, whose schema its own schema's
// step made at the same commit, its mark the copy's: in ONE transaction, so that nothing of it is seen before all of it, and a failure
// leaves the database as empty as it found it. The deferred triggers would write again what the copy holds -- a project's erasure mark,
// at the commit, and every count and ticket --, so the load runs as the replication's role runs, firing none, and the copy's rows stand
// exactly, its marks among them; but a Space's two partitions, which its row's trigger makes, are made by that trigger as each row comes.
// Inside it, before its COMMIT: the upkeep's horizons -- the old cluster's transaction ids -- the load's own, every table analyzed, each
// table's rows counted against the copy's, then the sequences set where the copy had them, last, as no rollback takes them back. Run as
// the database's superuser, the core stopped.

import { spawn } from 'node:child_process';
import type { Writable } from 'node:stream';

/** libpq's environment for one server and database: PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD where it asks one. */
export type Pg = Readonly<Record<string, string>>;

/**
 * A child's environment for `pg`: a connection opened within 10 s, a prudent bound of our own, fixed in the code; and no statement bound,
 * whatever the server sets (0, Postgres's own default), as a table's COPY takes its rows' time.
 */
const envOf = (pg: Pg): NodeJS.ProcessEnv => {
    const env: NodeJS.ProcessEnv = { ...process.env, PGCONNECT_TIMEOUT: '10', PGOPTIONS: '-c statement_timeout=0' };
    for (const [name, value] of Object.entries(pg)) {
        if (value === '') delete env[name];
        else env[name] = value;
    }
    return env;
};

/**
 * A child's standard input fed from `input` until either ends: a child that ends first -- psql at an error -- reads no more, and its pipe
 * would never drain; the input is closed then, its own children with it.
 */
export async function fed(stdin: Writable, input: AsyncIterable<Buffer | string>, ended: Promise<unknown>, over: () => boolean): Promise<void> {
    stdin.on('error', () => undefined);
    try {
        for await (const piece of input) {
            if (over()) break;
            if (!stdin.write(piece)) await Promise.race([new Promise<void>((r) => stdin.once('drain', () => r())), ended]);
        }
    } finally {
        stdin.end();
    }
}

/**
 * psql run with `args`, its standard input `input` (a source, or nothing), its output whole; refused where it ends otherwise than well,
 * never asking a password, by the last error its words say, their last 4000 characters kept: a prudent bound of our own, fixed in the code.
 */
async function psql(pg: Pg, args: readonly string[], input: AsyncIterable<Buffer | string> | null): Promise<string> {
    const child = spawn('psql', ['-X', '-q', '-w', '-v', 'ON_ERROR_STOP=1', ...args], { env: envOf(pg), stdio: [input === null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout?.on('data', (d: Buffer) => { out += d.toString(); });
    child.stderr?.on('data', (d: Buffer) => { err = `${err}${d.toString()}`.slice(-4000); });
    let over = false;
    const ended = new Promise<number>((done) => {
        child.on('close', (code) => { over = true; done(code ?? 1); });
        child.on('error', () => { over = true; done(127); });
    });
    if (input !== null && child.stdin !== null) await fed(child.stdin, input, ended, () => over);
    const code = await ended;
    if (code !== 0) throw new Error(`psql ended ${code}: ${err.trim().split('\n').filter((l) => /ERROR|FATAL|psql:/.test(l)).at(-1) ?? err.trim().split('\n').at(-1) ?? ''}`);
    return out;
}

/** One statement's answer, unaligned, its rows a line each. */
export const psqlText = async (pg: Pg, statement: string): Promise<string> => (await psql(pg, ['-A', '-t', '-c', statement], null)).trim();

/** A table's rows, as COPY writes them, from a server; refused by the last line of psql's words, their last 4000 characters kept, as above. */
async function* rowsOf(pg: Pg, statement: string): AsyncGenerator<Buffer> {
    const child = spawn('psql', ['-X', '-q', '-w', '-v', 'ON_ERROR_STOP=1', '-c', statement], { env: envOf(pg), stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d: Buffer) => { err = `${err}${d.toString()}`.slice(-4000); });
    let over = false;
    const ended = new Promise<number>((done) => {
        child.on('close', (code) => { over = true; done(code ?? 1); });
        child.on('error', () => { over = true; done(127); });
    });
    try {
        for await (const piece of child.stdout) yield piece as Buffer;
        if ((await ended) !== 0) throw new Error(`the copy's rows were not read: ${err.trim().split('\n').at(-1) ?? ''}`);
    } finally {
        if (!over) child.kill('SIGTERM');
    }
}

/** The database's mark, its schema's: the comment the schema's step writes on it. */
const MARK = 'SELECT coalesce(pg_catalog.shobj_description(d.oid, \'pg_database\'), \'\') FROM pg_catalog.pg_database d WHERE d.datname = pg_catalog.current_database()';

/** Each table of the schema the load fills, a partitioned one by its parent, with its columns but the generated ones, in their order. */
const TABLES = `SELECT c.relname, pg_catalog.string_agg(pg_catalog.quote_ident(a.attname), ',' ORDER BY a.attnum)
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
    WHERE n.nspname = 'core' AND c.relkind IN ('r', 'p') AND NOT c.relispartition GROUP BY c.relname ORDER BY c.relname`;
const SEQUENCES = 'SELECT c.relname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = \'core\' AND c.relkind = \'S\' ORDER BY 1';

/** The table whose rows make the others' partitions, loaded first, and its trigger that makes them. */
const SPACES = 'clusters';
const PARTITIONS_TRIGGER = 'clusters_lexicon_made';

export type Loaded = { readonly tables: number; readonly rows: number; readonly counts: Readonly<Record<string, number>> };

/** The data of `source` loaded into `target`, in one transaction, its rows counted against the copy's inside it; the copy's counts said. */
export async function loadData(source: Pg, target: Pg): Promise<Loaded> {
    const [sourceMark, targetMark] = await Promise.all([psqlText(source, MARK), psqlText(target, MARK)]);
    if (!targetMark.startsWith('genesysbrain schema ')) throw new Error('the database holds no schema the schema\'s step made');
    if (sourceMark !== targetMark) throw new Error('the copy\'s schema is another commit\'s: restore it with the images of its commit, then upgrade');
    const tables = (await psqlText(target, TABLES)).split('\n').filter((l) => l !== '').map((line) => {
        const [name, columns] = line.split('|');
        return { name: name as string, columns: columns as string };
    });
    if ((await psqlText(source, TABLES)) !== tables.map((t) => `${t.name}|${t.columns}`).join('\n')) throw new Error('the copy\'s tables are not the database\'s');
    if (!tables.some((t) => t.name === SPACES)) throw new Error('the schema holds no Spaces\' table');
    const ordered = [...tables.filter((t) => t.name === SPACES), ...tables.filter((t) => t.name !== SPACES)];
    const sequences = (await psqlText(source, SEQUENCES)).split('\n').filter((l) => l !== '');
    const setvals = await Promise.all(sequences.map(async (s) => {
        const [last, called] = (await psqlText(source, `SELECT last_value, is_called FROM core.${s}`)).split('|');
        if (!/^\d+$/.test(last ?? '') || (called !== 't' && called !== 'f')) throw new Error('a sequence of the copy was not read');
        return `SELECT pg_catalog.setval('core.${s}', ${last}, ${called === 't'});\n`;
    }));
    // The recovered cluster takes no write: its counts, read before the load, are the copy's; one row, a column a table, in their order.
    const counted = (await psqlText(source, `SELECT ${ordered.map((t) => `(SELECT count(*) FROM core.${t.name})`).join(', ')}`)).split('|');
    if (counted.length !== ordered.length || !counted.every((c) => /^\d+$/.test(c))) throw new Error('a table of the copy was not counted');
    const held: Record<string, number> = Object.fromEntries(ordered.map((t, i) => [t.name, Number(counted[i])]));
    const all = ordered.map((t) => `core.${t.name}`).join(', ');
    async function* script(): AsyncGenerator<Buffer | string> {
        yield 'SET client_encoding = \'UTF8\';\nBEGIN;\nSET LOCAL session_replication_role = replica;\n';
        yield `LOCK TABLE ${all} IN ACCESS EXCLUSIVE MODE;\n`;
        yield `DO $$ BEGIN IF ${ordered.map((t) => `EXISTS (SELECT 1 FROM core.${t.name})`).join(' OR ')} THEN RAISE EXCEPTION 'the database holds rows already'; END IF; END $$;\n`;
        for (const table of ordered) {
            const first = table.name === SPACES;
            if (first) yield `ALTER TABLE core.${SPACES} ENABLE ALWAYS TRIGGER ${PARTITIONS_TRIGGER};\nSET CONSTRAINTS core.${PARTITIONS_TRIGGER} IMMEDIATE;\n`;
            yield `COPY core.${table.name} (${table.columns}) FROM STDIN;\n`;
            yield* rowsOf(source, `COPY (SELECT ${table.columns} FROM core.${table.name}) TO STDOUT`);
            yield '\\.\n';
            if (first) yield `ALTER TABLE core.${SPACES} ENABLE TRIGGER ${PARTITIONS_TRIGGER};\nSET CONSTRAINTS core.${PARTITIONS_TRIGGER} DEFERRED;\n`;
        }
        yield 'UPDATE core.upkeep_asks SET horizon = pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8,\n'
            + '    run_horizon = CASE WHEN run_horizon IS NULL THEN NULL ELSE pg_catalog.pg_current_xact_id()::pg_catalog.text::pg_catalog.int8 END;\n';
        yield 'ANALYZE;\nSET CONSTRAINTS ALL IMMEDIATE;\n';
        yield `DO $$ DECLARE differ pg_catalog.text[] := '{}'; BEGIN\n${ordered.map((t) => `IF (SELECT count(*) FROM core.${t.name}) <> ${held[t.name]} `
            + `THEN differ := differ || '${t.name}'::pg_catalog.text; END IF;\n`).join('')}`
            + 'IF pg_catalog.cardinality(differ) > 0 THEN RAISE EXCEPTION \'the database\'\'s rows are not the copy\'\'s: %\', pg_catalog.array_to_string(differ, \', \'); END IF;\nEND $$;\n';
        yield* setvals;
        yield 'COMMIT;\n';
    }
    await psql(target, [], script());
    return { tables: ordered.length, rows: Object.values(held).reduce((n, c) => n + c, 0), counts: held };
}
