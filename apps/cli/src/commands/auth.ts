// The CLI's sessions. `gb auth login` signs a person in through the provider, in the system's browser, with a new client's
// key's commitment in the nonce, exchanges the ID token for a bound session of the data plane, and stores the session and its key -- in the
// keychain, or in a file at 0600 with --out --, printing its projection, never the bearer. `gb auth logout` ends it; `gb auth rotate-key`
// gives it a new key, proved by the old one and the new; `gb auth edge-token` mints its child for the edge, stored as the session is.
// THE ADMINISTRATOR'S SESSION is `gb --admin`'s: the same flow with `use: admin`, for an ephemeral key WebCrypto holds NOT EXTRACTABLE, so no
// code of this process can write it anywhere, kept in memory alone and closed with a logout at the end; the flow separates the privileges,
// it does not prove a person is there. ONE SESSION A COMMAND: `gb auth logout` and `gb auth rotate-key` act on the data plane's session the
// profile stores, called with it alone (context.ts picks none for them), and are refused under `gb --admin`, whose precedence would hand them
// the administrator's -- its key moved into the data plane's item, or that session ended and the data plane's item removed --; the rotation
// is refused too where the environment names another credential, a file never written over.

import { spawn } from 'node:child_process';
import { GenesysBrainError, exportClientKey, generateClientKey, newNonceSalt, nonceCommitment, refusedHere, type Credential, type KeyHeld } from '../../../../packages/sdk/src/index.ts';
import { usage } from '../args.ts';
import { accountTokensAccount, readAccountTokens, storeAccountTokens } from '../auth/accountToken.ts';
import { revokeThroughProvider, signInThroughProvider } from '../auth/authClient.ts';
import { childEnvironment } from '../children.ts';
import {
    CredentialNotStored, clientOf, clockOf, commandLine, credentialOf, instantOf, outputFor, personOf, recoveryFile, reserveDestination, type CommandRun, type Context, type Handler,
    type Io,
} from '../context.ts';
import { EXIT, failureSaid, printDiagnostic, printResult, printStepOf, projectionOf, whole } from '../output.ts';
import {
    CREDENTIALS_FILE, KEYCHAIN_SERVICE, edgeTokenAccount, readCredentialFile, readFromKeychain, sessionAccount, storeInKeychain, type Stored, type StoredCredential,
} from '../store.ts';

/**
 * A command that acts on the data plane's session this profile stores, which the administrator's is not, under `gb --admin`: refused
 * while it is prepared, before any request and before the session opens. `gb auth edge-token` among them: the administrator's session
 * mints no edge credential.
 */
function refusedUnderAdmin(command: string): never {
    if (command === 'auth edge-token') return usage('gb --admin auth edge-token: an edge credential is a child of the data plane\'s session, never of the administrator\'s; run it outside gb --admin');
    return usage(`gb --admin ${command}: the administrator's session is closed by gb --admin itself at its end; rotate or log out the data plane's session outside it`);
}

/** Whether the environment sets `name` to a value: the credential it names, beside the stored one. */
const setIn = (env: Io['env'], name: string): boolean => env[name] !== undefined && env[name] !== '';

/**
 * The words of a recovery that puts a secret in a new file, `gb --profile <p> ... auth <verb> --out`, its path next: the global flags it runs
 * with as the command had them -- a sign-in's browser left closed on a host with none among them.
 */
const intoAFile = (ctx: Context, verb: 'login' | 'edge-token'): string[] => ['gb', '--profile', ctx.profileName,
    ...['allow-working-tree', ...(verb === 'login' ? ['no-browser'] : [])].filter((flag) => ctx.globals.has(flag)).map((flag) => `--${flag}`), 'auth', verb, '--out'];

/**
 * The recovery of a secret into a new file the CLI chose in its state folder (recoveryFile); where none can be chosen no command, its
 * template with `<path>` a parameter, and why -- never a template printed as a command to run.
 */
function recoveryInto(ctx: Context, verb: 'login' | 'edge-token'): { readonly recovery: string | null; readonly recoveryTemplate?: string; readonly said: { readonly unrecovered?: string } } {
    const words = intoAFile(ctx, verb);
    const file = recoveryFile(ctx, verb === 'login' ? 'credentials' : 'edge-token');
    if ('path' in file) return { recovery: commandLine([...words, file.path]), said: {} };
    return { recovery: null, recoveryTemplate: `${commandLine(words)} <path>`, said: { unrecovered: `the CLI's state folder cannot take a file (${file.why})` } };
}

