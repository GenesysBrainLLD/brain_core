// The world of the suites of the administrator's session `gb --admin` keeps (tools/clients/adminKept.test.ts, adminPerson.test.ts): a person
// signed in with a project of theirs, other persons the provider knows, the CLI a process of its own each time, run as on Linux with the Secret
// Service's stand-in (secretTool.ts); and each line the CLI says of that session, in the words these suites hold it to.

import type { TestContext } from 'node:test';
import { createHash, randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { personMakesWorkspace } from './person.ts';
import { secretTool, type SecretTool } from './secretTool.ts';
import { PERSON, clientsWorld, type CliRun, type ClientsWorld, type GbOptions } from './world.ts';

/** The service of a profile's administrator's sessions in the keychain. */
export const SERVICE = 'genesysbrain/default/admin-session';
/** The administrator's session's life at the core. */
export const LIFE_MS = 900_000;

type Row = { readonly token_hash: string; readonly revoked_at: Date | null; readonly expires_at: Date };
export type Kept = {
    readonly world: ClientsWorld; readonly tool: SecretTool; readonly projectId: string;
    /** A command under `gb --admin`, and one without. */
    readonly admin: (args: readonly string[], options?: GbOptions) => Promise<CliRun>;
    readonly gb: (args: readonly string[], options?: GbOptions) => Promise<CliRun>;
    /** Every administrator's session of the person's at the core since the workspace was made, in their order; or of another's. */
    readonly sessions: (subject?: string) => Promise<Row[]>;
    /** Those of them the core has not ended, each by the digest of its bearer. */
    readonly alive: (subject?: string) => Promise<string[]>;
    /** The administrator's items the keychain keeps for the profile. */
    readonly kept: () => ReturnType<SecretTool['items']>;
    /** The sign-ins at the provider since the workspace was made. */
    readonly signIns: () => number;
};

export const digest = (text: unknown): string => createHash('sha256').update(String(text)).digest('hex');

/** Every administrator's session of a person's at the core, in their order. */
export const rows = (world: ClientsWorld, subject = PERSON) => world.h.scratch.sql<Row[]>`
    SELECT token_hash, revoked_at, expires_at FROM core.authentication_sessions WHERE subject = ${subject} AND session_use = 'admin' ORDER BY created_at, token_hash`;

/** The world of a person signed in, a project of theirs made, whose keychain keeps no administrator's session yet. */
export async function keptWorld(t: TestContext): Promise<Kept> {
    const world = await clientsWorld(t);
    const tool = secretTool(t);
    const gb = (args: readonly string[], options: GbOptions = {}) => world.gb(args, { ...options, env: { ...tool.env, ...options.env } });
    // The data plane's session in the stand-in's service too, whatever the system.
    const { projectId } = await personMakesWorkspace({ gb, profileArgs: world.profileArgs, keychain: 'the stand-in', home: world.home });
    const flows = world.provider.authorizations.length;
    const before = new Set((await rows(world)).map((row) => row.token_hash));
    tool.forget();
    const sessions = async (subject?: string) => (await rows(world, subject)).filter((row) => !before.has(row.token_hash));
    return {
        world, tool, projectId, gb, admin: (args, options) => gb(['--admin', ...args], options), sessions,
        alive: async (subject) => (await sessions(subject)).filter((row) => row.revoked_at === null).map((row) => row.token_hash),
        kept: () => tool.items().filter((item) => item.service === SERVICE),
        signIns: () => world.provider.authorizations.length - flows,
    };
}

/** The browser of another person whom the provider knows, with cookies of its own: the options of a run that signs in through it. */
export function anotherPerson(world: ClientsWorld, subject: string): GbOptions & { readonly env: { readonly GB_TEST_BROWSER_JAR: string } } {
    const password = `TEST${randomBytes(12).toString('hex')}`;
    world.provider.person(subject, password);
    return { env: { GB_TEST_BROWSER_USER: subject, GB_TEST_BROWSER_PASSWORD: password, GB_TEST_BROWSER_JAR: join(world.home, `${subject}.jar`) } as { readonly GB_TEST_BROWSER_JAR: string } };
}

/** The code a run was refused with, null for one answered. */
export const codeOf = (run: Pick<CliRun, 'stdout'>): string | null => (run.stdout.trim() === '' ? null : (JSON.parse(run.stdout) as { readonly code?: string }).code ?? null);

/** The lines of a run's stderr that speak of the administrator's session, an instant in them `<instant>`: a refusal's own, its next step among them, left out. */
export const said = (run: Pick<CliRun, 'stderr'>): string[] => run.stderr.split('\n')
    .filter((line) => /administrator's (?:\d+ )?(?:sessions?|place)|signing in again|of another person/u.test(line) && !/^gb: (?:[a-z_]+|next step): /u.test(line)).map((line) => line.replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/gu, '<instant>'));

export const OPENED = 'gb: the administrator\'s session is open, and kept in the keychain for the next gb --admin, until <instant>; gb --admin auth logout ends it before';
export const TAKEN_UP = 'gb: the administrator\'s session is open, the one the keychain keeps, until <instant>';
export const PAST_ITS_END = 'gb: the administrator\'s session the keychain kept is past its end, <instant>: it is taken away';
export const NO_MORE = 'gb: the core takes the administrator\'s session the keychain kept no more: it is taken away';
export const AGAIN = 'gb: signing in again, once';
export const ALONE = 'gb: the administrator\'s session is open, in this process\'s memory alone, until <instant>';
export const CLOSED = 'gb: the administrator\'s session is closed';
export const ENDED = 'gb: the administrator\'s session is ended, and the keychain keeps it no more';
export const IS_KEPT = 'gb: the keychain keeps an administrator\'s session for gb --admin, until <instant>; gb --admin auth logout ends it before';
export const ANOTHERS = 'gb: it is of another person than the one gb auth login signed in: gb --admin auth logout ends it, for the next gb --admin to sign in';
export const NOT_THEIRS = 'gb: the core refuses this to the person of the administrator\'s session the keychain keeps: to sign in as another, gb --admin auth logout ends it first';
/** What is said beside an item taken away by its place alone, on Linux, whose tool takes each of that place. */
export const BESIDE = 'gb: the keychain\'s tool takes each item of that place away with it: an administrator\'s session kept beside it, where there was one, lives to its end, and gb auth login --close-compromise ends it before';

/** What a command that ends the administrator's sessions says where `ended` of them ended and one may be active still, for the reason `why`. */
export const mayBeLeft = (ended: number, why: string): string => `${ended === 0 ? 'no administrator\'s session was ended; one' : `${ended} of the administrator's sessions ${ended === 1 ? 'is' : 'are'} ended; another`} of this profile's may be active until its 15 minutes are over: ${why}`;
