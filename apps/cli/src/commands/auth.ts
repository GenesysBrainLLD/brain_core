// The CLI's sessions. `gb auth login` signs a person in through the provider, in the system's browser, with a new client's
// key's commitment in the nonce, exchanges the ID token for a bound session of the data plane, and stores the session and its key -- in the
// keychain, or in a file at 0600 with --out --, printing its projection, never the bearer. `gb auth logout` ends it; `gb auth rotate-key`
// gives it a new key, proved by the old one and the new; `gb auth edge-token` mints its child for the edge, stored as the session is.
// THE ADMINISTRATOR'S SESSION is `gb --admin`'s: the same flow with `use: admin`, kept in the keychain for the 15 minutes the core gives it and
// taken up by the next `gb --admin` with no browser (adminSession.ts). Where no keychain keeps it, or under --no-keep, it is held for a key
// WebCrypto holds NOT EXTRACTABLE, so no code of this process can write it anywhere, in memory alone, and closed with a logout at the end. The
// flow separates the privileges, it does not prove a person is there. EACH COMMAND NAMES THE SESSION IT ACTS ON, called with it alone
// (context.ts picks none for them): `gb auth logout` ends the data plane's and each of the administrator's kept, `gb --admin auth logout` the
// administrator's alone; `gb auth rotate-key` gives the data plane's a new key, refused under `gb --admin`, and where the environment names
// another credential, a file never written over.

import { spawn } from 'node:child_process';
import {
    GenesysBrainError, exportClientKey, generateClientKey, importClientKeyPkcs8, newNonceSalt, nonceCommitment, refusedHere, type Credential, type KeyHeld,
} from '../../../../packages/sdk/src/index.ts';
import { adminSessionsKept, isKept, keepAdminSession, keptAdminSession, takeAway } from '../adminSession.ts';
import type { Again } from '../againClient.ts';
import { usage } from '../args.ts';
import { signInThroughProvider } from '../auth/authClient.ts';
import { childEnvironment } from '../children.ts';
import {
    CredentialNotStored, clientOf, commandLine, credentialOf, inputsOf, instantOf, outputFor, personOf, recoveryFile, reserveDestination, type CommandRun, type Context,
    type Handler, type Io,
} from '../context.ts';
import { credentialLines } from '../emptyKeys.ts';
import { EXIT, failureSaid, printDiagnostic, printProjection, printResult, printStepOf, whole } from '../output.ts';
import {
    CREDENTIALS_FILE, KEYCHAIN_SERVICE, edgeTokenAccount, readFromKeychain, sessionAccount, storeInKeychain, type Stored, type StoredCredential,
} from '../store.ts';

/**
 * A command that acts on the data plane's session this profile stores, which the administrator's is not, under `gb --admin`: refused
 * while it is prepared, before any request and before the session opens. `gb auth edge-token` among them: the administrator's session
 * mints no edge credential.
 */
