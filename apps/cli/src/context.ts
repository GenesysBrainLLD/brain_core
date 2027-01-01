// What a command of the CLI runs with: its process's streams and environment, the user's profile and the
// working folder's manifest, the keychain, and the credential its operation is called with -- the CI's variables, a credentials file,
// the keychain's key of the manifest's app or the session of `gb auth login`, or `gb --admin`'s session for the administration
// (adminSession.ts) --; and a command's words and flags read off the view (packages/surface/emitted/cli.json, through the generated table).

import { createHash, randomBytes } from 'node:crypto';
import { lstatSync, mkdirSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import {
    CLI_COMMANDS, GenesysBrain, GenesysBrainError, LOCAL_COMMANDS, OPERATIONS, RELEASE, SCHEMAS, Secret, importClientKeyPkcs8, knowSecret, refusedHere, type CliCommandView, type CliOutput,
    type ClientOperation, type ClientOptions, type Credential, type OperationId, type RefusalCode,
} from '../../../packages/sdk/src/index.ts';
import { IDEMPOTENCY_KEY, MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../../../packages/seal/src/formats.ts';
import { atPlace } from '../../../packages/surface/src/jsonSchema.ts';
import { USER_AGENT, userAgentOf } from '../../../packages/surface/src/userAgent.ts';
import { AgainClient, type Again } from './againClient.ts';
import { flagOf, kebab, usage, valueOf, type FlagSpec, type Parsed } from './args.ts';
import { credentialLines, sayEmptyCredentials } from './emptyKeys.ts';
import type { Format, Streams } from './output.ts';
import { PROFILE_ANCHOR, anchorStateFile, callStores, certificatesFile, readAnchor, withManifest, type Manifest, type Places, type Profile } from './profile.ts';
import {
    KEYCHAIN_SERVICE, PROFILE_KEYCHAIN, credentialFileText, edgeTokenFileText, keychainFileProblem, keyAccount, outcomeUnknown, readFromKeychain,
    reserveSecretFile, secretFileTarget, sessionAccount, storeInKeychain, type Keychain, type ServiceKeychain, type Stored, type StoredCredential, type StoredEdgeToken,
} from './store.ts';
import { platformCodeOf } from '../../../packages/sdk/src/client.ts';
import { codeOf, readFile, textOf, unreadable } from './text.ts';

/** What the CLI runs with: its arguments, its environment, its streams. */
export type Io = {
    readonly argv: readonly string[];
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly cwd: string;
    readonly platform: string;
    readonly streams: Streams;
    /** All of the stdin, as text. */
    readonly stdin: () => Promise<string>;
    /**
     * A file a command reads, whole, by its path: every command's read of a file goes through it, so that a shell, which replaces it as it
     * replaces `stdin`, refuses a path that opens to its stdin for any command (main.ts).
     */
    readonly read: (path: string) => Buffer;
    /** The stdin's lines as they come: the local MCP server's messages. */
    readonly lines: () => AsyncIterable<string>;
    /** The stdin's bytes as they come: a shell reads its lines off them, each bounded (main.ts, boundedLines). */
    readonly input: () => AsyncIterable<Uint8Array>;
    /** Aborted at SIGINT, SIGTERM or SIGHUP. */
    readonly signal: AbortSignal;
    /**
     * The terminals the process writes to, as gb.ts reads them: whether its stdout is one, where a shell's text is a person's
     * (clearByDefault), and its columns, which a help is written in (help.ts); its stderr's columns where the stderr is one, null where it is
     * none, which the banner is chosen by (banner.ts). Absent, none, as in a suite's Io.
     */
    readonly terminal?: { readonly out: boolean; readonly outColumns?: number | null; readonly errColumns: number | null };
    /** Told as the local MCP server starts: what runs is its host's to end, and a host that ends it may read it no more (gb.ts). */
    readonly serves?: () => void;
};

/**
 * Whom a process acts as under `gb --admin`: the person of its first administrator's session (personOf), to its end, null before it; and whether
 * the session it found next was another person's, which stops it: it takes none up from then on (commands/auth.ts, actsAs).
 */
export type Acting = { person: string | null; stopped: boolean };

/** What a command runs with once its profile is read. */
export type Context = {
    readonly io: Io;
    readonly format: Format;
    readonly globals: ReadonlyMap<string, string | true>;
    readonly places: Places;
    readonly manifest: Manifest | null;
    readonly profileName: string;
    readonly profile: Profile;
    readonly keychain: Keychain | null;
    /** Where `gb --admin` keeps its sessions for this profile, items of their own (adminSession.ts), or null where the system has no keychain. */
    readonly adminKeychain: ServiceKeychain | null;
    /** The administrator's session, under `gb --admin` alone: kept in the keychain, or this process's alone (adminSession.ts). */
    admin: Credential | null;
    /** Whom the process administers as: one for a shell and every command typed in it. */
    readonly acting: Acting;
    /**
     * Whether the command was typed in a shell a person opened, `gb shell` or `gb --admin` with no command, never run alone: where alone a
     * reply asked with no consent may come in clear (clearByDefault).
     */
    readonly shell: boolean;
};

/** A command of the view, its words and the flags its text names. */
export type Pattern = { readonly view: CliCommandView; readonly words: readonly string[]; readonly placeholders: readonly string[]; readonly embedded: readonly string[] };

function patternOf(view: CliCommandView): Pattern {
    const tokens = view.command.split(' ').slice(1);
    const words: string[] = [];
    const placeholders: string[] = [];
    const embedded: string[] = [];
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i]!;
        if (token.startsWith('--')) {
            embedded.push(token.slice(2));
            if (tokens[i + 1]?.startsWith('<') === true) i += 1;
        } else if (token.startsWith('<')) placeholders.push(token.slice(1, -1));
        else words.push(token);
    }
    return { view, words, placeholders, embedded };
}

/** Every command of the view over an operation the core serves. */
export const PATTERNS: readonly Pattern[] = CLI_COMMANDS.map(patternOf);

