// A cluster's start for the copies' lessons, where the host has psql but no Postgres server: run as `postgres -D <folder>`, it reads the
// settings the restore wrote, fetches one log file by their restore_command, says the end of a recovery as Postgres does, then answers on
// its socket's folder until it is stopped, its process id and its stop in its record -- or ends at once where a lesson asks it to. As
// `pg_isready`, it answers 0 once the cluster answers on the socket named, 2 before. As `psql`, it answers the server's series, whether the
// cluster recovers -- still recovering the first times where a lesson asks it --, refuses a role that is not the cluster's superuser and a
// database it does not hold as Postgres does, and sends every other statement to the lesson's database or the real psql; as
// `pg_basebackup`, it streams the archive a lesson gives, says what it gives, and ends as told, each start counted where a lesson asks.

import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invokedAsScript } from '../../script.ts';

/** What a lesson tells the double, by its environment. */
export const DOUBLE = {
    /** `ends`: the cluster ends before its recovery; else it recovers. */
    mode: 'GENESYSBRAIN_SERVER_DOUBLE',
    /** The log file it fetches by the restore's command. */
    log: 'GENESYSBRAIN_SERVER_DOUBLE_LOG',
    /** A folder where it keeps what it was given: its settings, the log file fetched, its socket's folder. */
    record: 'GENESYSBRAIN_SERVER_DOUBLE_RECORD',
    /** The database whose rows the restored cluster holds, by its URL. */
    source: 'GENESYSBRAIN_SERVER_DOUBLE_SOURCE',
    /** The real psql. */
    psql: 'GENESYSBRAIN_SERVER_DOUBLE_PSQL',
    /** The recovered cluster's superuser, where it is not postgres (an issuer's, say): a connection as another role is refused. */
    superuser: 'GENESYSBRAIN_SERVER_DOUBLE_SUPERUSER',
    /** The one database the recovered cluster holds, where a lesson names it: a connection to another is refused. */
    database: 'GENESYSBRAIN_SERVER_DOUBLE_DATABASE',
    /** How many times it answers that the cluster is still recovering before it answers that it is not. */
    recovering: 'GENESYSBRAIN_SERVER_DOUBLE_RECOVERING',
    /** What psql answers when asked the server's series, `<identifier> <log file>`, and its exit; its error's words where it fails. */
    series: 'GENESYSBRAIN_SERVER_DOUBLE_SERIES',
    seriesExit: 'GENESYSBRAIN_SERVER_DOUBLE_SERIES_EXIT',
    /** pg_basebackup's archive, a file's path; what it says on its error stream; its exit, or `stopped` where it waits for its stop. */
    backup: 'GENESYSBRAIN_SERVER_DOUBLE_BACKUP',
    backupSaid: 'GENESYSBRAIN_SERVER_DOUBLE_BACKUP_SAID',
    backupExit: 'GENESYSBRAIN_SERVER_DOUBLE_BACKUP_EXIT',
    /** A file where each start of pg_basebackup adds a line, where a lesson counts them, and `waiting` once one told to wait has said all. */
    backupStarts: 'GENESYSBRAIN_SERVER_DOUBLE_BACKUP_STARTS',
} as const;

/** A setting's last value in a cluster's settings, as the restore quotes it. */
const settingOf = (text: string, name: string): string | undefined =>
    [...text.matchAll(new RegExp(`^${name} = '((?:[^']|'')*)'$`, 'gm'))].at(-1)?.[1]?.replace(/''/g, '\'');

function server(args: readonly string[]): void {
    const data = args[args.indexOf('-D') + 1] ?? '';
    const record = process.env[DOUBLE.record] ?? '';
    const settings = readFileSync(join(data, 'postgresql.auto.conf'), 'utf8');
    const socket = settingOf(settings, 'unix_socket_directories') ?? '';
    mkdirSync(record, { recursive: true });
    writeFileSync(join(record, 'pid'), String(process.pid));
    writeFileSync(join(record, 'settings'), settings);
    writeFileSync(join(record, 'socket'), socket);
    const end = (lines: readonly string[]): never => {
        process.stderr.write(lines.map((l) => `${l}\n`).join(''));
        process.exit(1);
    };
    if (!existsSync(join(data, 'recovery.signal'))) end(['LOG:  database system was interrupted', 'FATAL:  no recovery.signal: the double recovers nothing']);
    if (process.env[DOUBLE.mode] === 'ends') end(['LOG:  starting PostgreSQL', 'LOG:  database system was interrupted', 'LOG:  starting point-in-time recovery',
        'FATAL:  could not locate required checkpoint record', 'HINT:  the double\'s end', 'LOG:  startup process exited with exit code 1']);
    const file = process.env[DOUBLE.log] ?? '';
    const command = (settingOf(settings, 'restore_command') ?? '').replaceAll('%f', file).replaceAll('%p', 'pg_wal/RECOVERYXLOG');
    mkdirSync(join(data, 'pg_wal'), { recursive: true });
    const fetched = spawnSync('/bin/sh', ['-c', command], { cwd: data, stdio: ['ignore', 'ignore', 'inherit'] });
    if (fetched.status !== 0) end([`FATAL:  could not restore file "${file}" from archive: the command ended ${fetched.status}`]);
    copyFileSync(join(data, 'pg_wal', 'RECOVERYXLOG'), join(record, 'fetched'));
    process.stderr.write(`LOG:  restored log file "${file}" from archive\nLOG:  redo done\nLOG:  last completed transaction was at log time 2026-12-18 11:59:58.5+00\n`);
    writeFileSync(join(socket, 'source'), process.env[DOUBLE.source] ?? '');
    process.on('SIGINT', () => {
        rmSync(join(socket, 'source'), { force: true });
        writeFileSync(join(record, 'stopped'), '');
        process.stderr.write('LOG:  database system is shut down\n');
        process.exit(0);
    });
    setInterval(() => undefined, 1 << 30);
}