/** The data plane's session this profile keeps in the keychain, for the command that acts on it: its item, what it holds, its credential. */
async function keptSession(ctx: Context, command: string): Promise<{ readonly account: string; readonly stored: StoredCredential; readonly credential: Credential }> {
    const account = sessionAccount(ctx.profileName);
    const stored = await readFromKeychain(ctx.keychain, account);
    if (stored === null || stored.kind !== 'session') {
        throw refusedHere('credential_missing', 'reauthenticate', 'No session in the keychain', `gb ${command} acts on the session gb auth login keeps for the profile it runs under, and there is none`);
    }
    return { account, stored, credential: await credentialOf(stored) };
}

/**
 * The system's browser opened on `url`: $BROWSER when set, else the system's opener, handed the CLI's environment without its credentials
 * (children.ts); with --no-browser the URL is handed to the person.
 */
export function opener(io: Io, noBrowser: boolean): (url: string) => void {
    return (url) => {
        if (noBrowser) {
            printDiagnostic(io.streams)`gb: open this address in a browser to sign in:\n${whole(url)}`;
            return;
        }
        const given = io.env.BROWSER;
        const [command, ...args] = given !== undefined && given.trim() !== '' ? given.trim().split(/\s+/) : [io.platform === 'darwin' ? 'open' : 'xdg-open'];
        const child = spawn(command!, [...args, url], { stdio: 'ignore', env: childEnvironment(io.env) });
        child.on('error', () => printDiagnostic(io.streams)`gb: the browser did not open; open this address to sign in:\n${whole(url)}`);
        child.unref();
    };
}

/** The installation's account service's address, as the core describes it, or null for an installation with none: its sign-in then asks what it always did. */
async function accountAddress(ctx: Context): Promise<string | null> {
    try {
        return await clientOf(ctx, null).account.address();
    } catch (error) {
        if (error instanceof GenesysBrainError && error.code === 'account_service_none') return null;
        throw error;
    }
}

/**
 * A new session through the provider and the exchange: `use` data for `gb auth login`, admin for `gb --admin`, bound to `key`; and the
 * person who signed in, as the ID token the core exchanged names them (context.ts, personOf). With `account`, the account service's tokens
 * of the same sign-in, where the installation has one.
 */
export async function signIn(ctx: Context, key: KeyHeld, use: 'data' | 'admin', closeCompromise: boolean, answered?: (status: number, headers: Headers) => void,
    account?: { readonly renewed: boolean }) {
    const resource = account === undefined ? null : await accountAddress(ctx);
    const nonceSalt = newNonceSalt();
    const nonce = await nonceCommitment(key.thumbprint, nonceSalt);
    const { idToken, issuer, subject, account: tokens } = await signInThroughProvider({
        issuer: ctx.profile.issuer, clientId: ctx.profile.clientId, nonce, open: opener(ctx.io, ctx.globals.has('no-browser')), signal: ctx.io.signal,
        ...(resource === null ? {} : { account: { resource, renewed: account!.renewed, now: clockOf(ctx.io.env) } }),
    });
    const created = await clientOf(ctx, null).createSession(
        { providerToken: idToken, clientKey: key, nonceSalt, use, ...(closeCompromise ? { closeCompromise: true } : {}) },
        { signal: ctx.io.signal, ...(answered === undefined ? {} : { answered }) },
    );
    if (created.use !== use) throw refusedHere('restart_login', 'restart_login', 'The exchange minted a session of another use', `asked ${use}, minted ${created.use}`);
    return { created, person: personOf(issuer, subject), tokens };
}

/**
 * The administrator's session, opened for this process alone: a key WebCrypto holds and will not export, the session in memory, once the
 * command it runs for is prepared (main.ts).
 */
export async function openAdminSession(ctx: Context): Promise<Credential> {
    const ephemeral = await generateClientKey();
    const { created } = await signIn(ctx, ephemeral, 'admin', false);
    printDiagnostic(ctx.io.streams)`gb: the administrator's session is open, in this process's memory alone, until ${created.expiresAt}`;
    return { kind: 'session', bearer: created.bearer, clientKey: ephemeral, use: 'admin' };
}

/** The administrator's session closed with a logout, whatever ended the command; a logout that fails says so on the stderr. */
export async function closeAdminSession(ctx: Context): Promise<void> {
    const admin = ctx.admin;
    ctx.admin = null;
    if (admin === null) return;
    try {
        await clientOf(ctx, admin).deleteCurrentSession({});
        printDiagnostic(ctx.io.streams)`gb: the administrator's session is closed`;
    } catch (error) {
        printDiagnostic(ctx.io.streams)`gb: the administrator's session did not close: ${failureSaid(error)}; it ends at its expiry`;
        printStepOf(ctx.io.streams, error);
    }
}

/**
 * `gb auth login [--no-browser] [--close-compromise] [--keychain | --out <path>]`. Its destination reserved before the exchange; a store
 * failing once the session is minted said as the CLI knows it -- refused, or not confirmed, the keychain or a moved --out file perhaps
 * holding it --, its recovery a sign-in into a new file; ending the session would be one request more on that path, not made. The account
 * service's tokens go to a keychain's item of their own; into --out's file the access token alone, since the CLI writes over no file it
 * was handed and a refresh token is taken once: automation gives a management key.
 */