/** Every command's words, the view's and the CLI's own: what a line's words are read against. */
const COMMAND_WORDS: ReadonlyArray<readonly string[]> = [...PATTERNS.map((p) => p.words), ...LOCAL_COMMANDS.map((c) => c.command.split(' ').slice(1))];

/**
 * The refusal of words that name no command, `at` each one's place on the line: the first that no command's words go on with named by
 * its place alone, never as written, the words before it the table's own; words that each begin a command, by the commands they begin.
 */
export function noCommand(words: readonly string[], at: readonly number[]): never {
    const begins = (count: number) => COMMAND_WORDS.some((command) => command.length >= count && words.slice(0, count).every((word, i) => command[i] === word));
    let known = 0;
    while (known < words.length && begins(known + 1)) known += 1;
    if (known === words.length) return usage(`gb ${words.join(' ')} begins commands and is none whole: gb ${words.join(' ')} --help lists them`);
    return usage(`the argument ${atPlace(at[known]!)}, names no command${known === 0 ? '' : ` after gb ${words.slice(0, known).join(' ')}`}`);
}

/** The command the words and the flags name: the view's most specific match. */
export function commandOf(words: readonly string[], rest: readonly string[]): Pattern | null {
    const flagged = new Set(rest.filter((t) => t.startsWith('--')).map((t) => t.slice(2).split('=')[0]!));
    const matches = PATTERNS.filter((p) => p.words.length <= words.length && p.words.every((w, i) => words[i] === w) && p.embedded.every((f) => flagged.has(f)));
    matches.sort((a, b) => b.embedded.length - a.embedded.length || b.words.length - a.words.length);
    return matches[0] ?? null;
}

/**
 * The view's read in clear of a line it reads masked -- the same words under `--clear`, as `gb chat history --clear` -- where the line asks
 * the clear: by its --consent, or with none by default (clearByDefault); else null. --consent masked keeps the masked read, and any other
 * consent goes to the read in clear, which holds it to its schema.
 */
export function clearReadOf(ctx: Pick<Context, 'format' | 'io' | 'shell'>, line: CommandLine): Pattern | null {
    const { words, embedded } = line.pattern;
    const read = PATTERNS.find((p) => p.words.join(' ') === words.join(' ') && p.embedded.join(' ') === [...embedded, 'clear'].join(' '));
    const consent = read === undefined ? undefined : (OPERATIONS[read.view.operationId as OperationId] as ClientOperation).inputs.find((input) => input.name === 'consent');
    if (read === undefined || consent === undefined) return null;
    const given = line.parsed.flags.get('consent');
    const asked = given === undefined ? null : valueOf('consent', consent, given) as { readonly mode?: unknown } | null;
    return (asked === null ? clearByDefault(ctx) : asked?.mode !== 'masked') ? read : null;
}

/** The CLI's clock: GB_NOW, a whole number of milliseconds since the epoch, for a process; the system's otherwise. */
export function clockOf(env: Io['env']): () => number {
    const fixed = env.GB_NOW;
    if (fixed === undefined || fixed === '') return Date.now;
    if (!/^\d{1,16}$/.test(fixed)) usage('GB_NOW is a whole number of milliseconds since the epoch');
    const at = Number(fixed);
    return () => at;
}

/** Whether the masker's rendering comes beside an operation's reply (gbreply/1): what a reply asked in clear is rendered by. */
const rendersReply = (operation: ClientOperation): boolean => operation.responses.some((response) => response.reply?.rendered === 'gbreply/1');

/**
 * Whether a command's client holds the anchor and its state: an operation that seals its body, and one whose reply the masker's rendering
 * comes beside (rendersReply), which opens only under a reply-signing key the anchor verified -- with none, every rendering is refused
 * reply_signing_key_unknown.
 */
export const sealsFor = (operation: ClientOperation): boolean => operation.body === 'sealed' || rendersReply(operation);

/**
 * Whether a command whose line gives no consent asks the clear: one typed in a shell a person opened (Context.shell), its text read at a
 * terminal. A command run alone asks none, at a terminal or a pseudo-terminal, which a program's host gives it as well; nor JSON or NDJSON,
 * which a program reads: each sealed masked by the SDK, as the local MCP's.
 */
const clearByDefault = (ctx: Pick<Context, 'format' | 'io' | 'shell'>): boolean => ctx.shell && ctx.format === 'text' && ctx.io.terminal?.out === true;

/** What each request of the CLI's and of the local MCP server's names itself by, in the SDK's place. */
const SELF = userAgentOf('gb', RELEASE);

/** The platform's fetch as the CLI's clients call it, one for them all, since the clients of a process share their rereads by it (SharedRereads). */
const namedFetch: typeof globalThis.fetch = (url, init) => globalThis.fetch(url, { ...init, headers: { ...(init?.headers as Readonly<Record<string, string>>), [USER_AGENT]: SELF } });

/**
 * The SDK's client on the profile: its endpoint, its connection, the CLI's clock, its requests named the CLI's; and, for a command that
 * seals, the anchor and its state, the files themselves, or read once for the client of one tool call (`call`). `once`: it retries nothing,
 * as under --no-retry. `again`: what signs in again, once, where the core takes its session no more (againClient.ts).
 */
export function clientOf(ctx: Context, credential: Credential | null, options: { readonly seals?: boolean; readonly call?: boolean; readonly once?: boolean; readonly again?: Again } = {}): GenesysBrain {
    const stores = options.call === true ? callStores(ctx.places, ctx.profileName) : { anchorState: anchorStateFile(ctx.places, ctx.profileName), certificates: certificatesFile(ctx.places, ctx.profileName) };
    const given: ClientOptions = {
        endpoint: ctx.profile.endpoint, credential, fetch: namedFetch, now: clockOf(ctx.io.env), retries: options.once === true || ctx.globals.has('no-retry') ? 0 : 3,
        ...(ctx.profile.connect === undefined ? {} : { connect: ctx.profile.connect }),
        ...(options.seals === true ? { environment: ctx.profile.environment, anchor: readAnchor(ctx.profile.anchor, PROFILE_ANCHOR), ...stores } : {}),
    };
    return options.again === undefined ? new GenesysBrain(given) : new AgainClient(given, options.again);
}

