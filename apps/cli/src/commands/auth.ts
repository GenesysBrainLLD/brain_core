// The CLI's sessions. `gb auth login` signs a person in through the provider, in the system's browser, with a new client's
// key's commitment in the nonce, exchanges the ID token for a bound session of the data plane, and stores the session and its key -- in the
// keychain, or in a file at 0600 with --out --, printing its projection, never the bearer. `gb auth logout` ends it; `gb auth rotate-key`
// gives it a new key, proved by the old one and the new; `gb auth edge-token` mints its child for the edge, stored as the session is.
// THE ADMINISTRATOR'S SESSION is `gb --admin`'s: the same flow with `use: admin`, kept in the keychain for the 15 minutes the core gives it
// and taken up by the next `gb --admin` with no browser (adminSession.ts), whoever signed in for it: said where that is another person than
// the data plane's session is of, whose sign-in ends it. A PROCESS ADMINISTERS AS ONE PERSON to its end, the one of the first session it
// opened: the session it finds next, or signs in for, is asked nothing where it is another's (actsAs). Under --no-keep, on a line or in the
// profile, or on a system with no keychain, the session is in this process's memory alone, bound to a key WebCrypto makes NOT EXTRACTABLE,
// which no code of the process can write anywhere, and closed with a logout at the end; so it is where a keychain was to keep it and did not,
// its key, which that keychain was handed, held so from then on. The flow separates the privileges, it does not prove a person is there. EACH
// COMMAND NAMES THE SESSION IT ACTS ON, called with it alone (context.ts picks none for them): `gb auth logout` ends each of the
// administrator's kept and then the data plane's, `gb --admin auth logout` the administrator's alone; `gb auth rotate-key` gives the data
// plane's a new key, refused under `gb --admin`, and where the environment names another credential, a file never written over.

import { spawn } from 'node:child_process';
import {
    GenesysBrainError, exportClientKey, generateClientKey, importClientKeyPkcs8, newNonceSalt, nonceCommitment, refusedHere, type Credential, type KeyHeld,
} from '../../../../packages/sdk/src/index.ts';
import { endAdminSessions, isKept, keepAdminSession, keepsNone, keptAdminSession, takeAway, type Ending } from '../adminSession.ts';
import type { Again } from '../againClient.ts';
import { usage } from '../args.ts';
import { cutSignIn, signInThroughProvider } from '../auth/authClient.ts';
import { childEnvironment } from '../children.ts';
import {
    CredentialNotStored, KEPT_SESSION, clientOf, commandLine, credentialOf, inputsOf, instantOf, outputFor, personOf, recoveryFile, reserveDestination, type CommandRun, type Context,
    type Handler, type Io,
} from '../context.ts';
import { credentialLines, sayEmptyCredentials } from '../emptyKeys.ts';
import { EXIT, failureOf, failureSaid, printDiagnostic, printProjection, printResult, printStepOf, whole } from '../output.ts';
import {
    CREDENTIALS_FILE, KEYCHAIN_SERVICE, edgeTokenAccount, readFromKeychain, sessionAccount, storeInKeychain, type Stored, type StoredCredential,
} from '../store.ts';
import { FAILED_HERE } from '../../../../packages/surface/src/problems.ts';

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

/** The data plane's session a command acts on: the keychain's item that keeps it, null where a file does; what is kept; the credential it makes. */
type DataSession = { readonly account: string | null; readonly stored: StoredCredential; readonly credential: Credential };

/**
 * The data plane's session this profile keeps in the keychain, for the command that acts on it: its item, what it holds, its credential. A
 * keychain whose tool failed is refused by its name, never taken for one that keeps none, which whoever logs out would believe.
 */
async function keptSession(ctx: Context, command: string): Promise<DataSession & { readonly account: string }> {
    const account = sessionAccount(ctx.profileName);
    const stored = await readFromKeychain(ctx.keychain, account, undefined, 'refused');
    const kept = stored !== null && stored.kind === 'session';
    sayEmptyCredentials(ctx.io, kept ? KEPT_SESSION : null);
    if (!kept) {
        throw refusedHere('credential_missing', 'reauthenticate', 'No session in the keychain', `gb ${command} acts on the session gb auth login keeps for the profile it runs under, and there is none`);
    }
    return { account, stored, credential: await credentialOf(stored) };
}