export const login: Handler = {
    flags: { out: { kind: 'value' }, keychain: { kind: 'switch' } },
    async run(ctx: Context, run: CommandRun): Promise<number> {
        const destination = reserveDestination(ctx, run.parsed);
        try {
            const key = await generateClientKey({ extractable: true });
            const toFile = typeof run.parsed.flags.get('out') === 'string';
            const { created, person, tokens } = await signIn(ctx, key, 'data', run.parsed.flags.get('close-compromise') === true, run.options.answered, { renewed: !toFile });
            const account = sessionAccount(ctx.profileName);
            let stored: Stored;
            try {
                stored = await destination.store(account, {
                    format: 'gb-credential/1', kind: 'session', bearer: created.bearer.reveal(), clientKey: await exportClientKey(key), use: 'data', person, expiresAt: created.expiresAt,
                    ...(toFile && tokens !== null ? { accountToken: tokens.access } : {}),
                });
            } catch (error) {
                // The session's expiry the answer's only where it is a date-time; its use the one the sign-in asked for and held. The recovery
                // a new file, never the command that failed: a keychain that did not answer meets that again.
                const { said, ...recovery } = recoveryInto(ctx, 'login');
                throw new CredentialNotStored({ credential: { kind: 'session', use: created.use, expiresAt: instantOf(created.expiresAt) }, replaced: null, ...recovery },
                    destination.where(account), error, said);
            }
            if (tokens !== null && !toFile) {
                try {
                    await storeAccountTokens(ctx.keychain!, ctx.profileName, tokens);
                } catch (error) {
                    printDiagnostic(ctx.io.streams)`gb: signed in to the core; the keychain did not confirm the account service's tokens, and gb account needs a sign-in again: ${failureSaid(error)}`;
                }
            }
            printResult(ctx.io.streams, ctx.format, projectionOf(outputFor(run.pattern.view, run.status()), created as unknown as Record<string, unknown>, stored));
            return EXIT.ok;
        } finally {
            destination.release();
        }
    },
};

/** The account service's tokens this profile keeps, given up at the provider and removed: what fails is said, and the logout goes on. */
async function dropAccountTokens(ctx: Context): Promise<void> {
    try {
        const kept = await readAccountTokens(ctx.keychain, ctx.profileName);
        if (kept === null) return;
        if (await ctx.keychain!.remove(accountTokensAccount(ctx.profileName)) === false) printDiagnostic(ctx.io.streams)`gb: the keychain's tool did not remove the account service's tokens`;
        if (kept.refresh !== null) await revokeThroughProvider({ issuer: ctx.profile.issuer, clientId: ctx.profile.clientId, refresh: kept.refresh });
    } catch (error) {
        printDiagnostic(ctx.io.streams)`gb: the account service's tokens were not all given up; what is left ends at its expiry: ${failureSaid(error)}`;
    }
}

/**
 * `gb auth logout`: the data plane's session this profile keeps in the keychain ended at the core, called with that session, its item then
 * removed while it holds that session -- a removal that fails said after the end, which it does not undo. Where GB_CREDENTIALS names a
 * session's file, that session is ended and the file left to the person to delete: the CLI removes no file it was handed.
 */
export const logout: Handler = {
    prepare(ctx) {
        if (ctx.globals.has('admin')) refusedUnderAdmin('auth logout');
    },
    async run(ctx: Context, run: CommandRun): Promise<number> {
        const file = ctx.io.env.GB_CREDENTIALS;
        if (file !== undefined && file !== '') {
            const values = readCredentialFile(file, CREDENTIALS_FILE);
            if (values.GB_SESSION === undefined || values.GB_CLIENT_KEY === undefined) {
                throw refusedHere('another_credential_named', 'fix_request', 'GB_CREDENTIALS names no session',
                    `${CREDENTIALS_FILE} holds no session for gb auth logout to end; without GB_CREDENTIALS it ends the session this profile keeps in the keychain`);
            }
            const credential = await credentialOf({ format: 'gb-credential/1', kind: 'session', bearer: values.GB_SESSION, clientKey: values.GB_CLIENT_KEY, use: 'data' });
            await run.client.deleteCurrentSession({}, { ...run.options, credential });
            printDiagnostic(ctx.io.streams)`gb: the session of ${whole(file)} is ended; the file still holds its bearer, of no use now: delete it`;
            return EXIT.ok;
        }
        // Before the request a keychain that refuses refuses the command, nothing changed; after the core's answer the session is ended.
        const { account, stored, credential } = await keptSession(ctx, 'auth logout');
        // Before the core's answer, so that a session the core ended already leaves no account token behind.
        await dropAccountTokens(ctx);
        await run.client.deleteCurrentSession({}, { ...run.options, credential });
        // A session a sign-in stored since, the logout's request among it, is kept. ITS LIMIT: a keychain's tool removes an item by its
        // account alone, holding it to no value (measured), so that a store between this read and the removal is the race left.
        let left: string | null = null;
        try {
            const held = await readFromKeychain(ctx.keychain, account);
            if (held?.bearer === stored.bearer) left = await ctx.keychain?.remove(account) === false ? 'the keychain\'s tool did not remove it' : null;
            else if (held !== null) printDiagnostic(ctx.io.streams)`gb: the session is ended; the profile's keychain item holds another, stored since: it is kept`;
        } catch (error) {
            left = failureSaid(error);
        }
        if (left !== null) {
            printDiagnostic(ctx.io.streams)`gb: the session is ended; its keychain item may still hold its bearer, of no use now, which a sign-in into the keychain writes over: ${left}`;
        }
        return EXIT.ok;
    },
};

