// The product's own database, on the server DATABASE_URL names, as ./tools/up turns it on: made at the first run, its schema made, kept or
// brought to the tree's by the core's own step (services/core/src/process/schema.ts), the one the deploy runs. THE ROLE the core connects as,
// svc_core, is the server's, one for every database of it: made once, its password derived from the server's own, so that every folder on
// one server knows it and no file but the core's holds it; one that is there and takes another password is another's, and is left alone. The
// server is sent a password's verifier, never a password. Run by path too, `database.ts <folder> <the address's file>`, so that the command
// hears a signal while it waits: what it made or found, as JSON, or why not.

import { createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connectInstaller, scramVerifier } from '../../packages/db/src/installer.ts';
import { SERVICE_ROLE } from '../../services/core/src/process/names.ts';
import { AnotherSchema, ensureSchema } from '../../services/core/src/process/schema.ts';
import { maintenanceUrl } from '../db/check.ts';
import { invokedAsScript } from '../script.ts';

/** Names the database a first run makes, where it is not to be drawn: an empty one already there is taken. */
export const DATABASE_NAME_VARIABLE = 'GENESYSBRAIN_UP_DATABASE';

const DATABASE_NAME = /^[a-z_][a-z0-9_]{0,62}$/;

/** How often a schema's install is tried: two first runs at once on one server both make its roles, and one of them starts again. */
const INSTALLS = 3;

/** What a step of the database's is refused with: the command's own words, which hold no secret. */
export class DatabaseRefused extends Error {}

/** What the command is told of the folder's database: its name, its server, and whether it was found, made, or made where the folder had one. */
export type EnsuredDatabase = { readonly name: string; readonly server: string; readonly how: 'found' | 'made' | 'gone' };

const quoted = (name: string): string => `"${name.replaceAll('"', '""')}"`;

/** The server's address, as the environment names it. */
function serverUrl(): URL {
    let url: URL | null = null;
    try {
        url = new URL(maintenanceUrl());
    } catch {
        // refused below, as a URL of another protocol
    }
    if (url?.protocol !== 'postgres:' && url?.protocol !== 'postgresql:') throw new DatabaseRefused('DATABASE_URL is no postgresql:// URL');
    return url;
}

/** The password every folder on one server gives the role: derived from the server's own, which whoever runs the command has. */
function rolePassword({ password }: URL): string {
    if (password === '') throw new DatabaseRefused(`DATABASE_URL names no password: ${SERVICE_ROLE}'s is derived from it`);
    let read = '\0';
    try {
        read = decodeURIComponent(password);
    } catch {
        // refused below, as one no server takes
    }
    if (read.includes('\0')) throw new DatabaseRefused('DATABASE_URL\'s password is not as a URL writes one');
    return createHmac('sha256', read).update(`genesysbrain up ${SERVICE_ROLE}`).digest('hex');
}

/** The folder's database's name, kept in the folder before the database is made, so that a run cut short is found by the next. */
function nameOf(folder: string): string {
    const file = join(folder, 'database');
    if (!existsSync(file)) {
        writeFileSync(`${file}.making`, `${process.env[DATABASE_NAME_VARIABLE] || `genesysbrain_up_${randomBytes(8).toString('hex')}`}\n`, { mode: 0o600 });
        renameSync(`${file}.making`, file);
    }
    const name = readFileSync(file, 'utf8').trim();
    if (!DATABASE_NAME.test(name)) throw new DatabaseRefused(`the database's name is lower case letters, digits and _, 63 at most: ${JSON.stringify(name)}`);
    return name;
}

/** What a failure says, its message alone: the server's words, which hold no secret of the command's. */
const said = (error: unknown): string => (error instanceof Error ? error.message : String(error)).split('\n')[0]!;

/** The folder's database, made or found, its schema the tree's, and the address the core connects to it with, written to `urlFile` for its owner alone. */
export async function ensureDatabase(folder: string, urlFile: string): Promise<EnsuredDatabase> {
    const name = nameOf(folder);
    const server = serverUrl();
    const password = rolePassword(server);
    const had = existsSync(urlFile);
    const on = (database: string, user = server.username, secret = decodeURIComponent(server.password)) => {
        const url = new URL(server);
        Object.assign(url, { pathname: `/${database}`, search: '', username: user, password: encodeURIComponent(secret) });
        return url;
    };
    const maintenance = connectInstaller(server.toString());
    try {
        const [found] = await maintenance.rows<{ readonly n: number }>('SELECT count(*)::int AS n FROM pg_catalog.pg_database WHERE datname = $1', [name]);
        if (found?.n === 0) await maintenance.run(`CREATE DATABASE ${quoted(name)}`);
    } catch (error) {
        throw new DatabaseRefused(`the server refused a step of the database's: ${said(error)}`);
    } finally {
        await maintenance.close();
    }
    let how: EnsuredDatabase['how'] = 'found';
    for (let attempt = 1; ; attempt++) {
        const installer = connectInstaller(on(name).toString());
        try {
            const ensured = await ensureSchema(installer, { verifier: scramVerifier(password), when: 'made' });
            if (ensured.how === 'made') how = had ? 'gone' : 'made';
            break;
        } catch (error) {
            if (error instanceof AnotherSchema) throw new DatabaseRefused(`the database ${name} holds a schema no step of this tree leads from: give another folder`);
            if (attempt === INSTALLS) throw new DatabaseRefused(`the delivered schema did not install: ${said(error)}`);
        } finally {
            await installer.close();
        }
    }
    const url = on(name, SERVICE_ROLE, password);
    const login = connectInstaller(url.toString());
    try {
        await login.rows('SELECT 1');
    } catch {
        throw new DatabaseRefused(`the server's role ${SERVICE_ROLE} takes another password than this command gives it: it is another's, or the server's own password changed`);
    } finally {
        await login.close();
    }
    writeFileSync(urlFile, `${url.toString()}\n`, { mode: 0o600 });
    return { name, server: url.host, how };
}

if (invokedAsScript(import.meta.filename)) {
    try {
        process.stdout.write(`${JSON.stringify(await ensureDatabase(String(process.argv[2]), String(process.argv[3])))}\n`);
    } catch (error) {
        process.stderr.write(`${error instanceof DatabaseRefused ? error.message : (error as Error).stack}\n`);
        process.exitCode = 1;
    }
}