/**
 * Who a credential writes as, which a document's plan is bound to (commands/memories.ts). `writer` is a session's person -- `person:` and the
 * digest of the ID token's issuer and subject, which the sign-in received and the session's store keeps -- or a key's app -- `app:` and
 * its id, which the stored key, a credentials file's GB_APP or GB_APP beside GB_API_KEY name. `key`, of a key alone, tells it from another of
 * its app: the SHA-256 of its bearer, which gives nothing of it.
 */
type Writer = { readonly writer: string; readonly key?: string };
const WRITERS = new WeakMap<Credential, Writer>();

/** Who `credential` writes as, or null where what the CLI holds of it names none. */
export const writerOf = (credential: Credential | null): Writer | null => (credential === null ? null : WRITERS.get(credential) ?? null);

/** A person, as a session's store keeps them: the SHA-256 of the ID token's issuer and subject, a NUL between them. */
export const personOf = (issuer: string, subject: string): string => createHash('sha256').update(['gb-person/1', issuer, subject].join('\0'), 'utf8').digest('hex');

/** An app's id, as the declaration's keys name one. */
export const APP_ID = new RegExp((SCHEMAS.ApiKeyCreate as unknown as { readonly properties: { readonly appId: { readonly pattern: string } } }).properties.appId.pattern, 'u');

/**
 * A stored credential as the SDK calls with it: its key imported, not extractable; the writer it names kept beside it. Its bearer and its
 * client key's text -- as given, and as the key's reader takes it, without a PEM block's lines and white space -- are secrets the process
 * knows from here, before the key is read: a refusal, or a failure's message the CLI prints, that quotes one is redacted of it.
 */
export async function credentialOf(stored: StoredCredential): Promise<Credential> {
    const keyTexts = typeof stored.clientKey === 'string' ? [stored.clientKey, stored.clientKey.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, '').replace(/\s+/g, '')] : [];
    for (const text of [stored.bearer, ...keyTexts]) if (typeof text === 'string') knowSecret(text);
    let clientKey;
    try {
        clientKey = await importClientKeyPkcs8(stored.clientKey);
    } catch {
        throw refusedHere('credential_invalid', 'reauthenticate', 'The stored credential\'s key does not load', 'sign in again, or issue the key again');
    }
    const credential: Credential = { kind: stored.kind, bearer: new Secret(stored.bearer), clientKey, ...(stored.kind === 'session' ? { use: stored.use ?? 'data' } : {}) };
    // The writer read off what the CLI already holds, at no request: a credential that names neither, a key with no GB_APP or a session's
    // file with no GB_PERSON, has no writer here, and sends no document.
    const writer = stored.kind === 'apiKey'
        ? (stored.appId !== undefined && APP_ID.test(stored.appId) ? `app:${stored.appId}` : null)
        : (stored.person !== undefined && /^[a-f0-9]{64}$/.test(stored.person) ? `person:${stored.person}` : null);
    const key = stored.kind === 'apiKey' ? { key: createHash('sha256').update(['gb-key/1', stored.bearer].join('\0'), 'utf8').digest('hex') } : {};
    if (writer !== null) WRITERS.set(credential, { writer, ...key });
    return credential;
}

/** GB_APP's app, where the environment names one beside a key: an app's id, or refused. */
function appNamed(value: string | undefined): { readonly appId?: string } {
    if (value === undefined || value === '') return {};
    if (!APP_ID.test(value)) usage('GB_APP is an app\'s id: app_ and 24 lowercase hex');
    return { appId: value };
}

/**
 * GB_CREDENTIALS's file, read at most once for the call that looks for a credential (its one open and, on macOS, its listing): the
 * key's reader and the session's share the reading. A server's next call reads it again, so a file rotated in between is the one read.
 */
type CredentialsFile = { readonly named: boolean; read(): Readonly<Record<string, string>> };

function credentialsFile(env: Readonly<Record<string, string | undefined>>): CredentialsFile {
    const path = env.GB_CREDENTIALS;
    let values: Readonly<Record<string, string>> | undefined;
    return { named: path !== undefined && path !== '', read: () => (values ??= credentialLines(path!)) };
}

/**
 * An API key of the data plane: the CI's variables, the credentials file, or the keychain's key of the manifest's project and app, which
 * `signal` ends the reader of, a tool that failed what `failed` says (store.ts, Keychain); the keychain is opened for none where a variable or a
 * file is named, or where the manifest names no app.
 */
export async function keyCredential(ctx: Context, credentials: CredentialsFile = credentialsFile(ctx.io.env), signal?: AbortSignal, failed?: 'refused'): Promise<Credential | null> {
    const { env } = ctx.io;
    if (env.GB_API_KEY !== undefined || env.GB_CLIENT_KEY !== undefined) {
        if (env.GB_API_KEY === undefined || env.GB_CLIENT_KEY === undefined) usage('GB_API_KEY and GB_CLIENT_KEY go together');
        return credentialOf({ format: 'gb-credential/1', kind: 'apiKey', bearer: env.GB_API_KEY, clientKey: env.GB_CLIENT_KEY, ...appNamed(env.GB_APP) });
    }
    if (credentials.named) {
        const file = credentials.read();
        if (file.GB_API_KEY !== undefined && file.GB_CLIENT_KEY !== undefined) {
            return credentialOf({ format: 'gb-credential/1', kind: 'apiKey', bearer: file.GB_API_KEY, clientKey: file.GB_CLIENT_KEY, ...appNamed(file.GB_APP) });
        }
        return null;
    }
    const project = ctx.manifest?.project;
    const app = ctx.manifest?.app;
    if (project === undefined || app === undefined) return null;
    const stored = await readFromKeychain(ctx.keychain, keyAccount(ctx.profileName, project, app), signal, failed);
    if (stored === null) return null;
    sayEmptyCredentials(ctx.io, 'the key the keychain keeps for the folder\'s app');
    return credentialOf(stored);
}