/** The session the file GB_CREDENTIALS names keeps, at `path`, for the command that acts on it, `act` what it does to one; a file that holds none refused. */
async function fileSession(path: string, command: string, act: 'end' | 'rotate'): Promise<DataSession> {
    const { GB_SESSION: bearer, GB_CLIENT_KEY: clientKey, GB_PERSON: person } = credentialLines(path);
    if (bearer === undefined || clientKey === undefined) {
        throw refusedHere('another_credential_named', 'fix_request', 'GB_CREDENTIALS names no session', `${CREDENTIALS_FILE} holds no session for gb ${command} to ${act}; without GB_CREDENTIALS it ${act}s the session this profile keeps in the keychain`);
    }
    const stored: StoredCredential = { format: 'gb-credential/1', kind: 'session', bearer, clientKey, use: 'data', ...(person === undefined ? {} : { person }) };
    return { account: null, stored, credential: await credentialOf(stored) };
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
    ).catch((error: unknown) => { throw ctx.io.signal.aborted ? cutSignIn() : error; });
    if (created.use !== use) throw refusedHere('restart_login', 'restart_login', 'The exchange minted a session of another use', `asked ${use}, minted ${created.use}`);
    return { created, person: personOf(issuer, subject) };
}

/** Whether the keychain is to keep the session a command signs in for; and why not, where neither --no-keep nor the profile asked for that. */
type Keeping = { readonly keeps: boolean; readonly why: string | null };

/**
 * Said where the administrator's session the keychain keeps is of another person than the data plane's, as each names whose it is: the session
 * of the file GB_CREDENTIALS names, or, where that names nobody, the one the keychain keeps for the profile. Whoever administers from another
 * account of theirs reads it, and whoever finds here the session somebody else left is told how to end it. Where neither names a person
 * nothing is said.
 */
async function sayWhose(ctx: Context, person: string): Promise<void> {
    const inFile = async () => (setIn(ctx.io.env, 'GB_CREDENTIALS') ? credentialLines(ctx.io.env.GB_CREDENTIALS!).GB_PERSON || undefined : undefined);
    const inKeychain = async () => (await readFromKeychain(ctx.keychain, sessionAccount(ctx.profileName)))?.person;
    const signedIn = await inFile().catch(() => undefined) ?? await inKeychain().catch(() => undefined);
    if (typeof signedIn !== 'string' || signedIn === person) return;
    printDiagnostic(ctx.io.streams)`gb: it is of another person than the one gb auth login signed in: gb --admin auth logout ends it, for the next gb --admin to sign in`;
}

/**
 * Whether the process administers as `person`, whose session it found next or signed in for: as the first it did, to its end. Another
 * person's stops it, and is said, by no name: the session is theirs for a new command to take up, never for this one.
 */
function actsAs(ctx: Context, person: string): boolean {
    ctx.acting.person ??= person;
    if (ctx.acting.person === person) return true;
    ctx.acting.stopped = true;
    const what = ctx.shell ? 'shell' : 'command';
    printDiagnostic(ctx.io.streams)`gb: the administrator's session is now another person's: this ${what} acts as the person it began as, and asks the core nothing with it; a new ${what} acts as them`;
    return false;
}

/** The refusal of what a stopped shell is asked of the administrator's (actsAs): nothing of it is asked of the core or of the keychain. */
const stoppedHere = (): GenesysBrainError => refusedHere('admin_session_required', 'use_admin_session', 'The administrator\'s session is now another person\'s',
    'the administrator\'s session is now another person\'s, and this shell acts as the person it began as: nothing was asked of the core', { nextStep: 'Open a new shell, gb --admin: it acts as them, or, once gb --admin auth logout has ended their session, as whoever signs in.' });

