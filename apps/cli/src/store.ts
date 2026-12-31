// Where the CLI puts a secret and reads one back: never the stdout or the stderr, not even a terminal's -- an agent runs a command in a
// pseudo-terminal more often than not, and what it prints enters the host's transcript and the model provider's logs. A secret goes to THE
// SYSTEM'S KEYCHAIN -- macOS's through `security`'s interactive mode on its stdin, Linux's Secret Service through `secret-tool` on its stdin,
// an item of the service `genesysbrain` and an account of the profile's, `<profile>/session`, `<profile>/key/<project>/<app>` or
// `<profile>/edge-token`, the administrator's session under a service of its own (adminSession.ts) --; to A FILE AT 0600 at `--out`'s
// destination, made from nothing (O_CREAT | O_EXCL | O_NOFOLLOW), reserved before the request that answers the secret, on macOS written in a
// folder whose ACL was taken off and renamed over the reservation, never in a working tree unless the person says so; or to THE MEMORY of the
// process, the administrator's session alone, where no keychain keeps it. A file of the CLI's that holds a credential is read back through one
// open, checked through it (readCredentialFile); an edge credential's file is one line for `curl -H @<path>`, never read back. A refusal names
// a file by its flag, its setting or its place, a tool's failure by its status, an account by its kind: never a path, a tool's words or a name,
// which a person's may be.