/** The session of `gb auth login`, as a command that goes on with it says it. */
export const KEPT_SESSION = 'the session gb auth login keeps in the keychain';

/** The data plane's session of `gb auth login`: the credentials file's, or the keychain's, which `signal` ends the reader of. */
export async function sessionCredential(ctx: Context, credentials: CredentialsFile = credentialsFile(ctx.io.env), signal?: AbortSignal): Promise<Credential | null> {
    if (credentials.named) {
        const file = credentials.read();
        if (file.GB_SESSION !== undefined && file.GB_CLIENT_KEY !== undefined) {
            return credentialOf({ format: 'gb-credential/1', kind: 'session', bearer: file.GB_SESSION, clientKey: file.GB_CLIENT_KEY, use: 'data', ...(file.GB_PERSON === undefined ? {} : { person: file.GB_PERSON }) });
        }
        return null;
    }
    const stored = await readFromKeychain(ctx.keychain, sessionAccount(ctx.profileName), signal);
    if (stored === null) return null;
    sayEmptyCredentials(ctx.io, KEPT_SESSION);
    return credentialOf(stored);
}

/**
 * The operations whose command names the session it acts on, and calls with it (commands/auth.ts) -- `gb auth logout`, each session it ends,
 * and `gb auth rotate-key`, the data plane's this profile stores --: the precedence below picks none for them, since it would pick another
 * than the one whose item the command rewrites or removes.
 */
const SESSION_NAMED_BY_ITS_COMMAND: ReadonlySet<string> = new Set(['deleteCurrentSession', 'rotateClientKey']);

/**
 * Whether an operation is called with `gb --admin`'s session: one a session calls, but the data plane's -- a key's or the data session's
 * alone -- and those whose command names the session it acts on. `gb --admin` opens no session for any other (main.ts).
 */
export const takesAdminSession = (operation: ClientOperation): boolean => operation.credentials.includes('session') && operation.sessionUse !== 'data'
    && !SESSION_NAMED_BY_ITS_COMMAND.has(operation.operationId);

/**
 * The credential an operation is called with: the administrator's session under `gb --admin` where it takes it (takesAdminSession), a key
 * where one is taken, a session where one is; an operation of a key alone, an app's, never a session: with no key it is refused as the SDKs
 * refuse a session at it, never sent to a sign-in that would not call it. `signal` ends what reads the keychain for it.
 */
export async function credentialFor(ctx: Context, operation: ClientOperation, signal?: AbortSignal): Promise<Credential | null> {
    if (operation.credentials.length === 0 || SESSION_NAMED_BY_ITS_COMMAND.has(operation.operationId)) return null;
    if (ctx.admin !== null && takesAdminSession(operation)) return ctx.admin;
    const takesSession = operation.credentials.includes('session');
    const credentials = credentialsFile(ctx.io.env);
    if (operation.credentials.includes('apiKey')) {
        const key = await keyCredential(ctx, credentials, signal);
        if (key !== null) return key;
    }
    const session = takesSession ? await sessionCredential(ctx, credentials, signal) : null;
    if (session !== null) return session;
    sayEmptyCredentials(ctx.io, null);
    if (!takesSession) {
        throw refusedHere('api_key_required', 'fix_request', "The operation is an app's: its API key alone asks it",
            `${operation.operationId} takes the app's key alone: run it in the app's folder, or give GB_API_KEY and GB_CLIENT_KEY`);
    }
    throw refusedHere('credential_missing', 'reauthenticate', 'No credential to call with', 'sign in with gb auth login, or give the CI\'s GB_API_KEY and GB_CLIENT_KEY');
}

/** The output a command's view declares for an answer's status. */
export function outputFor(view: CliCommandView, status: number): CliOutput {
    const output = view.outputs.find((o) => o.status === String(status));
    if (output === undefined) throw refusedHere('response_invalid', 'none', 'The core answered a status the command\'s view does not declare', `${view.command}: ${status}`);
    return output;
}

/** Where a command's secret goes, decided before its request (reserveDestination). */
export type Destination = {
    /** The secret put there, once the core answered it: where it went. */
    store(account: string, credential: StoredCredential | StoredEdgeToken): Promise<Stored>;
    /** Where it goes, as a store refused there names it: the file's path, or the keychain's item. */
    where(account: string): Stored;
    /** The reservation removed, on every path that answers no secret: a refusal, a failure, a signal. Nothing once stored. */
    release(): void;
};

/** What `--out` reads a relative path against, and whether a working tree may take the secret: the reservation's options. */
const secretFileOptions = (ctx: Context) => ({ cwd: ctx.io.cwd, platform: ctx.io.platform, allowWorkingTree: ctx.globals.has('allow-working-tree') });

/**
 * Where a command's secret would go held to its rules, nothing reserved: one place of the two, a file `--out` may make (store.ts,
 * secretFileTarget), or the keychain with the profile's keychain file -- what a command refuses while it is prepared, before any request
 * and any session, and what reserveDestination holds again where it reserves.
 */
export function destinationProblem(ctx: Context, parsed: Parsed): void {
    const out = parsed.flags.get('out');
    if (out !== undefined && parsed.flags.get('keychain') === true) usage('--out and --keychain name two places: one');
    if (typeof out === 'string') {
        secretFileTarget(out, secretFileOptions(ctx));
        return;
    }
    if (ctx.keychain === null) throw refusedHere('keychain_unavailable', 'fix_request', 'No keychain on this system', 'the secret goes to a file at 0600: --out <path>');
    // The profile's keychain file, there before the request and a keychain's (store.ts, keychainFileProblem): missing, the store would
    // refuse only once the core had answered the secret, stored nowhere; and a file that is no keychain would have `security` write the
    // secret into the person's login keychain.
    const problem = ctx.profile.keychain === undefined ? null : keychainFileProblem(ctx.profile.keychain, PROFILE_KEYCHAIN);
    if (problem !== null) throw refusedHere('keychain_missing', 'fix_request', 'The profile\'s keychain does not exist', problem);
}