/** The administrator's session the keychain keeps for the profile, taken up with no browser, and said, null where it is another person's than the process acts as; or, where it gives none, whether it is to keep the next. */
async function takenUp(ctx: Context): Promise<Credential | Keeping | null> {
    if (keepsNone(ctx)) return { keeps: false, why: null };
    if (ctx.adminKeychain === null) return { keeps: false, why: 'this system has no keychain gb keeps one in' };
    try {
        const kept = await keptAdminSession(ctx);
        if (kept === null) return { keeps: true, why: null };
        if (!actsAs(ctx, kept.person)) return null;
        printDiagnostic(ctx.io.streams)`gb: the administrator's session is open, the one the keychain keeps, until ${kept.until}`;
        await sayWhose(ctx, kept.person);
        return kept.credential;
    } catch (error) {
        // A keychain that refuses to say what it keeps, or did not answer in its bound, is asked to keep nothing: it would refuse again.
        return { keeps: false, why: failureSaid(error) };
    }
}

/**
 * The administrator's session signed in for, and kept in the keychain. Where no keychain keeps it, said once with why, or where none is to
 * (keepsNone), the keychain asked nothing, it is this process's alone: a key WebCrypto holds and will not export, the session in memory. Null
 * where whoever signed in is another person than the process acts as: what the keychain keeps is theirs there, and what it does not is closed.
 */
async function signedInFor(ctx: Context, { keeps, why: unkept }: Keeping): Promise<Credential | null> {
    let why = unkept;
    let key = await generateClientKey({ extractable: keeps });
    const { created, person } = await signIn(ctx, key, 'admin', false);
    if (keeps) {
        const pkcs8 = await exportClientKey(key);
        const stored = await keepAdminSession(ctx, { bearer: created.bearer.reveal(), clientKey: pkcs8, person, expiresAt: created.expiresAt });
        if ('credential' in stored) {
            printDiagnostic(ctx.io.streams)`gb: the administrator's session is open, and kept in the keychain for the next gb --admin, until ${created.expiresAt}; gb --admin auth logout ends it before`;
            await sayWhose(ctx, person);
            return actsAs(ctx, person) ? stored.credential : null;
        }
        why = stored.why;
        key = await importClientKeyPkcs8(pkcs8);
    }
    printDiagnostic(ctx.io.streams)`gb: the administrator's session is open, in this process's memory alone, until ${created.expiresAt}${why === null ? '' : `: the keychain does not keep it, ${why}`}`;
    const session: Credential = { kind: 'session', bearer: created.bearer, clientKey: key, use: 'admin' };
    if (actsAs(ctx, person)) return session;
    ctx.admin = session;
    await closeAdminSession(ctx);
    return null;
}

/**
 * The administrator's session of a command, opened once the command it runs for is prepared (main.ts): the one the keychain keeps, or one
 * signed in for; refused in a shell stopped at another person's session (actsAs), at this line or at one before it.
 */
export async function openAdminSession(ctx: Context): Promise<Credential> {
    const kept = ctx.acting.stopped ? null : await takenUp(ctx);
    const session = kept !== null && 'keeps' in kept ? await signedInFor(ctx, kept) : kept;
    if (session === null) throw stoppedHere();
    return session;
}

/**
 * Why the core takes a kept session no more, as the command that called with it says it, or null where the refusal is the command's: by one
 * code whatever ended the session, and by another one that is the data plane's at the core, whatever its item says it is for.
 */
const keptNoMore = ({ code, status }: GenesysBrainError): string | null => (code === 'unauthorized' && status === 401 ? 'the core takes the administrator\'s session the keychain kept no more'
    : code === 'admin_session_required' && status === 403 ? 'the session the keychain kept in the administrator\'s place is none of the administrator\'s at the core' : null);

/**
 * What a client of `gb --admin`'s calls with where the core takes its session no more (againClient.ts): one the keychain kept -- past its
 * end, or ended elsewhere since, by a logout, a closure or an installation made again -- is taken away, and the command goes on with another
 * the keychain keeps, since what ended one of a person's may have ended all, or, none left, with one it signs in for, ONCE A COMMAND, each
 * step said; and, where that one is another person's (actsAs), ends with the refusal. The refusal of a session that was this process's alone
 * is the command's, as of any; and so is one of the person, who is told how to be another, since no command signs in while the session is kept.
 * What fails as it signs in is a refusal too, whatever it is, for the command's to say what became of the write the call was for.
 */