import { spawn, spawnSync } from 'node:child_process';
import {
    closeSync, constants, existsSync, fchmodSync, fstatSync, fsyncSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync,
    rmSync, statSync, unlinkSync, writeFileSync, writeSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { randomBytes } from 'node:crypto';
import { userInfo } from 'node:os';
import { GenesysBrainError, refusedHere, type ProblemAction, type RefusalCode } from '../../../packages/sdk/src/index.ts';
import { childEnvironment } from './children.ts';
import { codeOf, inState, readFile, unreadable, written, type FileRefused } from './text.ts';

/** The keychain's service every item of the CLI is under, but for the administrator's session (adminSession.ts). */
export const KEYCHAIN_SERVICE = 'genesysbrain';

/** The credentials file, as a refusal names it: by the setting that names it, never its path. */
export const CREDENTIALS_FILE = 'the file GB_CREDENTIALS names';

/** The keychain file of the profile a command runs under, as a refusal names it; `gb profile add`'s is the file its --keychain names. */
export const PROFILE_KEYCHAIN = "the profile's keychain";

/** `--out`'s destination and its folder, as a refusal names them: by the flag, never by the path it was given. */
const OUT_FILE = "--out's file";

/** A keychain's item as a refusal names it: the service and its account's form, the profile by its role, never its name, a word of the user's. */
export const keychainItem = (account: string): string => `${KEYCHAIN_SERVICE}/<profile>${account.slice(account.indexOf('/'))}`;

/** A credential as a store holds it: the secret, the client's key it is bound to in PKCS#8, and what names it. Never printed. */
export type StoredCredential = {
    readonly format: 'gb-credential/1';
    readonly kind: 'session' | 'apiKey';
    readonly bearer: string;
    /** The client's private key, PKCS#8 in base64. */
    readonly clientKey: string;
    readonly use?: 'data' | 'admin';
    readonly keyId?: string;
    readonly projectId?: string;
    readonly appId?: string;
    /**
     * A session's person, as the sign-in received them: the SHA-256 of the ID token's issuer and subject (context.ts, personOf). What a
     * document's plan is bound to, so that the same person signed in again resumes it.
     */
    readonly person?: string;
    readonly expiresAt?: string | null;
};

/**
 * An edge credential as a store holds it (`gb auth edge-token`): its `gbe_`, unbound, of the REST edge, and its end -- no client key, for
 * an edge credential is bound to none, and nothing the CLI calls the core with: its curl's alone.
 */
export type StoredEdgeToken = {
    readonly format: 'gb-credential/1';
    readonly kind: 'edgeToken';
    readonly bearer: string;
    readonly audience: 'edge-rest';
    readonly expiresAt: string | null;
};

/** Where a secret was put, as the projection prints it: the store's kind and the item's name or the file's path, never the secret. */
export type Stored = { readonly kind: 'keychain' | 'file-0600'; readonly location: string };

/** What a read is whose tool failed on Linux, where it ends as one that found no item: no item, or a refusal, as on macOS, for whoever acts on there being none. */
type FailedRead = 'none' | 'refused';

/** The system's keychain, as the CLI reaches it, the items of one service of it, each by its account. */
export type Keychain = {
    readonly write: (account: string, value: string) => Promise<void>;
    /**
     * `signal`, where given, ends the tool that reads (runTool): a read alone takes one, since a write ended halfway leaves what no one knows.
     * `failed`, what a tool that failed is: no item unless given.
     */
    readonly read: (account: string, signal?: AbortSignal, failed?: FailedRead) => Promise<string | null>;
    readonly remove: (account: string) => Promise<boolean>;
};

/** A keychain whose items are found by their service alone too: `null` for an account is whichever item its tool finds there, and removes. */
export type ServiceKeychain = Keychain & {
    readonly read: (account: string | null, signal?: AbortSignal, failed?: FailedRead) => Promise<string | null>;
    readonly remove: (account: string | null) => Promise<boolean>;
};

type Ran = { readonly status: number | null; readonly stdout: string; readonly stderr: string };

/**
 * How long one run of the keychain's tool may take, a write, a read or a removal: a budget chosen for a tool that answers by itself, not a
 * measure of every machine -- a keychain a person unlocks by hand is unlocked before the command, as the guide says.
 */
export const KEYCHAIN_WAIT_MS = 5_000;

/** The refusals of a store whose outcome is not known: a keychain tool's run past its bound (pastBound), --out's file moved once written. */
const UNKNOWN_OUTCOMES = new WeakSet<GenesysBrainError>();

/** Whether a refusal is of a store whose outcome the CLI does not know, its secret perhaps held: a store said as unconfirmed. */
export const outcomeUnknown = (error: unknown): boolean => error instanceof GenesysBrainError && UNKNOWN_OUTCOMES.has(error);

/**
 * A system tool run with `input` on its stdin, its outputs taken -- what it prints reaches no terminal --, its environment the CLI's without a
 * credential (children.ts); one that ends before it reads its stdin, `security find-generic-password` on no item, leaves a broken pipe, EPIPE or,
 * at times, macOS's ENOTCONN, read off its status. Bound by `boundMs` until its streams close, past it refused (pastBound); `before` how its
 * keychain is readied before a command. Ended by `signal` as at the bound, where one is given, and rejected with its reason once the tool has
 * ended, so that whoever waits for the run leaves no tool behind; none is started under a signal already aborted.
 */
export function runTool(command: string, args: readonly string[], input = '', boundMs = KEYCHAIN_WAIT_MS, before = '', signal?: AbortSignal): Promise<Ran> {
    return new Promise((resolveRun, reject) => {
        if (signal?.aborted === true) {
            reject(signal.reason);
            return;
        }
        const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'], env: childEnvironment(process.env) });
        const out: Buffer[] = [];
        const err: Buffer[] = [];
        let ended: { readonly status: number | null } | null = null;
        let late: { readonly ended: { readonly status: number | null } | null } | null = null;
        // Held until its streams close, which a process the tool left may hold past the tool's exit: at the bound the CLI stops waiting and
        // closes its own ends, SIGKILL ending a tool still running; a process the tool left is the tool's, and goes on.
        const stop = () => {
            child.kill('SIGKILL');
            for (const stream of [child.stdin, child.stdout, child.stderr]) stream.destroy();
        };
        const timer = setTimeout(() => {
            late = { ended };
            stop();
        }, boundMs);
        signal?.addEventListener('abort', stop, { once: true });
        child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
        child.stdin.on('error', (error: NodeJS.ErrnoException) => { if (error.code !== 'EPIPE' && error.code !== 'ENOTCONN') reject(error); });
        child.on('exit', (status) => { ended ??= { status }; });
        child.on('error', (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.on('close', (status) => {
            clearTimeout(timer);
            signal?.removeEventListener('abort', stop);
            if (signal?.aborted === true) reject(signal.reason);
            else if (late !== null) reject(pastBound(basename(command), boundMs, late.ended, before));
            else resolveRun({ status, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
        });
        child.stdin.end(input);
    });
}

/**
 * The refusal of a keychain tool's run past `boundMs`, by the tool's name alone: one that had not ended, or one that ended, its status said,
 * its output held open by a process it left. Either way the CLI stopped waiting, and what the run did is not known (outcomeUnknown).
 */
function pastBound(tool: string, boundMs: number, ended: { readonly status: number | null } | null, before: string): GenesysBrainError {
    const bound = `${boundMs / 1000} s`;
    const refusal = ended === null
        ? refusedHere('keychain_unavailable', 'fix_request', `The keychain's tool did not end within ${bound}`,
            `${tool} had not ended at ${bound}, waiting perhaps on a locked keychain or a dialog: the CLI stopped waiting, sent it SIGKILL and closed its own ends of its streams, so what it did is not known${before === '' ? '' : `; ${before}`}`)
        : refusedHere('keychain_unavailable', 'fix_request', `The keychain's tool ended with status ${String(ended.status)} and its output stayed open past ${bound}`,
            `${tool} ended with status ${String(ended.status)}, and a process it left held its output open past ${bound}: the CLI stopped waiting and closed its own ends of the streams, so what it did is not confirmed`);
    UNKNOWN_OUTCOMES.add(refusal);
    return refusal;
}

/** A tool that failed, as a refusal says it: its status, never its text, which may quote what it was handed -- a path, an account. */
const toolEnded = (tool: string, ran: { readonly status: number | null; readonly stderr: string }): string => `${tool} ended with status ${String(ran.status)}`;

const quoted = (text: string): string => {
    if (/["\\\n]/.test(text)) throw refusedHere('keychain_unavailable', 'fix_request', 'A keychain path the CLI cannot name', 'the keychain\'s path holds a quote, a backslash or a newline');
    return `"${text}"`;
};

/** The bytes a keychain's file begins with, as `security create-keychain` writes one (measured on a TEST keychain: `kych`). */
const KEYCHAIN_SIGNATURE = Buffer.from('kych', 'latin1');

/**
 * Why a profile's keychain file, by what names it, is none `security` may be handed, or null: a name that is not there, or a file that does
 * not begin as a keychain's -- given either, `security -i` puts the item in the login keychain, exit 0, silently. Read through one open that
 * waits on no FIFO. ITS LIMITS: a file that begins so and is no keychain passes, and so does one a process of the user's swaps meanwhile.
 */
export function keychainFileProblem(path: string, named: string): string | null {
    let fd: number;
    try {
        fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    } catch (error) {
        const code = codeOf(error);
        if (code === 'ENOENT' || code === 'ENOTDIR') return `${named} does not exist: make it (security create-keychain) or name no keychain`;
        return `${named} does not open (${code}): name a keychain the user may read, or none`;
    }
    try {
        const head = Buffer.alloc(KEYCHAIN_SIGNATURE.length);
        const read = fstatSync(fd).isFile() ? readSync(fd, head, 0, head.length, 0) : 0;
        return read === head.length && head.equals(KEYCHAIN_SIGNATURE) ? null : `${named} is no keychain, its file not a keychain's: name the file security create-keychain made, or no keychain`;
    } finally {
        closeSync(fd);
    }
}

/**
 * macOS's Keychain through `security`, in the keychain file `path` or the user's default one. A file that is no keychain -- not there,
 * or not a keychain's file -- is refused before `security` runs (keychainFileProblem): given a keychain it cannot open, `security -i`
 * writes the item into the default keychain and exits 0 with nothing on its streams, and a read of it answers no item.
 */
function macosKeychain(path: string | null, service: string): ServiceKeychain {
    const file = path === null ? [] : [path];
    const item = (account: string | null) => [...(account === null ? [] : ['-a', account]), '-s', service];
    const before = path === null ? 'a login keychain that asks a person is unlocked before the command (security unlock-keychain)'
        : "a profile's keychain that asks a person is unlocked before the command (security unlock-keychain <its file>)";
    const run = (args: readonly string[], input?: string, signal?: AbortSignal) => runTool('/usr/bin/security', args, input, KEYCHAIN_WAIT_MS, before, signal);
    const there = () => {
        const problem = path === null ? null : keychainFileProblem(path, PROFILE_KEYCHAIN);
        if (problem !== null) throw refusedHere('keychain_missing', 'fix_request', 'The profile\'s keychain does not exist', problem);
    };
    return {
        async write(account, value) {
            there();
            const line = `add-generic-password -U -a ${quoted(account)} -s ${quoted(service)} -l ${KEYCHAIN_SERVICE} -w ${value}${path === null ? '' : ` ${quoted(path)}`}\n`;
            const ran = await run(['-i'], line);
            if (ran.status !== 0 || ran.stderr.trim() !== '') throw refusedHere('keychain_failed', 'none', 'The keychain did not take the item', toolEnded('security', ran));
        },
        async read(account, signal) {
            there();
            const ran = await run(['find-generic-password', ...item(account), '-w', ...file], undefined, signal);
            if (ran.status === 44) return null;
            if (ran.status !== 0) throw refusedHere('keychain_failed', 'none', 'The keychain did not read the item', toolEnded('security', ran));
            return ran.stdout.trim();
        },
        async remove(account) {
            there();
            const ran = await run(['delete-generic-password', ...item(account), ...file]);
            return ran.status === 0;
        },
    };
}

/** A system tool that is not installed: a spawn's ENOENT. */
const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';

/**
 * The Secret Service through libsecret's `secret-tool`: where the tool is not installed, no keychain -- nothing read, and `--out`. Its `lookup`
 * ends with one status, 1, for an item that is not there and for a service it cannot reach, and tells the second on its stderr alone: that one,
 * and any end but those of an item given and of one not there, is no item to a command, which goes on to say the credential it lacks, or
 * refused, by the read's `failed`.
 */
function secretServiceKeychain(service: string): ServiceKeychain {
    const attributes = (account: string | null) => ['service', service, ...(account === null ? [] : ['account', account])];
    const run = (args: readonly string[], input?: string, signal?: AbortSignal) => runTool('secret-tool', args, input, KEYCHAIN_WAIT_MS,
        "a Secret Service's collection that asks a person is unlocked before the command", signal);
    return {
        async write(account, value) {
            let ran: Ran;
            try {
                ran = await run(['store', `--label=${KEYCHAIN_SERVICE}`, ...attributes(account)], value);
            } catch (error) {
                if (missing(error)) throw refusedHere('keychain_unavailable', 'fix_request', 'No Secret Service tool on this system', 'secret-tool is not installed: the secret goes to a file at 0600, --out <path>');
                throw error;
            }
            if (ran.status !== 0) throw refusedHere('keychain_failed', 'none', 'The Secret Service did not take the item', toolEnded('secret-tool', ran));
        },
        async read(account, signal, failed = 'none') {
            try {
                const ran = await run(['lookup', ...attributes(account)], undefined, signal);
                const found = ran.stdout.trim();
                if (ran.status === 0 && found !== '') return found;
                const notThere = ran.status === 1 && found === '' && ran.stderr.trim() === '';
                if (failed === 'refused' && !notThere) {
                    throw refusedHere('keychain_failed', 'none', 'The Secret Service did not read the item', `${toolEnded('secret-tool', ran)}${ran.status === 0 ? ', and gave no item' : ''}`);
                }
                return null;
            } catch (error) {
                if (missing(error)) return null;
                throw error;
            }
        },
        async remove(account) {
            try {
                return (await run(['clear', ...attributes(account)])).status === 0;
            } catch (error) {
                if (missing(error)) return false;
                throw error;
            }
        },
    };
}

/** The keychain of this system, the items of `service` in it, or null where the CLI has none: then a secret goes to `--out` alone. */
export function systemKeychain(platform: string, path: string | null, service: string = KEYCHAIN_SERVICE): ServiceKeychain | null {
    if (platform === 'darwin') return macosKeychain(path, service);
    if (platform === 'linux') return secretServiceKeychain(service);
    return null;
}

/** The keychain's item of a profile's data-plane session. */
export const sessionAccount = (profile: string): string => `${profile}/session`;

/** The keychain's item of a profile's key of an app of a project. */
export const keyAccount = (profile: string, projectId: string, appId: string): string => `${profile}/key/${projectId}/${appId}`;

/** The keychain's item of a profile's edge credential, the last `gb auth edge-token` minted: an item of its own, never the session's. */
export const edgeTokenAccount = (profile: string): string => `${profile}/edge-token`;

/** A credential put in the keychain under `account`: where it went. */
export async function storeInKeychain(keychain: Keychain | null, account: string, credential: StoredCredential | StoredEdgeToken): Promise<Stored> {
    if (keychain === null) throw refusedHere('keychain_unavailable', 'fix_request', 'No keychain on this system', 'the secret goes to a file at 0600: --out <path>');
    await keychain.write(account, Buffer.from(JSON.stringify(credential), 'utf8').toString('base64url'));
    return { kind: 'keychain', location: `${KEYCHAIN_SERVICE}/${account}` };
}

/** A credential the keychain holds under `account`, or null; `signal` ends its reader, and `failed` is what a tool that failed is (Keychain, read). */
export async function readFromKeychain(keychain: Keychain | null, account: string, signal?: AbortSignal, failed?: FailedRead): Promise<StoredCredential | null> {
    if (keychain === null) return null;
    const value = await keychain.read(account, signal, failed);
    if (value === null) return null;
    let credential: unknown;
    try {
        credential = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    } catch {
        throw refusedHere('keychain_failed', 'none', 'The keychain holds an item of the CLI it cannot read', `the item ${keychainItem(account)}`);
    }
    if (credential === null || typeof credential !== 'object' || (credential as { format?: unknown }).format !== 'gb-credential/1') {
        throw refusedHere('keychain_failed', 'none', 'The keychain holds an item of the CLI it cannot read', `the item ${keychainItem(account)}`);
    }
    // What a session is for is what a call is held to before it is sent: one that says neither plane is none a sign-in wrote.
    const { kind, use } = credential as { readonly kind?: unknown; readonly use?: unknown };
    if (kind === 'session' && use !== 'data' && use !== 'admin') {
        throw refusedHere('keychain_failed', 'none', 'The keychain holds a session of no use the CLI knows', `the item ${keychainItem(account)} is for neither data nor admin`,
            { nextStep: 'Sign in again: gb auth login writes the item anew.' });
    }
    return credential as StoredCredential;
}

/** The lines a credential's file holds: the variables a CI is given, so that the file is what GB_CREDENTIALS names. */
export function credentialFileText(credential: StoredCredential): string {
    const lines = ['# GenesysBrain: a credential and its client key. Keep this file at 0600; never commit it.'];
    if (credential.kind === 'apiKey') lines.push(`GB_API_KEY=${credential.bearer}`);
    else lines.push(`GB_SESSION=${credential.bearer}`);
    lines.push(`GB_CLIENT_KEY=${credential.clientKey}`);
    for (const [name, value] of [['GB_KEY_ID', credential.keyId], ['GB_PROJECT', credential.projectId], ['GB_APP', credential.appId], ['GB_PERSON', credential.person]] as const) {
        if (typeof value === 'string') lines.push(`${name}=${value}`);
    }
    return `${lines.join('\n')}\n`;
}

/**
 * An edge credential's file: one line, the header `curl -H @<path>` sends, so that its bearer is never an argument of the command line,
 * which `ps` shows; nothing besides, since curl reads every line of the file as a header.
 */
export function edgeTokenFileText(credential: StoredEdgeToken): string {
    return `Authorization: Bearer ${credential.bearer}\n`;
}

/** What marks a working tree's root, in the version control systems an agent's machine holds: Git, Mercurial, Subversion, Jujutsu, Bazaar, Darcs, Pijul, Fossil. */
const WORKING_TREE_MARKS = Object.freeze(['.git', '.hg', '.svn', '.jj', '.bzr', '_darcs', '.pijul', '.fslckout', '_FOSSIL_']);

/**
 * Whether `path` is inside a working tree under version control: a folder above it, read at its real path -- a link to a folder of a
 * working tree is that working tree --, holds one of the marks of a root. A folder that does not exist is no working tree.
 */
function inWorkingTree(path: string): boolean {
    let dir: string;
    try {
        dir = realpathSync(dirname(path));
    } catch {
        return false;
    }
    for (; ; dir = dirname(dir)) {
        if (WORKING_TREE_MARKS.some((mark) => existsSync(join(dir, mark)))) return true;
        if (dirname(dir) === dir) return false;
    }
}

/** The rights an ACL's entry may grant that let another add, remove or rename what a folder holds, or change who may. */
const WRITE_RIGHTS: ReadonlySet<string> = new Set(['add_file', 'add_subdirectory', 'delete_child', 'write', 'append', 'writesecurity', 'chown', 'delete']);

/**
 * Why `--out`'s folder `dir`, at its real path, or one above it is not private to the user, or null, the first that is not named by its
 * place: where another may write, another may swap a folder the CLI made there for a link to one of theirs. Each folder up to the root is
 * the user's or root's, none another may write -- by its mode, unless a sticky bit keeps others off as in /tmp, or by an ACL on macOS.
 */
export function folderProblem(dir: string, platform: string = process.platform): string | null {
    let at: string;
    try {
        at = realpathSync(dir);
    } catch {
        return "--out's folder does not exist";
    }
    const uid = typeof process.getuid === 'function' ? process.getuid() : null;
    const me = userInfo().username;
    for (let above = 0; ; at = dirname(at), above += 1) {
        const place = above === 0 ? "--out's folder" : `the folder ${above} above --out's`;
        const stat = statSync(at);
        if (!stat.isDirectory()) return `${place} is not a folder`;
        if (uid !== null && stat.uid !== uid && stat.uid !== 0) return `${place} belongs to another user`;
        if ((stat.mode & 0o022) !== 0 && (stat.mode & 0o1000) === 0) return `${place} is writable by other users`;
        if (platform === 'darwin') {
            for (const line of aclEntriesOf(at)) {
                const entry = aclEntry(line);
                if (entry === null) return `${place} carries an ACL entry the CLI cannot read`;
                if (entry.allows && entry.who !== `user:${me}` && entry.rights.some((right) => WRITE_RIGHTS.has(right))) return `${place} lets ${whoseEntry(entry.who)} write it, by its ACL`;
            }
        }
        if (dirname(at) === at) return null;
    }
}

/** An entry of an ACL as `ls -le` prints it: whom it names, whether it allows or denies, its rights; null for a line not of that form. */
function aclEntry(line: string): { readonly who: string; readonly allows: boolean; readonly rights: readonly string[] } | null {
    const read = /^\s*\d+:\s+(\S+)\s+(?:inherited\s+)?(allow|deny)\s+(\S+)/.exec(line);
    return read === null ? null : { who: read[1]!, allows: read[2] === 'allow', rights: read[3]!.split(',') };
}

/**
 * A file's ACL on macOS as `ls -le` lists it, and the inode `ls` listed it of (`-i`): what ties the listing to a file the CLI holds
 * open, since `ls` reads a path and no descriptor. Its entries' lines, none for a file without one; a listing that fails refused by
 * `refused`, --out's unless its caller's. `ls` reads the ACL of the name itself: of a link, the link's, never what it reaches (measured).
 */
function aclListing(path: string, refused: AclRefused = outAcl): { readonly inode: bigint; readonly entries: readonly string[] } {
    const listed = spawnSync('/bin/ls', ['-leid', path], { encoding: 'utf8', env: childEnvironment(process.env) });
    if (listed.status !== 0) throw refused('The file\'s ACL could not be read', toolEnded('ls', listed));
    const lines = listed.stdout.split('\n').filter((line) => line !== '');
    const [inode, mode] = (lines[0] ?? '').trim().split(/\s+/);
    return {
        inode: /^\d+$/.test(inode ?? '') ? BigInt(inode!) : -1n,
        entries: mode?.endsWith('+') === true && lines.length === 1 ? ['an ACL ls did not list'] : lines.slice(1),
    };
}

/** The ACL a file carries on macOS, as `ls -le` prints it: its entries' lines, none for a file without one; a listing that fails refused by `refused`. */
export function aclEntriesOf(path: string, refused: AclRefused = outAcl): string[] {
    return [...aclListing(path, refused).entries];
}

/**
 * What makes a file of a secret fail, each cause with a remedy of its own: a name there, its folder gone or a link that loops, a write the
 * system refused, a mode its file system does not keep, an ACL, the name taken from the reservation by another process.
 */
export type SecretCause = 'exists' | 'folder' | 'unwritten' | 'mode' | 'acl' | 'replaced';

/** A file of a secret as its writers refuse it: what names it, and its refusal of each cause, `title` and `detail` the CLI's words. */
type SecretFile = { readonly named: string; readonly refused: (cause: SecretCause, title: string, detail: string) => GenesysBrainError };

/** A refusal of a file's ACL, by its title and its detail. */
type AclRefused = (title: string, detail: string) => GenesysBrainError;

/** `--out`'s refusal of each cause: a code of its own, whose step is that cause's remedy, and its class. */
export const OUT_CAUSES = Object.freeze({
    exists: ['out_exists', 'fix_request'], folder: ['out_refused', 'fix_request'], unwritten: ['out_unwritable', 'fix_request'],
    mode: ['out_mode_not_kept', 'none'], acl: ['out_unverified', 'none'], replaced: ['out_replaced', 'none'],
} as const satisfies Record<SecretCause, readonly [RefusalCode, ProblemAction]>);

/** `--out`'s file: each cause refused by its code (OUT_CAUSES). */
const OUT_SECRET: SecretFile = { named: OUT_FILE, refused: (cause, title, detail) => refusedHere(OUT_CAUSES[cause][0], OUT_CAUSES[cause][1], title, detail) };

/** An ACL of --out's that does not read or come off: its cause's code. */
const outAcl: AclRefused = (title, detail) => OUT_SECRET.refused('acl', title, detail);

/** On macOS, the ACL of a folder the CLI made for `file`'s secret removed (`chmod -N`) and its absence verified (`ls -le`): refused if either fails. */
function withoutAcl(path: string, file: SecretFile): void {
    const acl = (title: string, detail: string) => file.refused('acl', title, detail);
    const removed = spawnSync('/bin/chmod', ['-N', path], { encoding: 'utf8', env: childEnvironment(process.env) });
    if (removed.status !== 0) throw acl('The inherited ACL could not be removed', `the folder made for ${file.named}: ${toolEnded('chmod', removed)}`);
    if (aclEntriesOf(path, acl).length > 0) throw acl('The file still carries an ACL', `the folder made for ${file.named} still carries an ACL`);
}

/**
 * A new file opened for writing at 0600: O_CREAT | O_EXCL | O_NOFOLLOW, so never a name that is there, a link among them (EEXIST);
 * refused by `file`'s causes. Its folder was read at its real path: a folder of it gone since, or made a link that loops (ELOOP), refused as
 * such; any other failure as a write the system refused.
 */
function createdFromNothing(absolute: string, file: SecretFile): number {
    try {
        return openSync(absolute, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    } catch (error) {
        const code = codeOf(error);
        const { named } = file;
        if (code === 'EEXIST') throw file.refused('exists', 'The destination exists', `${named} exists: the CLI writes a secret into a new file, never over one, never through a link`);
        if (code === 'ELOOP') throw file.refused('folder', 'The destination\'s folder is a link that loops', `the folder of ${named} or one above it is a link that loops`);
        if (code === 'ENOENT') throw file.refused('folder', 'The destination\'s folder does not exist', `the folder of ${named} does not exist`);
        throw file.refused('unwritten', 'The destination could not be created', `${named} could not be created: ${code}`);
    }
}

/** `text` written through `fd`, at 0600 verified first -- a mode set and not kept refused as such --, and synced, `fd` its caller's to close; refused by `file`'s causes. */
function writtenAt0600(fd: number, file: SecretFile, text: string): void {
    try {
        fchmodSync(fd, 0o600);
    } catch (error) {
        throw file.refused('mode', 'The file is not at 0600', `${file.named}: its mode could not be set, ${codeOf(error)}`);
    }
    if ((fstatSync(fd).mode & 0o777) !== 0o600) throw file.refused('mode', 'The file is not at 0600', `${file.named}: its file system keeps a mode of its own`);
    written((why) => file.refused('unwritten', 'The secret could not be written', `${file.named} could not be written: ${why}`), () => {
        writeSync(fd, text);
        fsyncSync(fd);
    });
}

/**
 * `text` written at 0600 to a new file in `folder`, a folder of the CLI's made for it alone, its path returned for its caller to rename or
 * link: on macOS the folder's ACL taken off and verified before the file is made -- an inheritable ACL reaches a file from the moment it is
 * made, and taking it off afterwards revokes no handle opened in between --, and verified absent on the file too.
 */
function writtenAlone(folder: string, text: string, platform: string, file: SecretFile): string {
    if (platform === 'darwin') withoutAcl(folder, file);
    const path = join(folder, 'secret');
    const fd = createdFromNothing(path, file);
    try {
        if (platform === 'darwin') {
            const acl = (title: string, detail: string) => file.refused('acl', title, detail);
            if (aclEntriesOf(path, acl).length > 0) throw acl('The file still carries an ACL', `${file.named} still carries an ACL`);
        }
        writtenAt0600(fd, file, text);
    } finally {
        closeSync(fd);
    }
    return path;
}

/** The destination of `--out`, reserved before the request that answers its secret (reserveSecretFile). */
export type SecretReservation = {
    /** Where the secret goes: the destination at its folder's real path. */
    readonly path: string;
    /**
     * The secret written at the reservation, once: refused when the name no longer names it, and on any failure the reservation
     * removed while the name still names it.
     */
    write(text: string): void;
    /** The reservation removed while it is still the empty file made: what a request that failed leaves. Nothing once written. */
    release(): void;
};

/** Where `--out` asks a secret file to be made, by its real folder; `cwd` the folder a relative path is read from. */
export type SecretFileOptions = { readonly cwd: string; readonly platform: string; readonly allowWorkingTree?: boolean };

/**
 * The folder and the name of the file `path` asks for a secret, held to the rules a reservation holds them to (reserveSecretFile), nothing
 * made: what a command refuses while it is prepared, before any request, and what the reservation reads again where it makes the file.
 */
export function secretFileTarget(path: string, options: SecretFileOptions): { readonly folder: string; readonly target: string } {
    if (path === '-' || path === '') throw refusedHere('out_refused', 'fix_request', 'The secret goes to a file, never to the stdout', '--out - is refused: name a file');
    const absolute = isAbsolute(path) ? path : resolve(options.cwd, path);
    if (options.allowWorkingTree !== true && inWorkingTree(absolute)) {
        throw refusedHere('out_in_working_tree', 'fix_request', 'The destination is inside a working tree under version control',
            `${OUT_FILE} is inside a working tree: an agent would commit it; --allow-working-tree says otherwise`);
    }
    let folder: string;
    try {
        folder = realpathSync(dirname(absolute));
    } catch {
        throw refusedHere('out_refused', 'fix_request', 'The destination\'s folder does not exist', "--out's folder does not exist");
    }
    const problem = folderProblem(folder, options.platform);
    if (problem !== null) throw refusedHere('out_folder_not_private', 'fix_request', 'The destination\'s folder is not private to the user', problem);
    return { folder, target: join(folder, basename(absolute)) };
}

/**
 * `--out`'s destination reserved BEFORE the request that answers the secret: an empty file made from nothing at 0600 in a folder private up
 * to the root, written through, or on macOS a file of its own made without ACL (writtenAlone) renamed over it. ITS DESCRIPTOR HELD TO ITS
 * END, the name compared while it holds the file (heldAt): no file put at the name takes the number of an inode freed, as ext4 gives one.
 */
export function reserveSecretFile(path: string, options: SecretFileOptions): SecretReservation {
    const { folder, target } = secretFileTarget(path, options);
    const fd = createdFromNothing(target, OUT_SECRET);
    let state: 'reserved' | 'written' | 'released' = 'reserved';
    /** Whether the name still names the reservation: the file its descriptor holds, by its device and inode. */
    const named = (): boolean => {
        try {
            return heldAt(target, fd) === 'held';
        } catch {
            return false;
        }
    };
    /** The refusal of a name another process took from the reservation, or of a reservation written or released already. */
    const replaced = (title: string) => OUT_SECRET.refused('replaced', title, `${OUT_FILE}: another process removed or replaced it`);
    /** A write of the secret's own file the system refused: a write's cause, by the system's code. */
    const unwritten = (why: string) => OUT_SECRET.refused('unwritten', 'The secret\'s file could not be put at its name', `${OUT_FILE} could not be written: ${why}`);
    /** The reservation removed while the name still names it -- empty, or where the secret is written through it, whatever reached it --, then let go. */
    const discard = (written: boolean): void => {
        state = 'released';
        try {
            if (named() && (written || fstatSync(fd).size === 0)) unlinkSync(target);
        } catch { /* gone already */ }
        closeSync(fd);
    };
    return {
        path: target,
        release: () => { if (state === 'reserved') discard(false); },
        write(text: string): void {
            if (state !== 'reserved') throw OUT_SECRET.refused('replaced', 'The destination is no longer reserved', `${OUT_FILE}: its reservation was written or released already`);
            if (options.platform !== 'darwin') {
                try {
                    writtenAt0600(fd, OUT_SECRET, text);
                    if (!named()) {
                        // The secret is in the file the reservation made, which another process moved or removed: named elsewhere, it lives on.
                        const refusal = replaced('The destination changed while the secret was written');
                        if (fstatSync(fd).nlink > 0) UNKNOWN_OUTCOMES.add(refusal);
                        throw refusal;
                    }
                } catch (error) {
                    discard(true);
                    throw error;
                }
                state = 'written';
                closeSync(fd);
                return;
            }
            let staging: string | null = null;
            try {
                staging = written(unwritten, () => mkdtempSync(join(folder, '.gb-secret-')));
                const inner = writtenAlone(staging, text, options.platform, OUT_SECRET);
                // Renamed over the reservation alone: the name still the empty file made, or nothing is put over what is there now.
                if (!named()) throw replaced('The destination changed while the secret was written');
                written(unwritten, () => renameSync(inner, target));
                state = 'written';
                closeSync(fd);
            } catch (error) {
                discard(false);
                throw error;
            } finally {
                if (staging !== null) rmSync(staging, { recursive: true, force: true });
            }
        },
    };
}

/** What an ACL's entry may let another do to a file of a credential: read its metadata, as anyone who reaches its folder stats it. */
const METADATA_READS: ReadonlySet<string> = new Set(['readattr', 'readextattr', 'readsecurity']);

/** The refusal of a file of a secret that is not private to the user, by what names it and why. */
const exposed = (named: string, why: string) => refusedHere('credential_file_exposed', 'fix_request', 'A file of a secret is not private',
    `${named}: ${why}; it must be a file of the user's at 0600, which no ACL opens to another`);

/** Why a file, as the descriptor read it, is not the user's alone by its owner and its mode, or null. */
function modeProblem(stat: { readonly uid: bigint; readonly mode: bigint }): string | null {
    if (typeof process.getuid === 'function' && stat.uid !== BigInt(process.getuid())) return 'it is another user\'s';
    if ((stat.mode & 0o077n) !== 0n) return `it is at ${(stat.mode & 0o777n).toString(8)}`;
    return null;
}

/**
 * On macOS, why the ACL of the file read lets anyone but the user more than its metadata, or null. `ls` reads a path: the real path of
 * `path` -- a link's own ACL is not its target's --, its listing tied to the file read by the inode it lists, refused when they differ.
 */
function aclProblem(path: string, inode: bigint): string | null {
    let real: string;
    try {
        real = realpathSync(path);
    } catch {
        return 'it was gone before its ACL was read';
    }
    const listed = aclListing(real);
    if (listed.inode !== inode) return 'its name named another file while it was read';
    const me = userInfo().username;
    for (const line of listed.entries) {
        const entry = aclEntry(line);
        if (entry === null) return 'it carries an ACL entry the CLI cannot read';
        if (entry.allows && entry.who !== `user:${me}` && entry.rights.some((right) => !METADATA_READS.has(right))) {
            return `its ACL lets ${whoseEntry(entry.who)} ${entry.rights.join(',')}`;
        }
    }
    return null;
}

/**
 * Whom an ACL's entry names, as a refusal says it: another user, a group, or an account `ls` names by its UUID where it resolves none --
 * never the name, an account's and often a person's.
 */
const whoseEntry = (who: string): string => (who.startsWith('user:') ? 'another user' : who.startsWith('group:') ? 'a group' : 'an account');

/**
 * A credentials file, GB_CREDENTIALS's or the local secret, by what names it: opened ONCE and checked and read through that descriptor -- a
 * regular file before a byte is read, no FIFO waited on; once read, the user's at 0600 or tighter, on macOS with no ACL entry letting another
 * more than its metadata --; a link followed, its target checked. ITS LIMIT: a process of the user's own may change it between the checks.
 */
export function readCredentialFile(path: string, named: string, refused: FileRefused = unreadable(named)): Readonly<Record<string, string>> {
    let fd: number;
    try {
        fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
    } catch (error) {
        throw refused(codeOf(error));
    }
    let text: string;
    try {
        if (!fstatSync(fd).isFile()) throw refused('it is no regular file');
        text = readFile(path, refused, () => readFileSync(fd)).toString('utf8');
        const read = fstatSync(fd, { bigint: true });
        const problem = modeProblem(read) ?? (process.platform === 'darwin' ? aclProblem(path, read.ino) : null);
        if (problem !== null) throw exposed(named, problem);
    } finally {
        closeSync(fd);
    }
    const values: Record<string, string> = {};
    for (const line of text.split('\n')) {
        const matched = /^([A-Z_]+)=(.*)$/.exec(line.trim());
        if (matched !== null) values[matched[1]!] = matched[2]!;
    }
    return values;
}

/** Whether `pid` may be a run of the user's that lives: true unless the signal 0 answers that no such process is the user's. */
function mayLive(pid: number): boolean {
    if (!Number.isSafeInteger(pid) || pid <= 0) return true;
    try {
        process.kill(pid, 0);
        return true;
    } catch (error) {
        const code = (error as NodeJS.ErrnoException).code;
        return code !== 'ESRCH' && code !== 'EPERM';
    }
}

/**
 * A dead run's leftovers of `path` removed -- `<name>.<pid>.<hex>.next`, what a run killed before its link or rename left --, each whose pid
 * is no live process of the user's (the signal 0 answers ESRCH or EPERM); one whose pid lives is kept, a live run never raced. The local
 * secret, a document's plan and every write of a state file call it.
 */
export function removeLeftovers(path: string): void {
    const folder = dirname(path);
    const name = basename(path);
    let names: string[];
    try {
        names = readdirSync(folder);
    } catch {
        return;
    }
    for (const entry of names) {
        if (!entry.startsWith(`${name}.`)) continue;
        const matched = /^\.(\d{1,10})\.[0-9a-f]{12}\.next$/.exec(entry.slice(name.length));
        if (matched === null || mayLive(Number(matched[1]))) continue;
        // One the system does not let go of is left there, a later run's to remove: nothing reads it.
        try {
            rmSync(join(folder, entry), { recursive: true, force: true });
        } catch { /* left */ }
    }
}

/**
 * What `path` names of the file the descriptor `held` holds open: that file, by its device and its inode -- which no other file takes while
 * it is held --, none, or another. What a run acts on at its end by a name another run may have made again since. POSIX has no
 * compare-and-unlink: a file put at the name between this read and the act is the one race left.
 */
export function heldAt(path: string, held: number): 'held' | 'none' | 'another' {
    let there: { readonly dev: bigint; readonly ino: bigint };
    try {
        there = lstatSync(path, { bigint: true });
    } catch (error) {
        if (codeOf(error) === 'ENOENT') return 'none';
        throw error;
    }
    const own = fstatSync(held, { bigint: true });
    return there.ino === own.ino && there.dev === own.dev ? 'held' : 'another';
}

/**
 * This machine's secret, which the core never sees: 32 random bytes at 0600 in the CLI's state folder, made the first time it is asked for,
 * read back as a credentials file is, the key of a memory's id made from an Idempotency-Key. Made whole in a folder of its own, then linked
 * to its name, which fails where another run's is: a run that lost the race reads the winner's, never a name made and not yet written.
 */
export function localSecret(path: string, platform: string): Buffer {
    removeLeftovers(path);
    const named = inState('local.secret');
    const read = (): Buffer => {
        const value = readCredentialFile(path, named, (why) => refusedHere('local_secret_invalid', 'fix_request', 'The local secret does not read', `${named} does not open or read: ${why}`))
            .GB_LOCAL_SECRET;
        if (value === undefined || !/^[A-Za-z0-9_-]{43}$/.test(value)) {
            throw refusedHere('local_secret_invalid', 'fix_request', 'The local secret is not one', `${named}: remove it and the CLI makes another; the memory ids it made before are then made otherwise`);
        }
        return Buffer.from(value, 'base64url');
    };
    if (existsSync(path)) return read();
    // Every cause of a making that fails the local secret's own refusal, its step each cause's remedy.
    const made = (why: string) => refusedHere('local_secret_invalid', 'none', 'The local secret could not be made', `${named}: ${why}`);
    const file: SecretFile = { named, refused: (_cause, title, detail) => refusedHere('local_secret_invalid', 'none', title, detail) };
    // The CLI's own state folder, made by it at 0700, as the anchor's state and the certificates it keeps are: not a destination the
    // user names, so not the rule of --out's folder, whose chain a group-writable folder above (umask 002) refuses.
    written(made, () => mkdirSync(dirname(path), { recursive: true, mode: 0o700 }));
    const next = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.next`;
    written(made, () => mkdirSync(next, { mode: 0o700 }));
    try {
        const secret = writtenAlone(next, `GB_LOCAL_SECRET=${randomBytes(32).toString('base64url')}\n`, platform, file);
        try {
            linkSync(secret, path);
        } catch (error) {
            if (codeOf(error) !== 'EEXIST') throw made(codeOf(error));
        }
    } finally {
        rmSync(next, { recursive: true, force: true });
    }
    return read();
}

/**
 * A JSON file of the CLI's written whole or not at all: a new file beside it at 0600, `<name>.<pid>.<hex>.next`, renamed over it -- or,
 * `exclusive`, linked at its name, which fails where a file is: false, nothing written over --; what a dead run's write left removed first
 * (removeLeftovers); a write that fails refused by `refused`, its caller's, by the system's code.
 */
export function writeStateFile(path: string, value: unknown, refused: FileRefused, exclusive = false): boolean {
    written(refused, () => mkdirSync(dirname(path), { recursive: true, mode: 0o700 }));
    removeLeftovers(path);
    const next = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.next`;
    return written(refused, () => {
        writeFileSync(next, `${JSON.stringify(value)}\n`, { mode: 0o600 });
        if (!exclusive) {
            renameSync(next, path);
            return true;
        }
        try {
            linkSync(next, path);
            return true;
        } catch (error) {
            if (codeOf(error) === 'EEXIST') return false;
            throw error;
        } finally {
            unlinkSync(next);
        }
    });
}