/**
 * Where a command's secret goes, decided BEFORE the request that answers it, so that a destination the CLI refuses never leaves a credential
 * made at the core and stored nowhere: `--out`'s file reserved, or the keychain and its file there. A store that fails or is not confirmed
 * once the core committed -- the name taken, a disk full, a keychain gone or past its bound -- is said, never the secret (CredentialNotStored).
 */
export function reserveDestination(ctx: Context, parsed: Parsed): Destination {
    destinationProblem(ctx, parsed);
    const out = parsed.flags.get('out');
    if (typeof out === 'string') {
        // An empty file made from nothing, which a name made between the check and the store meets in place of the secret (store.ts,
        // reserveSecretFile).
        const reservation = reserveSecretFile(out, secretFileOptions(ctx));
        const file: Stored = { kind: 'file-0600', location: reservation.path };
        return {
            where: () => file,
            async store(_account, credential) {
                reservation.write(credential.kind === 'edgeToken' ? edgeTokenFileText(credential) : credentialFileText(credential));
                return file;
            },
            release: () => reservation.release(),
        };
    }
    return {
        where: (account) => ({ kind: 'keychain', location: `${KEYCHAIN_SERVICE}/${account}` }),
        store: (account, credential) => storeInKeychain(ctx.keychain, account, credential),
        release: () => {},
    };
}