/**
 * `gb auth rotate-key`: the data plane's session this profile keeps in the keychain bound to a new key, proved by the old one and the new,
 * called with that session, its item rewritten with the new key -- a store that fails said with a new sign-in, the old key proving it no more.
 * Refused before any request under `gb --admin`, and where the environment names another credential: GB_CREDENTIALS, GB_API_KEY or GB_CLIENT_KEY.
 */
export const rotateKey: Handler = {
    prepare(ctx) {
        if (ctx.globals.has('admin')) refusedUnderAdmin('auth rotate-key');
    },
    async run(ctx: Context, run: CommandRun): Promise<number> {
        const others = ['GB_CREDENTIALS', 'GB_API_KEY', 'GB_CLIENT_KEY'].filter((name) => setIn(ctx.io.env, name));
        if (others.length > 0) {
            throw refusedHere('another_credential_named', 'fix_request', 'The environment names another credential',
                `${others.join(', ')}: gb auth rotate-key rotates the session this profile keeps in the keychain alone, and writes over no file; run it without them`);
        }
        // Before the request a keychain that refuses refuses the command, nothing changed; once the core answered the session is bound to the
        // new key, which this process alone holds until the keychain takes it.
        const { account, stored, credential } = await keptSession(ctx, 'auth rotate-key');
        const next = await generateClientKey({ extractable: true });
        const nextKey = await exportClientKey(next);
        await run.client.rotateClientKey({ newClientKey: next }, { ...run.options, credential });
        try {
            await storeInKeychain(ctx.keychain, account, { ...stored, clientKey: nextKey });
        } catch (error) {
            const { said, ...recovery } = recoveryInto(ctx, 'login');
            throw new CredentialNotStored({ credential: { kind: 'session', use: stored.use ?? 'data', expiresAt: instantOf(stored.expiresAt) }, replaced: null, ...recovery },
                { kind: 'keychain', location: `${KEYCHAIN_SERVICE}/${account}` }, error, { ...said, rotation: true });
        }
        return EXIT.ok;
    },
};

/**
 * `gb auth edge-token [--keychain | --out <path>]`: an edge credential of the REST edge, a child of the data plane's session this profile
 * keeps, its destination reserved before the request, its gbe_ opened from a reply encrypted for the call, to a keychain's item of its own
 * or a new file at 0600, one line for `curl -H @<path>`. Refused under `gb --admin`; a store that fails, another mint into a new file recovers.
 */
export const edgeToken: Handler = {
    flags: { out: { kind: 'value' }, keychain: { kind: 'switch' } },
    prepare(ctx) {
        if (ctx.globals.has('admin')) refusedUnderAdmin('auth edge-token');
    },
    async run(ctx: Context, run: CommandRun): Promise<number> {
        const destination = reserveDestination(ctx, run.parsed);
        try {
            const created = await run.client.createEdgeToken({}, run.options);
            const account = edgeTokenAccount(ctx.profileName);
            let stored: Stored;
            try {
                stored = await destination.store(account, { format: 'gb-credential/1', kind: 'edgeToken', bearer: created.token.reveal(), audience: 'edge-rest', expiresAt: created.expiresAt });
            } catch (error) {
                // Another destination than the one that failed, a new file the CLI chose, never the same command.
                const { said, ...recovery } = recoveryInto(ctx, 'edge-token');
                throw new CredentialNotStored({ credential: { kind: 'edgeToken', audience: 'edge-rest', expiresAt: instantOf(created.expiresAt) }, replaced: null, ...recovery },
                    destination.where(account), error, said);
            }
            printResult(ctx.io.streams, ctx.format, projectionOf(outputFor(run.pattern.view, run.status()), created as unknown as Record<string, unknown>, stored));
            return EXIT.ok;
        } finally {
            destination.release();
        }
    },
};