function refusedUnderAdmin(command: 'auth rotate-key' | 'auth edge-token'): never {
    if (command === 'auth edge-token') return usage('gb --admin auth edge-token: an edge credential is a child of the data plane\'s session, never of the administrator\'s; run it outside gb --admin');
    return usage('gb --admin auth rotate-key: the administrator\'s session takes no new key, it ends in 15 minutes at most; rotate the data plane\'s session outside gb --admin');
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
/** The session the file GB_CREDENTIALS names keeps, at `path`, for the command that acts on it, `act` what it does to one; a file that holds none refused. */
async function fileSession(path: string, command: string, act: 'end' | 'rotate'): Promise<{ readonly stored: StoredCredential; readonly credential: Credential }> {
    const { GB_SESSION: bearer, GB_CLIENT_KEY: clientKey, GB_PERSON: person } = credentialLines(path);
    if (bearer === undefined || clientKey === undefined) {
        throw refusedHere('another_credential_named', 'fix_request', 'GB_CREDENTIALS names no session', `${CREDENTIALS_FILE} holds no session for gb ${command} to ${act}; without GB_CREDENTIALS it ${act}s the session this profile keeps in the keychain`);
    }
    const stored: StoredCredential = { format: 'gb-credential/1', kind: 'session', bearer, clientKey, use: 'data', ...(person === undefined ? {} : { person }) };
    return { stored, credential: await credentialOf(stored) };
}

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

/**
 * A new session through the provider and the exchange: `use` data for `gb auth login`, admin for `gb --admin`, bound to `key`; and the
 * person who signed in, as the ID token the core exchanged names them (context.ts, personOf).
 */
export async function signIn(ctx: Context, key: KeyHeld, use: 'data' | 'admin', closeCompromise: boolean, answered?: (status: number, headers: Headers) => void) {
    const nonceSalt = newNonceSalt();
    const nonce = await nonceCommitment(key.thumbprint, nonceSalt);
    const { idToken, issuer, subject } = await signInThroughProvider({
        issuer: ctx.profile.issuer, clientId: ctx.profile.clientId, nonce, open: opener(ctx.io, ctx.globals.has('no-browser')), signal: ctx.io.signal,
    });
    const created = await clientOf(ctx, null).createSession(
        { providerToken: idToken, clientKey: key, nonceSalt, use, ...(closeCompromise ? { closeCompromise: true } : {}) },
        { signal: ctx.io.signal, ...(answered === undefined ? {} : { answered }) },
    );
    if (created.use !== use) throw refusedHere('restart_login', 'restart_login', 'The exchange minted a session of another use', `asked ${use}, minted ${created.use}`);
    return { created, person: personOf(issuer, subject) };
}

/**
 * The administrator's session of a command, opened once the command it runs for is prepared (main.ts): the one the keychain keeps for the
 * profile, with no browser, or one signed in for and kept there. Where no keychain keeps it, said once with why, or under --no-keep, which
 * asks the keychain nothing, it is this process's alone: a key WebCrypto holds and will not export, the session in memory.
 */
export async function openAdminSession(ctx: Context): Promise<Credential> {
    let why: string | null = null;
    let keeps = !ctx.globals.has('no-keep');
    if (keeps && ctx.adminKeychain === null) [keeps, why] = [false, 'this system has no keychain gb keeps one in'];
    if (keeps) {
        try {
            const kept = await keptAdminSession(ctx);
            if (kept !== null) {
                printDiagnostic(ctx.io.streams)`gb: the administrator's session the keychain keeps is taken up, until ${kept.until}`;
                return kept.credential;
            }
        } catch (error) {
            // A keychain that refuses to say what it keeps, or did not answer in its bound, is asked to keep nothing: it would refuse again.
            [keeps, why] = [false, failureSaid(error)];
        }
    }
    let key = await generateClientKey({ extractable: keeps });
    const { created, person } = await signIn(ctx, key, 'admin', false);
    if (keeps) {
        const pkcs8 = await exportClientKey(key);
        const stored = await keepAdminSession(ctx, { bearer: created.bearer.reveal(), clientKey: pkcs8, person, expiresAt: created.expiresAt });
        if ('credential' in stored) {
            printDiagnostic(ctx.io.streams)`gb: the administrator's session is open, and kept in the keychain for the next gb --admin, until ${created.expiresAt}; gb --admin auth logout ends it before`;
            return stored.credential;
        }
        why = stored.why;
        key = await importClientKeyPkcs8(pkcs8);
    }
    printDiagnostic(ctx.io.streams)`gb: the administrator's session is open, in this process's memory alone, until ${created.expiresAt}${why === null ? '' : `: the keychain does not keep it, ${why}`}`;
    return { kind: 'session', bearer: created.bearer, clientKey: key, use: 'admin' };
}

/**
 * What a client of `gb --admin`'s does where the core takes its session no more (againClient.ts): one the keychain kept -- past its end, or
 * ended elsewhere since, by a logout, a closure or an installation made again -- is taken away and signed in for again, said; the refusal of
 * one that was this process's alone is the command's, as of any session. The core says it by one code, whatever ended the session.
 */
export const signsInAgain = (ctx: Context): Again => async (refused) => {
    const ended = ctx.admin;
    if (ended === null || !isKept(ended) || refused.code !== 'unauthorized' || refused.status !== 401) return null;
    printDiagnostic(ctx.io.streams)`gb: the core takes the administrator's session the keychain kept no more: signing in again, once`;
    await takeAway(ctx, ended);
    ctx.admin = null;
    ctx.admin = await openAdminSession(ctx);
    return ctx.admin;
};

/**
 * The administrator's session of a command that ended, whatever ended it: one the keychain keeps left to its end, for the next; one that was
 * this process's alone closed with a logout, and a logout that fails said on the stderr.
 */
export async function closeAdminSession(ctx: Context): Promise<void> {
    const admin = ctx.admin;
    ctx.admin = null;
    if (admin === null || isKept(admin)) return;
    try {
        await clientOf(ctx, admin).deleteCurrentSession({});
        printDiagnostic(ctx.io.streams)`gb: the administrator's session is closed`;
    } catch (error) {
        printDiagnostic(ctx.io.streams)`gb: the administrator's session did not close: ${failureSaid(error)}; it ends at its expiry`;
        printStepOf(ctx.io.streams, error);
    }
}

/** What a command says of the administrator's sessions it could not end, or could not read: it did what it is for without them. */
const sayAdministratorsLeft = (ctx: Context, error: unknown): void => printDiagnostic(ctx.io.streams)`gb: an administrator's session the keychain may keep for this profile was not ended: ${failureSaid(error)}; it ends 15 minutes from its sign-in at most, and gb --admin auth logout ends it before`;

/** The administrator's sessions a command found kept (adminSessionsKept) ended beside what it ends of its own, and said: whether any was. */
async function endAdministratorsToo(ctx: Context, run: CommandRun, kept: Awaited<ReturnType<typeof adminSessionsKept>>): Promise<boolean> {
    const ended = await kept.end(run.options.signal) > 0;
    if (ended) printDiagnostic(ctx.io.streams)`gb: the administrator's session the keychain kept is ended`;
    return ended;
}

/**
 * `gb auth login [--no-browser] [--close-compromise] [--keychain | --out <path>]`. Its destination reserved before the exchange; a store
 * failing once the session is minted said as the CLI knows it -- refused, or not confirmed, the keychain or a moved --out file perhaps
 * holding it --, its recovery a sign-in into a new file; ending the session would be one request more on that path, not made. With
 * --close-compromise the core ends every session of the person's, and the administrator's this machine keeps are ended and taken away.
 */
export const login: Handler = {
    // The exchange's own inputs, which the sign-in makes: a line that gives one is run, and told that it does nothing.
    flags: {
        out: { kind: 'value' }, keychain: { kind: 'switch' }, 'nonce-salt': { kind: 'value', idle: true }, 'provider-token': { kind: 'value', idle: true }, use: { kind: 'value', idle: true },
    },
    async run(ctx: Context, run: CommandRun): Promise<number> {
        for (const [flag, { idle }] of run.parsed.spec) {
            if (idle === true && run.parsed.flags.has(flag)) printDiagnostic(ctx.io.streams)`gb: --${flag} does nothing here: gb auth login makes it by itself`;
        }
        const destination = reserveDestination(ctx, run.parsed);
        try {
            const key = await generateClientKey({ extractable: true });
            const closing = run.parsed.flags.get('close-compromise') === true;
            const { created, person } = await signIn(ctx, key, 'data', closing, run.options.answered);
            if (closing) {
                try {
                    await endAdministratorsToo(ctx, run, await adminSessionsKept(ctx));
                } catch (error) {
                    sayAdministratorsLeft(ctx, error);
                }
            }
            const account = sessionAccount(ctx.profileName);
            let stored: Stored;
            try {
                stored = await destination.store(account, {
                    format: 'gb-credential/1', kind: 'session', bearer: created.bearer.reveal(), clientKey: await exportClientKey(key), use: 'data', person, expiresAt: created.expiresAt,
                });
            } catch (error) {
                // The session's expiry the answer's only where it is a date-time; its use the one the sign-in asked for and held. The recovery
                // a new file, never the command that failed: a keychain that did not answer meets that again.
                const { said, ...recovery } = recoveryInto(ctx, 'login');
                throw new CredentialNotStored({ credential: { kind: 'session', use: created.use, expiresAt: instantOf(created.expiresAt) }, replaced: null, ...recovery },
                    destination.where(account), error, said);
            }
            printProjection(ctx.io.streams, ctx.format, outputFor(run.pattern.view, run.status()), created as unknown as Record<string, unknown>, stored);
            return EXIT.ok;
        } finally {
            destination.release();
        }
    },
};

/**
 * `gb auth status`: the credential the environment or the keychain gives, as the core answers it; and, where the keychain is the one that
 * gives it, on the stderr whether it keeps an administrator's session of the profile beside it, and until when: never what holds it.
 */
export const status: Handler<Record<string, unknown>> = {
    async prepare(ctx, line) {
        if (!ctx.globals.has('admin') && !['GB_CREDENTIALS', 'GB_API_KEY', 'GB_CLIENT_KEY'].some((name) => setIn(ctx.io.env, name))) {
            const kept = await keptAdminSession(ctx);
            if (kept !== null) printDiagnostic(ctx.io.streams)`gb: the keychain keeps an administrator's session for gb --admin, until ${kept.until}; gb --admin auth logout ends it before`;
        }
        return inputsOf(ctx, line.pattern, line.operation, line.parsed);
    },
    async run(ctx, run, input) {
        printResult(ctx.io.streams, ctx.format, await run.client.getCurrentCredential(input, run.options));
        return EXIT.ok;
    },
};

/**
 * `gb --admin auth logout`: the administrator's sessions ended, the one this process holds and each the keychain keeps for the profile, its
 * item taken away. With none, refused as `gb auth logout` refuses one: nothing was there to end.
 */
async function endAdministrators(ctx: Context, run: CommandRun): Promise<number> {
    const alone = ctx.admin !== null && !isKept(ctx.admin);
    const ended = await (await adminSessionsKept(ctx)).end(run.options.signal);
    // A shell's: one the keychain kept is ended by now, and one in memory alone is closed as at the process's end.
    await closeAdminSession(ctx);
    if (ended > 0) printDiagnostic(ctx.io.streams)`gb: the administrator's session is ended, and the keychain keeps it no more`;
    else if (!alone) {
        throw refusedHere('credential_missing', 'reauthenticate', 'No administrator\'s session in the keychain', 'gb --admin auth logout ends the administrator\'s session the keychain keeps for the profile it runs under, and there is none');
    }
    return EXIT.ok;
}

/** The data plane's session the keychain keeps, ended at the core, called with itself, and its item removed while it holds that session. */
async function endStored(ctx: Context, run: CommandRun, { account, stored, credential }: Awaited<ReturnType<typeof keptSession>>): Promise<void> {
    await run.client.deleteCurrentSession({}, { ...run.options, credential });
    // A session a sign-in stored since, the logout's request among it, is kept. ITS LIMIT: a keychain's tool removes an item by its
    // account alone, holding it to no value (measured), so that a store between this read and the removal is the race left.
    let left: string | null = null;
    try {
        const held = await readFromKeychain(ctx.keychain, account);
        if (held?.bearer === stored.bearer) left = await ctx.keychain?.remove(account) === false ? 'the keychain\'s tool did not remove it' : null;
        else if (held !== null) {
            printDiagnostic(ctx.io.streams)`gb: the session is ended; the profile's keychain item holds another, stored since: it is kept`;
            return;
        }
    } catch (error) {
        left = failureSaid(error);
    }
    if (left === null) printDiagnostic(ctx.io.streams)`gb: the session is ended, and the keychain keeps it no more`;
    else {
        printDiagnostic(ctx.io.streams)`gb: the session is ended; its keychain item may still hold its bearer, of no use now, which a sign-in into the keychain writes over: ${left}`;
    }
}

/**
 * `gb auth logout`: the data plane's session this profile keeps in the keychain ended at the core, called with that session, its item then
 * removed while it holds that session -- a removal that fails said after the end, which it does not undo --, and the administrator's kept
 * beside it, since whoever logs out leaves nothing of theirs. Where GB_CREDENTIALS names a session's file, that session is ended in the place
 * of the keychain's and the file left to the person to delete: the CLI removes no file it was handed.
 */
export const logout: Handler = {
    async run(ctx: Context, run: CommandRun): Promise<number> {
        if (ctx.globals.has('admin')) return endAdministrators(ctx, run);
        const file = ctx.io.env.GB_CREDENTIALS;
        if (file !== undefined && file !== '') {
            const { credential } = await fileSession(file, 'auth logout', 'end');
            // The keychain is not where this session is: one that does not answer is said, and refuses nothing here.
            const kept = await adminSessionsKept(ctx).catch((error: unknown) => {
                sayAdministratorsLeft(ctx, error);
                return null;
            });
            await run.client.deleteCurrentSession({}, { ...run.options, credential });
            printDiagnostic(ctx.io.streams)`gb: the session of ${whole(file)} is ended; the file still holds its bearer, of no use now: delete it`;
            if (kept !== null) await endAdministratorsToo(ctx, run, kept);
            return EXIT.ok;
        }
        // Before the requests a keychain that refuses refuses the command, nothing changed.
        const kept = await adminSessionsKept(ctx);
        const stored = await keptSession(ctx, 'auth logout').catch((error: unknown) => {
            if (error instanceof GenesysBrainError && error.code === 'credential_missing') return error;
            throw error;
        });
        // Each ended whether or not the core ends the other; with neither there, the command is refused.
        let ended = false;
        try {
            if (!(stored instanceof GenesysBrainError)) await endStored(ctx, run, stored);
        } finally {
            ended = await endAdministratorsToo(ctx, run, kept);
        }
        if (stored instanceof GenesysBrainError && !ended) throw stored;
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
        printDiagnostic(ctx.io.streams)`gb: the session's key is rotated: the keychain keeps the new one, and the old one proves the session no more`;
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
            printProjection(ctx.io.streams, ctx.format, outputFor(run.pattern.view, run.status()), created as unknown as Record<string, unknown>, stored);
            return EXIT.ok;
        } finally {
            destination.release();
        }
    },
};