function client(args: readonly string[]): void {
    const env = { ...process.env };
    if (args.some((a) => a.includes('pg_control_system()')) && env[DOUBLE.series] !== undefined) {
        const code = Number(env[DOUBLE.seriesExit] ?? '0');
        if (code === 0) process.stdout.write(`${env[DOUBLE.series]}\n`);
        else process.stderr.write(`${env[DOUBLE.series]}\n`);
        process.exit(code);
    }
    const host = env['PGHOST'] ?? '';
    const source = host.startsWith('/') && existsSync(join(host, 'source')) ? readFileSync(join(host, 'source'), 'utf8') : null;
    if (source !== null) {
        const refused = (why: string): never => {
            process.stderr.write(`psql: error: connection to server on socket "${host}/.s.PGSQL.5432" failed: FATAL:  ${why}\n`);
            process.exit(2);
        };
        if ((env['PGUSER'] ?? '') !== (env[DOUBLE.superuser] ?? 'postgres')) refused(`role "${env['PGUSER'] ?? ''}" does not exist`);
        if (env[DOUBLE.database] !== undefined && env['PGDATABASE'] !== env[DOUBLE.database]) refused(`database "${env['PGDATABASE'] ?? ''}" does not exist`);
        if (args.includes('SELECT pg_catalog.pg_is_in_recovery()')) {
            const asked = join(host, 'asked');
            const times = existsSync(asked) ? Number(readFileSync(asked, 'utf8')) : 0;
            writeFileSync(asked, String(times + 1));
            process.stdout.write(times < Number(env[DOUBLE.recovering] ?? '0') ? 't\n' : 'f\n');
            return;
        }
        const url = new URL(source);
        Object.assign(env, { PGHOST: url.hostname, PGPORT: url.port || '5432', PGUSER: decodeURIComponent(url.username),
            PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: decodeURIComponent(url.pathname.slice(1)) });
    } else if (host.startsWith('/')) {
        process.stderr.write(`psql: error: connection to server on socket "${host}/.s.PGSQL.5432" failed: No such file or directory\n`);
        process.exit(2);
    }
    const child = spawn(env[DOUBLE.psql] ?? 'psql', args, { env, stdio: 'inherit' });
    child.on('close', (code) => process.exit(code ?? 1));
}

/** pg_isready on a socket's folder, `--host=<folder>`: 0 where the cluster answers there, 2 where nothing does. */
function ready(args: readonly string[]): never {
    const host = args.find((a) => a.startsWith('--host='))?.slice('--host='.length) ?? '';
    process.exit(host.startsWith('/') && existsSync(join(host, 'source')) ? 0 : 2);
}

/** pg_basebackup to the standard output: the archive, the words of its error stream, its end. */
function backup(): void {
    const starts = process.env[DOUBLE.backupStarts];
    if (starts !== undefined) appendFileSync(starts, 'started\n');
    process.stderr.write(process.env[DOUBLE.backupSaid] ?? '');
    process.stdout.write(readFileSync(process.env[DOUBLE.backup] ?? ''), () => {
        if (process.env[DOUBLE.backupExit] !== 'stopped') process.exit(Number(process.env[DOUBLE.backupExit] ?? '0'));
        if (starts !== undefined) appendFileSync(starts, 'waiting\n');
        setInterval(() => undefined, 1 << 30);
    });
}

if (invokedAsScript(import.meta.filename)) {
    const [role, ...rest] = process.argv.slice(2);
    if (role === 'postgres') server(rest);
    else if (role === 'psql') client(rest);
    else if (role === 'pg_isready') ready(rest);
    else if (role === 'pg_basebackup') backup();
    else {
        process.stderr.write('usage: serverDouble.ts postgres -D <folder> | pg_isready <arguments> | psql <arguments> | pg_basebackup <arguments>\n');
        process.exit(2);
    }
}