export function signsInAgain(ctx: Context): Again {
    let signedIn = false;
    const again: Again = async (refused) => {
        const ended = ctx.admin;
        if (ended === null || !isKept(ended)) return null;
        const say = printDiagnostic(ctx.io.streams);
        if (refused.code === 'not_a_member') say`gb: the core refuses this to the person of the administrator's session the keychain keeps: to sign in as another, gb --admin auth logout ends it first`;
        const why = keptNoMore(refused);
        if (signedIn || why === null) return null;
        say`gb: ${why}: it is taken away`;
        await takeAway(ctx, ended);
        ctx.admin = null;
        const kept = await takenUp(ctx);
        if (kept !== null && 'keeps' in kept) {
            signedIn = true;
            say`gb: signing in again, once`;
            ctx.admin = await signedInFor(ctx, kept);
        } else ctx.admin = kept;
        return ctx.admin;
    };
    return (refused) => again(refused).catch((error: unknown) => { throw error instanceof GenesysBrainError ? error : interrupted(ctx, error); });
}

/** This process's own administrator's session closed with a logout, where it has one the keychain does not keep, and said: whether it had. */
async function closeOwn(ctx: Context): Promise<boolean> {
    if (ctx.admin === null || isKept(ctx.admin)) return false;
    await clientOf(ctx, ctx.admin).deleteCurrentSession({});
    ctx.admin = null;
    printDiagnostic(ctx.io.streams)`gb: the administrator's session is closed`;
    return true;
}

/**
 * The administrator's session of a command that ended, whatever ended it: one the keychain keeps left to its end, for the next; one that was
 * this process's alone closed with a logout, and a logout that fails said on the stderr.
 */
export async function closeAdminSession(ctx: Context): Promise<void> {
    try {
        await closeOwn(ctx);
    } catch (error) {
        printDiagnostic(ctx.io.streams)`gb: the administrator's session did not close: ${failureSaid(error)}; it ends at its expiry`;
        printStepOf(ctx.io.streams, error);
    } finally {
        ctx.admin = null;
    }
}

/**
 * What a command says of the administrator's sessions it ended (endAdminSessions), once and in these words whatever the command: all of them,
 * on the stderr, `whose` they were where they are another's; none, by nothing. Where one may be active still, the refusal that says how many it
 * ended, until when the others may be, why and what ends them: a logout ends with it, its exit status the cause's; a sign-in says it.
 */
