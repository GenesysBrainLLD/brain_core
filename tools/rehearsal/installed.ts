// What carries a run's doors to the installation its settings name (doors.ts, Installed): the CLI, the Python SDK's child, the local MCP and
// the operator's reader of the audits as processes of their own, each with an end (children.ts); the TypeScript SDK in this process; plain
// HTTPS requests; the people's issuer; and the time, a wait of which ends as soon as the run is halted. Nothing here decides anything: what
// each answers is held by the doors and the steps.

import { request as httpsRequest } from 'node:https';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { randomBytes } from 'node:crypto';
import { GenesysBrain, importClientKeyPkcs8, knowSecret } from '../../packages/sdk/src/index.ts';
import { readFromKeychain, sessionAccount, systemKeychain } from '../../apps/cli/src/store.ts';
import { ChildFailed, Exchange, ran } from './children.ts';
import { REPO } from './contracts.ts';
import type { Halt } from './counting.ts';
import type { Installed, Requested, SdkClient } from './doors.ts';
import type { RehearsalSettings } from './environment.ts';
import { resolving } from './hosts.ts';
import { issuerAt } from './issuer.ts';

const GB_ENTRY = join(REPO, 'apps/cli/src/gb.ts');

/** The whole answer of an HTTPS request, its redirect kept; `what`, never the address, names it in a failure. No Origin, which the edge refuses. */
const https: Installed['https'] = (what, url, { method = 'GET', headers = {}, body, ms, signal }) => new Promise<Requested>((resolve, reject) => {
    const until = AbortSignal.any([AbortSignal.timeout(ms), ...(signal === undefined ? [] : [signal])]);
    const failed = (error: NodeJS.ErrnoException) => reject(new Error(`${what}: no answer, ${signal?.aborted === true ? 'the run stopped' : until.aborted ? 'its time over' : String(error.code)}`));
    const request = httpsRequest(url, { method, headers, agent: false, signal: until }, (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk)).on('error', failed);
        response.on('end', () => resolve({ status: response.statusCode as number, headers: response.headers, text: Buffer.concat(chunks).toString('utf8') }));
    });
    request.on('error', failed);
    request.end(body);
});

/**
 * A keychain of the run's own, on macOS, its password known to no one once it is made: the commands go to `security` on its stdin, as the
 * CLI's own do (apps/cli/src/store.ts), so that no process's arguments hold it. Elsewhere the system's store is one, no file of it named.
 */
const keychain: Installed['keychain'] = {
    async made(path, wait) {
        if (process.platform !== 'darwin') return false;
        const password = randomBytes(24).toString('base64url');
        knowSecret(password);
        const made = await ran("the run's keychain", '/usr/bin/security', ['-i'], {
            ...wait, env: { PATH: '/usr/bin:/bin' },
            stdin: `create-keychain -p ${password} "${path}"\nset-keychain-settings "${path}"\nunlock-keychain -p ${password} "${path}"\n`,
        });
        if (made.status !== 0 || !existsSync(path)) throw new ChildFailed(`the run's keychain was not made: exit ${made.status}`);
        return true;
    },
    async session(path, profile) {
        const held = await readFromKeychain(systemKeychain(process.platform, path), sessionAccount(profile));
        if (held === null) return null;
        for (const value of [held.bearer, held.clientKey]) knowSecret(value);
        return { kind: 'session', bearer: held.bearer, clientKey: await importClientKeyPkcs8(held.clientKey), use: 'data' };
    },
    async gone(path, wait) {
        await ran("the run's keychain, deleted", '/usr/bin/security', ['delete-keychain', path], { ...wait, env: { PATH: '/usr/bin:/bin' } });
        return !existsSync(path);
    },
};

/** The installation `settings` name, its issuer's endpoints read, for a run or a clean-up that `halt` ends. */
export async function installationOf(settings: RehearsalSettings, halt: Halt): Promise<Installed> {
    // Its names given an address reached there by every request this process makes, the issuer's first, as by the children it starts.
    resolving(settings.hosts);
    const issuer = await issuerAt({ issuer: settings.issuer, client: settings.issuerClient, secretFile: settings.issuerSecretFile, appClient: settings.appClient });
    return {
        issuer, https, keychain,
        gb: (argv, options) => ran(`gb ${argv.filter((word) => !word.startsWith('-')).slice(0, 2).join(' ')}`, process.execPath, [GB_ENTRY, ...argv], options),
        mcp: (options) => new Exchange('the local MCP', process.execPath, [GB_ENTRY, 'mcp', 'serve'], options),
        python() {
            const child = new Exchange('the Python door', settings.python, ['-I', '-B', join(import.meta.dirname, 'python.py')], { env: { PATH: process.env.PATH, TZ: 'UTC', ...(settings.caFile === null ? {} : { SSL_CERT_FILE: settings.caFile }) } });
            const hosts = settings.hosts.size === 0 ? {} : { hosts: Object.fromEntries(settings.hosts) };
            child.tell(JSON.stringify({ endpoint: settings.core, environment: settings.environment, anchor: settings.anchor, ...hosts }));
            return child;
        },
        client: (credential) => new GenesysBrain({ endpoint: settings.core, environment: settings.environment, anchor: settings.anchor as never, credential }) as unknown as SdkClient,
        async audits(projectId, wait) {
            // The operator's own program, run as the operator's shell runs it: it finds its cluster and its credentials there.
            const out = await ran("the operator's reader of the audits", settings.audit, [projectId], { ...wait, env: process.env });
            if (out.status !== 0) throw new ChildFailed(`the operator's reader of the audits ended with ${out.status}`);
            return out.stdout;
        },
        clock: {
            now: Date.now,
            async sleep(ms) {
                await sleep(ms, undefined, { signal: halt.hold() }).catch(() => {});
                // Cut short by the halt, it says why, as any call made after it would.
                halt.hold();
            },
        },
    };
}