/** A word of a command line a person copies: as it is when the shell takes it so, else between single quotes. */
const shellWord = (word: string): string => (/^[A-Za-z0-9_./:,=@+-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

/** A command line a person copies, its words as the shell takes them. */
export const commandLine = (words: readonly string[]): string => words.map(shellWord).join(' ');

/**
 * A new file for a recovery's secret, `<name>-<profile>-<12 hex>` in the CLI's state folder, which it makes at 0700: a name there nowhere,
 * held to --out's rules (secretFileTarget), so that the recovery's run reserves it as --out reserves every file, from nothing; or why not.
 */
export function recoveryFile(ctx: Context, name: 'credentials' | 'edge-token'): { readonly path: string } | { readonly why: string } {
    let target: string;
    try {
        mkdirSync(ctx.places.state, { recursive: true, mode: 0o700 });
        target = secretFileTarget(join(ctx.places.state, `${name}-${ctx.profileName}-${randomBytes(6).toString('hex')}`), secretFileOptions(ctx)).target;
    } catch (error) {
        if (!(error instanceof GenesysBrainError)) return { why: `its folder could not be made, ${codeOf(error)}` };
        return { why: error.code === 'out_in_working_tree' ? 'a working tree holds it, which --allow-working-tree admits' : error.detail ?? error.title };
    }
    try {
        lstatSync(target);
        return { why: 'the name it chose is taken' };
    } catch (error) {
        return codeOf(error) === 'ENOENT' ? { path: target } : { why: `its name could not be read, ${codeOf(error)}` };
    }
}

/** RFC 3339's date-time, the declaration's `format: date-time`: its date and its time captured, a fraction, and its zone captured. */
const DATE_TIME = /^(\d{4}-\d{2}-\d{2})[Tt](\d{2}:\d{2}:\d{2})(?:\.\d+)?(?:[Zz]|([+-])(\d{2}):(\d{2}))$/;

/**
 * A date of an answer held to the declaration's date-time (RFC 3339), written as the CLI writes the instant it names -- ISO 8601, of a
 * bounded length --, or null for any other text: no zone, an HTTP-date, a day or an hour the calendar does not have (February 30, 24:00),
 * each of which Date.parse reads.
 */
export function instantOf(value: unknown): string | null {
    const read = typeof value === 'string' ? DATE_TIME.exec(value) : null;
    const at = read === null ? NaN : Date.parse(read[0]);
    if (read === null || !Number.isFinite(at)) return null;
    // The instant read back at the text's own offset names the text's date and time, or the text named none the calendar has.
    const offset = read[3] === undefined ? 0 : (read[3] === '-' ? -1 : 1) * (Number(read[4]) * 60 + Number(read[5]));
    const there = new Date(at + offset * 60_000).toISOString();
    return there.slice(0, 10) === read[1] && there.slice(11, 19) === read[2] ? new Date(at).toISOString() : null;
}

/** What a credential the core made and its store did not take, or did not confirm, is said with (CredentialNotStored). */
export type NotStored = {
    /**
     * The credential the core made: an API key's id, its project and app; a session's use and expiry; or an edge credential's audience
     * and expiry -- each what the command sent, or of the answer a member of its declared grammar, null where it holds none
     * (commands/keys.ts, madeKey; instantOf).
     */
    readonly credential: Readonly<Record<string, unknown>>;
    /**
     * The key it replaced and its state, or null where it replaced none: a rotation's, live `until` the end of its overlap at most (its
     * own expiry if sooner) or `expired` `at` the rotation's instant; an adoption's, `revoked` `at` its instant -- the key as the command
     * named it, the instant null where the answer named none of a date-time's form.
     */
    readonly replaced: Readonly<Record<string, unknown>> | null;
    /**
     * The command that recovers, run once what failed the store is resolved: a key's rotation with no overlap, to the same destination or, a
     * key it replaced still holding the keychain's item, to a new file the CLI chose (recoveryFile) as a sign-in's or a mint's again. Null
     * where none is made -- a member of the answer of no form of its own, a state folder that cannot take the file --, the detail saying why.
     */
    readonly recovery: string | null;
    /** Where no file of the CLI's can take it, the recovery's command with `<path>` a parameter, a new file of the person's: never one to run as it is. */
    readonly recoveryTemplate?: string;
};

/** What the store holds of the secret it was handed: none, or perhaps it -- a keychain tool's run, --out's file moved once written (outcomeUnknown). */
export type Held = 'none' | 'unconfirmed';

/** What a CredentialNotStored says beside its outcome: a rotation's store, a key's recovery into a file the CLI chose, why none recovers. */
export type NotStoredSaid = { readonly rotation?: boolean; readonly intoFile?: boolean; readonly unrecovered?: string };

/** Why a store refused, as the outcome names it: a refusal's code and title, or a failure's code of the platform's form -- never a tool's text. */
function refusalOfStore(error: unknown): { readonly code: string; readonly title: string } {
    if (error instanceof GenesysBrainError) return { code: error.code, title: error.title };
    return { code: platformCodeOf(error) ?? 'internal', title: 'The store failed' };
}

/**
 * A credential the core made -- a key issued, rotated or adopted, a session minted or bound to a new key, an edge credential -- and its store
 * did not take or did not confirm (`held`): said structured, never the secret -- the credential, what it replaced and that key's state, the
 * command that recovers, the store's kind, place, code and title --, never a tool's text, which might quote what it was handed.
 */
export class CredentialNotStored extends GenesysBrainError {
    /**
     * ITS MEMBERS ARE THE COMMAND'S OWN: what the command sent, and of the answer only what holds its declared grammar -- the key's id a
     * key's id, a date a date-time --, so that each is bounded by its grammar; a member that holds none is null.
     */
    readonly outcome: NotStored & { readonly store: Stored & { readonly code: string; readonly title: string; readonly held: Held } };

    constructor(outcome: NotStored, where: Stored, error: unknown, said: NotStoredSaid = {}) {
        const held: Held = outcomeUnknown(error) ? 'unconfirmed' : 'none';
        const store = { ...where, ...refusalOfStore(error), held };
        const { credential, replaced } = outcome;
        const until = typeof credential.expiresAt === 'string' ? `, until ${credential.expiresAt}` : '';
        const made = credential.kind === 'session' ? `a session (${String(credential.use)}${until})`
            : credential.kind === 'edgeToken' ? `an edge credential (${String(credential.audience)}${until})`
                : typeof credential.keyId === 'string' ? `the key ${credential.keyId}` : 'a key';
        const then = replaced === null ? ''
            : replaced.state === 'live' ? ` ${String(replaced.keyId)} still holds until ${typeof replaced.until === 'string' ? replaced.until : 'the end of its overlap'} at most.`
                : ` ${String(replaced.keyId)} ${replaced.state === 'revoked' ? 'was revoked' : 'ended'}${typeof replaced.at === 'string' ? ` at ${replaced.at}` : ''}.`;
        // What the CLI knows: a store that took none of the secret, the process then its one holder; or one handed it that did not confirm it --
        // a keychain past its bound, --out's file moved --, which may hold it, a keychain's checked by the commands that read it, never by its own.
        const outside = "run under this command's profile outside an app's folder, GB_CREDENTIALS, GB_API_KEY and GB_CLIENT_KEY unset";
        const ends = credential.kind === 'apiKey' ? '' : ' until its expiry';
        const known = held === 'unconfirmed' && store.kind === 'file-0600'
            ? `${made} was ${said.rotation === true ? 'bound to a new key' : 'made'} at the core and written into --out's file, which another process then moved: that file may hold it${ends}.`
            : said.rotation === true
                ? (store.kind === 'file-0600' ? `${made} was bound to a new key at the core, and --out's file does not hold that key: the key of the file GB_CREDENTIALS names proves the session no more, and nothing holds the new one once this command ends.`
                    : held === 'none' ? `${made} was bound to a new key at the core, and the keychain did not take that key: the key it holds proves the session no more, and nothing holds the new one once this command ends.`
                    : `${made} was bound to a new key at the core, handed to the keychain, which did not confirm the store: it may hold that key or the one before, which proves the session no more; gb auth status says which, ${outside}.`)
                : held === 'none'
                    ? `${made} was made at the core, and ${store.kind === 'file-0600' ? "--out's file does not hold its secret" : 'the keychain did not take its secret'}`
                        + `${credential.kind === 'session' ? ': it stays live until its expiry, and nothing holds it once this command ends' : credential.kind === 'edgeToken' ? ': it ends unused at its expiry' : ''}.`
                    // A session's item holds one session, the one before kept where the store did not write: status shows the one it holds and
                    // its end, this one only where that end is the one said here, and logout ends that one.
                    : `${made} was made at the core and handed to the keychain, which did not confirm the store`
                        + (credential.kind === 'session' ? `: gb auth status shows the one it holds${until === '' ? '' : ', this one only if it ends then,'} and gb auth logout ends that one, each ${outside}.`
                            : ` and may hold it${ends}${credential.kind === 'apiKey' && outcome.recovery !== null ? '; the rotation that recovers ends it either way' : ''}.`);
        const signsIn = said.rotation === true ? (held === 'none' ? 'A new sign-in recovers it' : 'Where the session is refused, a new sign-in recovers it')
            : held === 'unconfirmed' && store.kind === 'keychain' ? 'Where the keychain holds another or none, the recovery signs in again' : 'The recovery signs in again';
        const recovers = outcome.recovery === null
            ? (outcome.recoveryTemplate === undefined ? ` No command recovers it from here: ${said.unrecovered ?? 'the answer named it in no form the declaration gives'}.`
                : ` No ready command recovers it: ${said.unrecovered ?? 'no file of the CLI\'s can take it'}.`)
            : credential.kind === 'session' ? ` ${signsIn} into a new file the CLI chose, which GB_CREDENTIALS then names.`
                : credential.kind === 'edgeToken' ? ' The recovery mints another into a new file the CLI chose, one line for curl -H @<path>.'
                    : said.intoFile === true ? " The recovery rotates it with no overlap into a new file the CLI chose, the keychain's item perhaps holding the key it replaced until that one ends."
                        : ' The recovery is the command the refusal names, run once what failed the store is resolved: a destination taken is freed first.';
        // Its class `none`, exit 1: a `fix_request` (exit 2) has its program send the command again, which would make another credential,
        // where the recovery is another command, named here, and the step it waits for: a destination taken is freed first, or the
        // recovery meets it as the store did.
        super({
            code: 'credential_not_stored' satisfies RefusalCode, action: 'none', retryable: false, status: null,
            title: `${said.rotation === true ? 'The core bound the session to a new key' : 'The core made the credential'} and its store did not ${held === 'none' ? 'take' : 'confirm'} it`,
            // The store by its member alone, its kind, place, code and title: the detail names no place, which a person's name may stand in,
            // and holds within what the CLI prints of one (output.ts, PRINTED_TEXT_MAX).
            detail: `${known}${then}${recovers}`,
        });
        this.outcome = { ...outcome, store };
    }

    override toProblem(): Readonly<Record<string, unknown>> {
        return { ...super.toProblem(), ...this.outcome };
    }
}

/** Context flags every operation's command reads: a project, a Space, an app, a key, a job, by a short name. */
const CONTEXT_ALIASES: Readonly<Record<string, string>> = Object.freeze({ project: 'projectId', space: 'spaceId', app: 'appId', key: 'keyId', job: 'jobId' });

/**
 * A command line's flags, each input that CONTEXT_ALIASES names a second time, as `--space` beside `--space-id`, given one value: two are
 * refused by the two flags, as a flag given twice is, never by what they hold, for neither says which of the two is meant.
 */
export function namedOnce(parsed: Parsed): Parsed {
    for (const [alias, name] of Object.entries(CONTEXT_ALIASES)) {
        const given = [alias, kebab(name)].map((flag) => parsed.flags.get(flag)).filter((value) => value !== undefined);
        if (new Set(given).size > 1) usage(`--${alias} and --${kebab(name)} name one input, and are given two values`);
    }
    return parsed;
}

/** The flags of a command's own: a flag and how it is read, or null for an input's flag the command withholds. */
export type OwnFlags = Readonly<Record<string, FlagSpec | null>>;

/**
 * The operation's key as a command line gives it, `--idempotency-key`: a lowercase UUIDv4, bare, the form our clients mint. The quotes
 * a header may wrap it in are that header's spelling of a string, and an argument has none: a quote in it makes a key of another form.
 */
export const KEY_ARGUMENT = Object.freeze({ type: 'string', pattern: IDEMPOTENCY_KEY.source, description: 'A lowercase UUIDv4, bare.' });

/** A command line's flags, its operation's key held to KEY_ARGUMENT: another form refused by its name, before a memory id is made of it and anything is sent. */
export function keyHeld(parsed: Parsed): Parsed {
    const key = parsed.flags.get('idempotency-key');
    if (key === undefined || (typeof key === 'string' && IDEMPOTENCY_KEY.test(key))) return parsed;
    throw refusedHere('malformed_idempotency_key', 'fix_request', 'The Idempotency-Key is malformed', '--idempotency-key is a lowercase UUIDv4, bare');
}

/** The flags that name a project or a Space by its id, each with the form the server mints it in. */
const ID_FLAGS: ReadonlyArray<readonly [string, RegExp, string]> = Object.freeze([
    ['project', MINTED_PROJECT_ID, 'a project\'s id, prj_ and 24 lowercase hex'], ['project-id', MINTED_PROJECT_ID, 'a project\'s id, prj_ and 24 lowercase hex'],
    ['space', MINTED_SPACE_ID, 'a Space\'s id, space_ and 24 lowercase hex'], ['space-id', MINTED_SPACE_ID, 'a Space\'s id, space_ and 24 lowercase hex'],
    ['spaces', MINTED_SPACE_ID, 'a list of Space ids, space_ and 24 lowercase hex each'], ['read-spaces', MINTED_SPACE_ID, 'a list of Space ids, space_ and 24 lowercase hex each'],
] as const);

/**
 * A command line's flags, its project and its Spaces held to the forms the server mints: another refused by its name before anything is
 * sent, and in a list by its places too, from 0, never by what it holds.
 */
export function idsHeld(parsed: Parsed): Parsed {
    for (const [flag, form, what] of ID_FLAGS) {
        const given = parsed.flags.get(flag);
        const places = given === undefined ? [] : (Array.isArray(given) ? given : [given]).flatMap((id, place) => (typeof id === 'string' && form.test(id) ? [] : [place]));
        if (places.length === 0) continue;
        const where = Array.isArray(given) ? `: another form at ${places.length === 1 ? 'place' : 'places'} ${places.join(', ')}, from 0` : '';
        throw refusedHere('invalid_request', 'fix_request', 'An id of another form than the server mints', `--${flag} is ${what}${where}`);
    }
    return parsed;
}

/** The flags a command reads, each with the input it gives: its operation's inputs, the context's short names, and the flags of its own (`own`). */
export function flagsOf(operation: ClientOperation, own: OwnFlags = {}): Map<string, FlagSpec> {
    const spec = new Map<string, FlagSpec>();
    // A key the body binds, and a reply key the call mints, are the client's: never a flag.
    for (const input of operation.inputs) if (input.in !== 'key' && input.in !== 'reply') spec.set(kebab(input.name), flagOf(input));
    for (const [flag, name] of Object.entries(CONTEXT_ALIASES)) {
        const input = operation.inputs.find((i) => i.name === name);
        if (input !== undefined) spec.set(flag, flagOf(input));
    }
    for (const [flag, given] of Object.entries(own)) {
        if (given === null) spec.delete(flag);
        else spec.set(flag, given);
    }
    return spec;
}

/** What a command acts on, which a bare word of its line names: its view's placeholders first, then a path's parameters past the project and the Space. */
export function targetsOf(pattern: Pattern, operation: ClientOperation): string[] {
    const targets = operation.inputs.filter((i) => i.in === 'path' && i.name !== 'projectId' && i.name !== 'spaceId').map((i) => i.name);
    return [...pattern.placeholders, ...targets.filter((t) => !pattern.placeholders.includes(t))];
}

/** What a DELETE deletes, its path's last parameter; undefined for any other operation. */
export const deletedOf = (operation: ClientOperation): string | undefined => (operation.method === 'DELETE' ? /\{([A-Za-z]+)\}$/.exec(operation.path)?.[1] : undefined);

/**
 * The inputs of an operation's command, from its flags, each the input its spec names, its bare words, the manifest, and with no consent given
 * the clear a shell's text asks (clearByDefault). What a DELETE deletes, its path's last parameter, comes from its line alone, never the manifest:
 * a deletion run in another folder than its author meant would take that folder's for good. A line that names none is refused before any request.
 */
export function inputsOf(ctx: Context, pattern: Pattern, operation: ClientOperation, parsed: Parsed): Record<string, unknown> {
    const input: Record<string, unknown> = {};
    const byName = new Map(operation.inputs.map((i) => [i.name, i]));
    for (const [flag, given] of parsed.flags) {
        const declared = byName.get(parsed.spec.get(flag)?.input ?? '');
        if (declared !== undefined) input[declared.name] = valueOf(flag, declared, given);
    }
    const positionals = [...parsed.positionals];
    for (const name of targetsOf(pattern, operation)) {
        if (positionals.length === 0 || input[name] !== undefined) continue;
        input[name] = positionals.shift();
    }
    const named = byName.get('name');
    if (positionals.length > 0 && named !== undefined && named.in === 'body' && input.name === undefined) input.name = positionals.shift();
    if (positionals.length > 0) usage(`the argument ${atPlace(parsed.positionalsAt[parsed.positionals.length - positionals.length]!)}, is one ${pattern.view.command} does not take`);
    const deleted = deletedOf(operation);
    if (deleted !== undefined && input[deleted] === undefined) usage(`${pattern.view.command} deletes what its own line names, never the manifest's: give its --${kebab(deleted)}`);
    if (input.consent === undefined && rendersReply(operation) && clearByDefault(ctx)) input.consent = { mode: 'clear' };
    // The manifest gives what the operation requires: an optional member chooses among others, a closing grant's Space or its type, the line's alone.
    return withManifest(ctx.manifest, (name) => byName.get(name)?.required === true, input);
}

/**
 * The operations that are never of a Space nobody said: those that take away a thing a Space holds -- a document, a conversation, a turn of
 * one, the facts a turn remembered --, and those that give a person access to one or take it from them.
 */
const OF_THE_SPACE_SAID: ReadonlySet<string> = new Set<OperationId>(['deleteDocument', 'deleteConversation', 'deleteMessage', 'forgetFacts', 'addMember', 'removeMember']);

/** Whether an operation is one of these: its line names its Space, or its folder's manifest names one alone. */
export const ofTheSpaceSaid = (operation: ClientOperation): boolean => OF_THE_SPACE_SAID.has(operation.operationId);

/**
 * Refuses a line that takes a thing away from a Space, or gives or takes a person's access to it, and leaves the CLI to choose which: one that
 * names none has the manifest's where the manifest names one alone. Of several none is taken, since the first may not be the one meant: a thing
 * that stands in another is not found, with no word of where it was looked for, and a person is let into a Space nobody meant, or keeps an
 * access believed taken away. Where the manifest names none, there is none to take. Refused before any request, no administrator's session
 * opened for it, by the flag that names the Space.
 */
export function spaceNamed(ctx: Context, { pattern, operation, parsed }: CommandLine): void {
    if (!ofTheSpaceSaid(operation) || [...parsed.flags.keys()].some((flag) => parsed.spec.get(flag)?.input === 'spaceId')) return;
    const [command, spaces, named] = [pattern.view.command, new Set(ctx.manifest?.spaces), 'say which with --space <spaceId>'];
    if (spaces.size > 1) usage(`${command} names no Space, and this folder's manifest names ${spaces.size}: ${named}`);
    if (spaces.size === 0) throw refusedHere('invalid_request', 'fix_request', 'An input the operation requires is missing', `${command} names no Space, and no manifest of this folder names one: ${named}`);
}

/**
 * A file a command names by its path after `flag`, from the working folder, read whole through Io.read; one that does not open or read
 * refused by that flag and the system's code, never the path (text.ts, unreadable).
 */
export const fileBytes = (ctx: Context, path: string, flag: string): Buffer => readFile(isAbsolute(path) ? path : resolve(ctx.io.cwd, path), unreadable(`the file ${flag} names`), ctx.io.read);

/** What a command reads by a file's flag (--file, --records), as text: the stdin's for `-`, else the file's (text.ts, textOf). */
export const fileText = async (ctx: Context, file: string, flag: string): Promise<string> => (file === '-' ? ctx.io.stdin() : textOf(fileBytes(ctx, file, flag)));

/** A command's run, as its handler is given it: its pattern and operation, its flags read, its client, and the status its call ended on. */
export type CommandRun = {
    readonly pattern: Pattern;
    readonly operation: ClientOperation;
    readonly parsed: Parsed;
    readonly client: GenesysBrain;
    /** The options of the call: the process's signal, and the listener that keeps the status. */
    readonly options: { readonly signal: AbortSignal; readonly answered: (status: number, headers: Headers) => void };
    /** The status the last call ended on. */
    status(): number;
};

/** A command's line, read with nothing asked of anyone: its pattern, its operation, its flags. */
export type CommandLine = Pick<CommandRun, 'pattern' | 'operation' | 'parsed'>;

/**
 * A command whose operation the CLI calls with more than its inputs: the flags of its own; what it prepares -- its file and its options
 * read and held once, asking nothing of anyone --, before any request and before `gb --admin` opens its session; its run, handed what it
 * prepared; and an item's line in text, where `--all` walks its pages in place of the run, what it prepared the operation's input.
 */
export type Handler<P = unknown> = {
    readonly flags?: OwnFlags;
    prepare?(ctx: Context, line: CommandLine): P | Promise<P>;
    run(ctx: Context, run: CommandRun, prepared: P): Promise<number>;
    readonly line?: (item: unknown) => string;
};
