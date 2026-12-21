// The person's part of the agent's scenario, through the CLI, for the suites
// that start where an agent's work starts: the world's profile added, the person signed in at the provider through the browser,
// a project, a Space and an app made under `gb --admin`, and the working folder's manifest written. Each step must exit 0, or the
// helper throws with what the CLI printed.

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import type { ClientsWorld, CliRun } from './world.ts';

/**
 * What the person made, and the options of a run as the person: none where the session is in the world's keychain, and where the world
 * has none (Linux's runners) the file the sign-in's secret went to, named by GB_CREDENTIALS -- a command of the data plane run as the
 * person finds no credential otherwise (the first remote run met it).
 */
export type Workspace = { readonly projectId: string; readonly spaceId: string; readonly appId: string; readonly person: { readonly env?: Record<string, string> } };

/** A run that must have ended well: its JSON. */
export function ok<T>(run: CliRun, what: string): T {
    if (run.status !== 0) throw new Error(`${what} exited ${String(run.status)}:\n${run.stdout}\n${run.stderr}`);
    return (run.stdout.trim() === '' ? null : JSON.parse(run.stdout)) as T;
}

/** What the person's part runs on: the CLI in its home, and the profile it adds; a world's, or a product's in processes of its own. */
export type PersonsCli = Pick<ClientsWorld, 'gb' | 'profileArgs' | 'keychain' | 'home'>;

/** The world's profile, a sign-in, a project, a Space and an app of kind agent, and the manifest naming them. */
export async function personMakesWorkspace(world: PersonsCli, options: { readonly login?: boolean } = {}): Promise<Workspace> {
    ok(await world.gb(world.profileArgs()), 'gb profile add');
    if (options.login !== false) ok(await world.gb(['auth', 'login', ...(world.keychain === null ? ['--out', `${world.home}/session.env`] : [])]), 'gb auth login');
    const { projectId } = ok<{ projectId: string }>(await world.gb(['--admin', 'projects', 'create', 'TEST-project']), 'gb --admin projects create');
    const { spaceId } = ok<{ spaceId: string }>(await world.gb(['--admin', 'spaces', 'create', 'notes', '--project', projectId]), 'gb --admin spaces create');
    const { appId } = ok<{ appId: string }>(await world.gb(['--admin', 'apps', 'create', 'TEST-agent', '--kind', 'agent', '--project', projectId]), 'gb --admin apps create');
    ok(await world.gb(['init', '--project', projectId, '--app', appId, '--space', spaceId]), 'gb init');
    return { projectId, spaceId, appId, person: world.keychain === null ? { env: { GB_CREDENTIALS: `${world.home}/session.env` } } : {} };
}

/** The person's workspace and its agent's key for `operations`, the ingest unless given, issued under `gb --admin`: in the keychain, or where the world has none in a file. */
export async function personMakesAgent(world: PersonsCli, options: { readonly operations?: readonly string[] } = {}): Promise<Workspace & { readonly keyId: string; readonly agent: { readonly env?: Record<string, string> } }> {
    const workspace = await personMakesWorkspace(world);
    const credentials = join(world.home, 'agent.env');
    const operations = (options.operations ?? ['ingest']).join(',');
    const { keyId } = ok<{ keyId: string }>(await world.gb(['--admin', 'keys', 'create', '--operations', operations, ...(world.keychain === null ? ['--out', credentials] : [])]), 'gb --admin keys create');
    return { ...workspace, keyId, agent: world.keychain === null ? { env: { GB_CREDENTIALS: credentials } } : {} };
}

/** An item of the world's keychain, decoded, or null: what the CLI stored under `account`. Never printed. */
export function keychainItem(world: ClientsWorld, account: string): Record<string, unknown> | null {
    if (world.keychain === null) return null;
    const read = spawnSync('/usr/bin/security', ['find-generic-password', '-a', account, '-s', 'genesysbrain', '-w', world.keychain], { encoding: 'utf8' });
    if (read.status !== 0) return null;
    return JSON.parse(Buffer.from(read.stdout.trim(), 'base64url').toString('utf8')) as Record<string, unknown>;
}

/** The accounts of the world's keychain's items, as `security dump-keychain` lists them: their names, never their secrets. */
export function keychainAccounts(world: ClientsWorld): string[] {
    if (world.keychain === null) return [];
    const dumped = spawnSync('/usr/bin/security', ['dump-keychain', world.keychain], { encoding: 'utf8' });
    return [...dumped.stdout.matchAll(/"acct"<blob>="([^"]*)"/g)].map((m) => m[1]!).sort();
}