function endingSaid(ctx: Context, { ended, left }: Ending, whose = ''): GenesysBrainError | null {
    const one = ended === 1;
    if (left === null) {
        if (ended > 0) printDiagnostic(ctx.io.streams)`gb: the administrator's ${one ? 'session' : `${ended} sessions`}${whose} ${one ? 'is' : 'are'} ended, and the keychain keeps ${one ? 'it' : 'them'} no more`;
        return null;
    }
    const by = left.why instanceof GenesysBrainError ? left.why : interrupted(ctx, left.why);
    return new GenesysBrainError({
        code: by.code, action: by.action, retryable: by.retryable, status: by.status, title: 'An administrator\'s session may be active still',
        detail: `${ended === 0 ? 'no administrator\'s session was ended; one' : `${ended} of the administrator's sessions ${one ? 'is' : 'are'} ended; another`} of this profile's may be active until its 15 minutes are over: ${failureSaid(by)}`,
        nextStep: left.ends,
    });
}

/** A failure that is none of the client's refusals, as the refusal of a command that ends sessions: the signal that stopped it, or the CLI's own. */
const interrupted = (ctx: Context, error: unknown): GenesysBrainError => (ctx.io.signal.aborted ? refusedHere('interrupted', 'none', 'The command was interrupted', 'a signal stopped it')
    : refusedHere('internal', 'none', 'The CLI failed', failureOf(error) ?? undefined, { nextStep: FAILED_HERE }));

/** What may be left of the administrator's sessions said on the stderr, by a command that did what it is for: its exit status is not theirs. */
function sayLeft(ctx: Context, left: GenesysBrainError | null): void {
    if (left === null) return;
    printDiagnostic(ctx.io.streams)`gb: ${left.detail}`;
    printStepOf(ctx.io.streams, left);
}

/**
 * The administrator's sessions the keychain keeps, ended by a sign-in: each, where it closed a compromise, or those of another person than
 * the one who signed in, `person`, for whoever the profile is from now on is not to act with them. What may be left is said, and refuses
 * nothing of the sign-in.
 */
async function endAdministratorsOf(ctx: Context, run: CommandRun, person: string | null): Promise<void> {
    const ending = await endAdminSessions(ctx, run.options.signal, person === null ? undefined : (whose) => whose !== person);
    sayLeft(ctx, endingSaid(ctx, ending, person === null ? '' : ', another person\'s,'));
}

/**
 * `gb auth login [--no-browser] [--close-compromise] [--keychain | --out <path>]`. Its destination reserved before the exchange; a store
 * failing once the session is minted said as the CLI knows it -- refused, or not confirmed, the keychain or a moved --out file perhaps
 * holding it --, its recovery a sign-in into a new file; ending the session would be one request more on that path, not made. The
 * administrator's sessions the keychain keeps are ended with it (endAdministratorsOf): each with --close-compromise, wherever this one goes,
 * the core having ended every session of the person's; another person's, where the keychain keeps this one, once it does.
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
            if (closing) await endAdministratorsOf(ctx, run, null);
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
            if (!closing && stored.kind === 'keychain') await endAdministratorsOf(ctx, run, person);
            return EXIT.ok;
        } finally {
            destination.release();
        }
    },
};

/**
 * On the stderr, whether the keychain keeps an administrator's session of the profile, and until when: never what holds it; and that the
 * profile keeps none, where it was made so, one kept before it said beside it. A keychain that does not say is said, and refuses nothing here;
 * but one that did not answer in its bound refuses the command where the credential it calls with is the keychain's too, which would only be
 * waited for again.
 */
async function sayAdministratorKept(ctx: Context): Promise<void> {
    const say = printDiagnostic(ctx.io.streams);
    const none = Boolean(ctx.profile.noKeep);
    if (none) say`gb: this profile keeps no administrator's session: each gb --admin under it signs in, and its session ends with it`;
    try {
        const kept = await keptAdminSession(ctx);
        if (kept !== null) say`gb: the keychain ${none ? 'still keeps an administrator\'s session, which no gb --admin under this profile takes up' : 'keeps an administrator\'s session for gb --admin'}, until ${kept.until}; gb --admin auth logout ends it before`;
    } catch (error) {
        const named = ['GB_CREDENTIALS', 'GB_API_KEY', 'GB_CLIENT_KEY'].some((name) => setIn(ctx.io.env, name));
        if (!named && error instanceof GenesysBrainError && error.code === 'keychain_unavailable') throw error;
        say`gb: whether the keychain keeps an administrator's session is not known: ${failureSaid(error)}`;
    }
}

/** `gb auth status`: the credential the environment or the keychain gives, as the core answers it, and whether an administrator's session is kept beside it. */
export const status: Handler<Record<string, unknown>> = {
    async prepare(ctx, line) {
        if (!ctx.globals.has('admin')) await sayAdministratorKept(ctx);
        return inputsOf(ctx, line.pattern, line.operation, line.parsed);
    },
    async run(ctx, run, input) {
        printResult(ctx.io.streams, ctx.format, await run.client.getCurrentCredential(input, run.options));
        return EXIT.ok;
    },
};

/** What to run where a shell's own session, in its memory alone, may be active still: with it, what the keychain keeps is ended too. */
const ENDS_ITS_OWN = 'Run auth logout in this shell again: it ends what is left.';

/**
 * `gb --admin auth logout`: the administrator's sessions ended, the one this process holds and each the keychain keeps for the profile, its
 * item taken away; in a shell, of the person it acts as alone (actsAs), another's left and said, and its own, where the core did not end it,
 * still its own to end. With none, refused as `gb auth logout` refuses one: nothing was there to end.
 */
async function endAdministrators(ctx: Context, run: CommandRun): Promise<number> {
    if (ctx.acting.stopped) throw stoppedHere();
    const { person } = ctx.acting;
    const own = await closeOwn(ctx).then((closed) => ({ closed, left: null }), (why: unknown) => ({ closed: false, left: { why, ends: ENDS_ITS_OWN, unread: false } }));
    const ending = await endAdminSessions(ctx, run.options.signal, person === null ? undefined : (whose) => whose === person);
    // A shell's that the keychain kept is ended by now, or is met again by the next command.
    if (own.left === null) ctx.admin = null;
    const left = endingSaid(ctx, { ...ending, left: own.left ?? ending.left });
    if (left !== null) throw left;
    if (ending.others > 0) printDiagnostic(ctx.io.streams)`gb: the keychain keeps an administrator's session of another person too, which this shell leaves: gb --admin auth logout, outside it, ends it`;
    if (ending.ended === 0 && !own.closed) {
        throw refusedHere('credential_missing', 'reauthenticate', 'No administrator\'s session in the keychain', 'gb --admin auth logout ends the administrator\'s session the keychain keeps for the profile it runs under, and there is none');
    }
    return EXIT.ok;
}

/** The item of the data plane's session that a logout ended, removed from the keychain while it holds that session, and said. */
async function takeStoredAway(ctx: Context, account: string, stored: StoredCredential): Promise<void> {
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
 * `gb auth logout`: each of the administrator's sessions the keychain keeps for this profile ended, since whoever logs out leaves nothing of
 * theirs, and then the data plane's, called with itself: the one this profile keeps in the keychain, or, in its place, the one of the file
 * GB_CREDENTIALS names, which is left to the person to delete: the CLI removes no file it was handed. Each is ended whether or not the other
 * is, and with neither there the command is refused. Refused too, whatever it ended, where one may be active still; but for a file's, ended
 * beside a keychain that does not say what it keeps, as on a machine whose keychain nobody uses: that is said.
 */
export const logout: Handler = {
    async run(ctx: Context, run: CommandRun): Promise<number> {
        if (ctx.globals.has('admin')) return endAdministrators(ctx, run);
        const file = setIn(ctx.io.env, 'GB_CREDENTIALS') ? ctx.io.env.GB_CREDENTIALS! : null;
        // A file that refuses its session refuses the command before any request, and so does a keychain that did not answer in its bound, which
        // would only be waited for again. One that refuses the session at once, or gives an item nobody can read, refuses it after the administrator's.
        const session = file !== null ? await fileSession(file, 'auth logout', 'end') : await keptSession(ctx, 'auth logout').catch((error: unknown) => {
            if (error instanceof GenesysBrainError && error.code !== 'keychain_unavailable') return error;
            throw error;
        });
        // The administrator's first, which can do the most: what a signal between the two leaves is the lesser.
        const ending = await endAdminSessions(ctx, run.options.signal);
        const left = endingSaid(ctx, ending);
        if (session instanceof GenesysBrainError) {
            const none = session.code === 'credential_missing';
            if (!none) sayLeft(ctx, left);
            if (!none || (left === null && ending.ended === 0)) throw session;
        } else {
            try {
                await run.client.deleteCurrentSession({}, { ...run.options, credential: session.credential });
            } catch (error) {
                sayLeft(ctx, left);
                if (!ctx.io.signal.aborted) throw error;
                throw refusedHere('interrupted', 'none', 'The logout was interrupted', `a signal stopped it before the core said that the session of ${file === null ? 'gb auth login' : CREDENTIALS_FILE} is ended: it may be active still`,
                    { nextStep: 'Run gb auth logout again: it ends what is left.' });
            }
            if (session.account !== null) await takeStoredAway(ctx, session.account, session.stored);
            else printDiagnostic(ctx.io.streams)`gb: the session of ${CREDENTIALS_FILE} is ended; the file still holds its bearer, of no use now: delete it`;
        }
        if (left !== null && (file === null || ending.left?.unread !== true)) throw left;
        sayLeft(ctx, left);
        return EXIT.ok;
    },
};

/**
 * A session bound to a new key at the core, proved by the old one and the new, and called with itself; then kept by `store`, at `where`, with
 * that key, which this process alone holds until then: a store that fails is said with a new sign-in, the old key proving the session no more.
 */
async function rotated(ctx: Context, run: CommandRun, { stored, credential }: DataSession, where: Stored, store: (next: StoredCredential) => Promise<unknown>): Promise<void> {
    const next = await generateClientKey({ extractable: true });
    const clientKey = await exportClientKey(next);
    await run.client.rotateClientKey({ newClientKey: next }, { ...run.options, credential });
    try {
        await store({ ...stored, clientKey });
    } catch (error) {
        const { said, ...recovery } = recoveryInto(ctx, 'login');
        throw new CredentialNotStored({ credential: { kind: 'session', use: stored.use ?? 'data', expiresAt: instantOf(stored.expiresAt) }, replaced: null, ...recovery }, where, error, { ...said, rotation: true });
    }
}

/**
 * The rotation of the session a file keeps, `file` the one GB_CREDENTIALS names: into the new file `--out` names, reserved before the request,
 * and never over the one that kept it, which is left to the person to delete.
 */
async function rotateFile(ctx: Context, run: CommandRun, file: string): Promise<number> {
    const out = run.parsed.flags.get('out');
    if (typeof out !== 'string') {
        throw refusedHere('another_credential_named', 'fix_request', 'The session is a file\'s, and no new file is named for it',
            'GB_CREDENTIALS: gb auth rotate-key writes over no file, and puts the session under its new key in a new one, --out <path>; without GB_CREDENTIALS it rotates the session this profile keeps in the keychain');
    }
    const session = await fileSession(file, 'auth rotate-key', 'rotate');
    const destination = reserveDestination(ctx, run.parsed);
    try {
        const where = destination.where('');
        await rotated(ctx, run, session, where, (next) => destination.store('', next));
        printDiagnostic(ctx.io.streams)`gb: the session's key is rotated: name the file of --out, which keeps the session with the new one, in GB_CREDENTIALS from now on, and delete the one it names now, whose key proves the session no more`;
        return EXIT.ok;
    } finally {
        destination.release();
    }
}

/**
 * `gb auth rotate-key [--out <path>]`: a session of the data plane bound to a new key: the one a file keeps, which GB_CREDENTIALS names, into
 * a new file (rotateFile), or the one this profile keeps in the keychain, its item rewritten with the new key. Refused before any request
 * under `gb --admin`, where the environment names an API key, and with `--out` where no file keeps the session.
 */
export const rotateKey: Handler = {
    flags: { out: { kind: 'value' } },
    prepare(ctx, line) {
        if (ctx.globals.has('admin')) refusedUnderAdmin('auth rotate-key');
        if (line.parsed.flags.has('out') && !setIn(ctx.io.env, 'GB_CREDENTIALS')) {
            usage('--out is the new file of a session that a file keeps, which GB_CREDENTIALS names: the session the keychain keeps is rotated in its item');
        }
    },
    async run(ctx: Context, run: CommandRun): Promise<number> {
        const keys = ['GB_API_KEY', 'GB_CLIENT_KEY'].filter((name) => setIn(ctx.io.env, name));
        if (keys.length > 0) {
            throw refusedHere('another_credential_named', 'fix_request', 'The environment names another credential',
                `${keys.join(', ')}: gb auth rotate-key rotates a session, the one this profile keeps in the keychain or the one of the file GB_CREDENTIALS names: run it without them`);
        }
        const file = ctx.io.env.GB_CREDENTIALS;
        if (file !== undefined && file !== '') return rotateFile(ctx, run, file);
        // Before the request a keychain that refuses refuses the command, nothing changed.
        const session = await keptSession(ctx, 'auth rotate-key');
        await rotated(ctx, run, session, { kind: 'keychain', location: `${KEYCHAIN_SERVICE}/${session.account}` }, (next) => storeInKeychain(ctx.keychain, session.account, next));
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
