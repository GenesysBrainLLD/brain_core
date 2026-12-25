// What the CLI knows of where it talks and for whom: the user's profiles, the working folder's manifest, and the CLI's state. THE
// ENDPOINT COMES FROM THE USER'S PROFILE ALONE, never from the folder: the profiles live in $XDG_CONFIG_HOME/genesysbrain/config.json
// (~/.config when it is not set), written by the user's own gesture, `gb profile add`, each naming the core's canonical origin, the
// environment the masker's certificates must name, the provider's issuer and the CLI's client there, the anchor they are verified with,
// a macOS keychain file other than the default and, for a core behind a terminator on this machine and for the suites, a loopback
// address. The manifest, genesysbrain.json in the working folder, names the project, the app, the Spaces and at most a profile and the
// endpoint it expects, refused where that is not the profile's, so that a repository's file never sends the bearer and the proofs to a
// host of its own (the core's `htu` closes it; this takes the silent case away). THE STATE, in $XDG_STATE_HOME/genesysbrain/
// (~/.local/state): each profile's anchor state, so that a certificate rolled back is refused across runs, and the masker's
// certificates the core served; and the machine's record of the keys it issued, which `gb keys adopt` warns from (keysHere.ts).

import { randomBytes } from 'node:crypto';
import { closeSync, constants, fsyncSync, linkSync, lstatSync, mkdirSync, openSync, rmSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { GenesysBrainError, connectProblem, mergedAnchorState, refusedHere, type AnchorStateStore, type CertificateStore, type Certificates, type RefusalCode } from '../../../packages/sdk/src/index.ts';
import { originProblem } from '../../../packages/client/src/index.ts';
import { ENVS, compileAnchor, type AnchorSpec, type AnchorStateSnapshot, type Env } from '../../../packages/client/src/anchor.ts';
import { MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../../../packages/seal/src/formats.ts';
import { atPlace, sortedJson, type Json } from '../../../packages/surface/src/jsonSchema.ts';
import { printDiagnostic, type Streams } from './output.ts';
import { keychainFileProblem, removeLeftovers, writeStateFile } from './store.ts';
import { codeOf, inState, readText, readTextIfThere, unreadable, unwritable, written, type FileRefused } from './text.ts';

export const MANIFEST = 'genesysbrain.json';

export type Profile = {
    readonly endpoint: string;
    readonly environment: Env;
    readonly issuer: string;
    readonly clientId: string;
    /** The anchor's file: the roots, floors and revocations of the release (docs/architecture/formats/anchor.md). */
    readonly anchor: string;
    readonly keychain?: string;
    readonly connect?: string;
};

export type Config = { readonly format: 'gb-config/1'; readonly default: string | null; readonly profiles: Readonly<Record<string, Profile>> };

export type Manifest = {
    readonly format: 'gb-manifest/1';
    readonly profile?: string;
    readonly endpoint?: string;
    readonly project?: string;
    readonly app?: string;
    readonly spaces?: readonly string[];
};

/** The folders of the CLI, read off its environment as the XDG base directories have them. */
export type Places = { readonly config: string; readonly state: string };

export function placesOf(env: Readonly<Record<string, string | undefined>>): Places {
    const home = env.HOME ?? '';
    const config = env.XDG_CONFIG_HOME !== undefined && env.XDG_CONFIG_HOME !== '' ? env.XDG_CONFIG_HOME : join(home, '.config');
    const state = env.XDG_STATE_HOME !== undefined && env.XDG_STATE_HOME !== '' ? env.XDG_STATE_HOME : join(home, '.local', 'state');
    return { config: join(config, 'genesysbrain'), state: join(state, 'genesysbrain') };
}

const configPath = (places: Places) => join(places.config, 'config.json');

const PROFILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** The configuration, as a refusal names it: by its place among the CLI's folders, never by a path a person's name may stand in. */
const CONFIG = "config.json in the CLI's configuration folder";

/** The anchor of the profile a command runs under, as a refusal names it; `gb profile add`'s is the file its --anchor names. */
export const PROFILE_ANCHOR = "the profile's anchor";

/** The user's profiles, or none. */
export function readConfig(places: Places): Config {
    const text = readTextIfThere(configPath(places), (why) => refusedHere('config_invalid', 'fix_request', 'The CLI\'s configuration does not read', `${CONFIG} does not open or read: ${why}`));
    if (text === null) return { format: 'gb-config/1', default: null, profiles: {} };
    let config: unknown;
    try {
        config = JSON.parse(text);
    } catch {
        throw refusedHere('config_invalid', 'fix_request', 'The CLI\'s configuration does not parse', CONFIG);
    }
    if (config === null || typeof config !== 'object' || (config as { format?: unknown }).format !== 'gb-config/1') {
        throw refusedHere('config_invalid', 'fix_request', 'The CLI\'s configuration is not of its format', CONFIG);
    }
    return config as Config;
}

/** Why a profile cannot be one, or null. */
export function profileProblem(profile: Partial<Profile>): string | null {
    if (typeof profile.endpoint !== 'string' || originProblem(profile.endpoint) !== null) return `the endpoint is a canonical https origin: ${originProblem(String(profile.endpoint)) ?? ''}`;
    if (!(ENVS as readonly string[]).includes(String(profile.environment))) return `the environment is one of ${ENVS.join(', ')}`;
    if (typeof profile.issuer !== 'string' || !/^https?:\/\//.test(profile.issuer)) return 'the issuer is a URL';
    if (typeof profile.clientId !== 'string' || profile.clientId === '') return 'the client id is named';
    if (typeof profile.anchor !== 'string' || profile.anchor === '') return 'the anchor\'s file is named';
    if (profile.connect !== undefined && connectProblem(profile.connect) !== null) return connectProblem(profile.connect);
    return profile.keychain === undefined ? null : keychainFileProblem(profile.keychain, 'the file --keychain names');
}

/**
 * A profile added to the user's configuration, the first one its default: a gesture of the user's own. Another profile of the same
 * name is replaced when `replace` says so alone; the same one added again is taken, as ./tools/up prints its line on every run. The
 * configuration read and written under its lock (lockOf), one run's at a time: another run's add refused while it holds it, never lost.
 */
export function addProfile(places: Places, name: string, profile: Profile, makeDefault: boolean, replace = false): Config {
    if (!PROFILE_NAME.test(name)) throw refusedHere('invalid_request', 'fix_request', 'A profile\'s name is letters, digits, _ and -', 'gb profile add\'s <name> is of another form');
    const problem = profileProblem(profile);
    if (problem !== null) throw refusedHere('invalid_request', 'fix_request', 'The profile is not one', problem);
    readAnchor(profile.anchor, 'the file --anchor names');
    const lock = `${configPath(places)}.lock`;
    const own = lockOf(lock, unwritable(CONFIG));
    if (own === null) {
        throw new GenesysBrainError({
            code: 'config_busy' satisfies RefusalCode, action: 'retry', retryable: true, status: null, title: 'Another gb profile add writes the configuration',
            detail: `${CONFIG} is being written by another run of the CLI: one writes it at a time`,
        });
    }
    try {
        const config = readConfig(places);
        const held = Object.hasOwn(config.profiles, name) ? config.profiles[name] : undefined;
        if (held !== undefined && !replace && sortedJson(held as unknown as Json) !== sortedJson(profile as unknown as Json)) {
            throw refusedHere('profile_exists', 'fix_request', 'A profile of this name is another', 'gb profile add\'s <name> names it: gb profile add writes over it with --force alone');
        }
        const next: Config = {
            format: 'gb-config/1', default: makeDefault || config.default === null ? name : config.default, profiles: { ...config.profiles, [name]: profile },
        };
        writeStateFile(configPath(places), next, unwritable(CONFIG));
        return next;
    } finally {
        unlockOf(lock, own);
    }
}

/**
 * The profile a command runs under: the one named, by `namedBy` -- --profile or GB_PROFILE --, the manifest's, or the default; one the
 * configuration does not hold refused by what named it, never as written.
 */
export function selectProfile(places: Places, named: string | null, manifest: Manifest | null, namedBy: string): { readonly name: string; readonly profile: Profile } {
    const config = readConfig(places);
    const name = named ?? manifest?.profile ?? config.default;
    if (name === null || name === undefined) throw refusedHere('profile_missing', 'fix_request', 'No profile', 'add one with gb profile add <name> --endpoint ...');
    const profile = Object.hasOwn(config.profiles, name) ? config.profiles[name] : undefined;
    const by = named !== null ? namedBy : manifest?.profile !== undefined ? 'the working folder\'s manifest' : 'the configuration\'s default';
    if (profile === undefined) throw refusedHere('profile_missing', 'fix_request', 'No such profile', `${by} names no profile the configuration holds`);
    // Neither endpoint nor the profile's name, which the user's files and line wrote: the profile by what named it.
    if (manifest?.endpoint !== undefined && manifest.endpoint !== profile.endpoint) {
        throw refusedHere('manifest_endpoint_foreign', 'fix_request', 'The manifest names an endpoint that is not the profile\'s',
            `the manifest's endpoint is not that of the profile ${by} names: the CLI takes no endpoint from a folder`);
    }
    return { name, profile };
}

/** The account and the project `gb account` acts on under a profile, as `gb account use` keeps them in the CLI's state. */
export type AccountInUse = { readonly format: 'gb-account/1'; readonly account: string; readonly project?: string };

const accountPath = (places: Places, profile: string) => join(places.state, `account-${profile}.json`);
const ACCOUNT_PLACE = inState('account-<profile>.json');

/** What `gb account use` keeps, or null; a file of another form is refused, with the command that writes it again. */
export function readAccountInUse(places: Places, profile: string): AccountInUse | null {
    const text = readTextIfThere(accountPath(places, profile), unreadable(ACCOUNT_PLACE));
    if (text === null) return null;
    try {
        const read = JSON.parse(text) as Partial<AccountInUse> | null;
        if (read?.format === 'gb-account/1' && typeof read.account === 'string' && (read.project === undefined || typeof read.project === 'string')) return read as AccountInUse;
    } catch {
        // No JSON: refused below, as any other form.
    }
    throw refusedHere('config_invalid', 'fix_request', 'What gb account use keeps does not read', `${ACCOUNT_PLACE}: gb account use writes it again`);
}

export const writeAccountInUse = (places: Places, profile: string, inUse: AccountInUse): void => { writeStateFile(accountPath(places, profile), inUse, unwritable(ACCOUNT_PLACE)); };

const MANIFEST_MEMBERS = new Set(['format', 'profile', 'endpoint', 'project', 'app', 'spaces']);

/** The manifest, as a refusal names it: by its place, never by the working folder's path, which a person's name may stand in. */
export const MANIFEST_PLACE = `${MANIFEST} in the working folder`;

/**
 * The working folder's manifest, or null; one with a project or a Space in another form than the server's is refused, the refusal naming
 * the file by its place and what writes it again. A member the CLI does not know, as a later release's `gb init` may write one, is taken,
 * and said on the stderr by its place among the manifest's, never as written: once, as the manifest is read, by a command run alone, by a
 * shell as it starts and by a local MCP server as it starts. Its step never writes the manifest again: gb init writes what its line gives
 * alone, and would drop the Spaces and the app beside it.
 */
export function readManifest(cwd: string, streams: Pick<Streams, 'err'>): Manifest | null {
    const again = `${MANIFEST_PLACE}: gb init --force writes it again`;
    const text = readTextIfThere(join(cwd, MANIFEST), (why) => refusedHere('manifest_invalid', 'fix_request', 'The manifest does not read', `${MANIFEST_PLACE} does not open or read: ${why}`));
    if (text === null) return null;
    let manifest: unknown;
    try {
        manifest = JSON.parse(text);
    } catch {
        throw refusedHere('manifest_invalid', 'fix_request', 'The manifest does not parse', again);
    }
    if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest) || (manifest as { format?: unknown }).format !== 'gb-manifest/1') {
        throw refusedHere('manifest_invalid', 'fix_request', 'The manifest is not of its format', again);
    }
    const { project, spaces } = manifest as { project?: unknown; spaces?: unknown };
    if (project !== undefined && (typeof project !== 'string' || !MINTED_PROJECT_ID.test(project))) {
        throw refusedHere('manifest_invalid', 'fix_request', 'The manifest\'s project is a project\'s id, prj_ and 24 lowercase hex', `${again}, with the ids the server minted`);
    }
    if (spaces !== undefined && (!Array.isArray(spaces) || !spaces.every((s) => typeof s === 'string' && MINTED_SPACE_ID.test(s)))) {
        throw refusedHere('manifest_invalid', 'fix_request', 'The manifest\'s Spaces are a list of Space ids, space_ and 24 lowercase hex', `${again}, with the ids the server minted`);
    }
    const unknown = Object.keys(manifest).flatMap((member, place) => (MANIFEST_MEMBERS.has(member) ? [] : [atPlace(place)]));
    if (unknown.length > 0) {
        const say = printDiagnostic(streams);
        for (const place of unknown) say`gb: ${MANIFEST_PLACE}: its member ${place}, is none this CLI knows: it is not read, and the others are`;
        say`gb: next step: bring the CLI to the release that wrote it, or take ${unknown.length === 1 ? 'that member' : 'those members'} out of the file.`;
    }
    return manifest as Manifest;
}

/**
 * The inputs a call names none of that the manifest gives, as a command takes them after its flags and bare words: the project, the first
 * Space, the app, the Spaces, each where the operation takes it (`takes`) and the call left it undefined. The CLI's commands and the local
 * MCP's tools read the manifest so; a command that takes a thing away from a Space, or gives or takes a person's access to it, is refused after
 * it, before any request, where its line names no Space and the manifest does not name one alone (context.ts, spaceNamed).
 */
export function withManifest(manifest: Manifest | null, takes: (name: string) => boolean, input: Record<string, unknown>): Record<string, unknown> {
    if (manifest === null) return input;
    if (takes('projectId') && input.projectId === undefined && manifest.project !== undefined) input.projectId = manifest.project;
    if (takes('spaceId') && input.spaceId === undefined && manifest.spaces?.[0] !== undefined) input.spaceId = manifest.spaces[0];
    if (takes('appId') && input.appId === undefined && manifest.app !== undefined) input.appId = manifest.app;
    if (takes('spaces') && input.spaces === undefined && manifest.spaces !== undefined) input.spaces = manifest.spaces;
    return input;
}

/**
 * The anchor's spec from its file, compiled once to be sure it is one; refused by what names it, `named`, and why: it does not read, is no
 * JSON or is no anchor -- never the parser's or the compiler's words, which quote what the file holds.
 */
export function readAnchor(path: string, named: string): AnchorSpec {
    const refused = (why: string) => refusedHere('anchor_missing', 'fix_request', 'The profile\'s anchor is not one', `${named} ${why}`);
    const text = readText(path, (why) => refused(`does not open or read: ${why}`));
    let spec: AnchorSpec;
    try {
        spec = JSON.parse(text) as AnchorSpec;
    } catch {
        throw refused('is no JSON');
    }
    try {
        compileAnchor(spec);
    } catch {
        throw refused('is no anchor a release compiles');
    }
    return spec;
}

/**
 * The anchor's hot state between runs: lines of snapshots read as their merge (mergedAnchorState), each save appending its merge with what
 * it read in one write the system places after every other on a local file system, so that none undoes another, no lock a dead run leaves;
 * a file absent, empty or `{}` holds no floor, a line cut short or of no snapshot is refused: the CLI seals over none.
 */
export function anchorStateFile(places: Places, profile: string): AnchorStateStore {
    const path = join(places.state, `anchor-${profile}.json`);
    // By its place, the profile by its role: its name is a word of the user's.
    const place = inState('anchor-<profile>.json');
    const unread = (why: string) => refusedHere('anchor_state_invalid', 'none', 'The anchor\'s state does not read', `${place}: ${why}: the CLI does not seal over a state it cannot read`);
    const load = (): AnchorStateSnapshot | null => {
        const text = readTextIfThere(path, (why) => unread(`it does not open or read, ${why}`));
        if (text === null || text === '') return null;
        if (!text.endsWith('\n')) throw unread('its last line is cut short');
        const lines = text.slice(0, -1).split('\n').map((line, index) => {
            let snapshot: unknown;
            try {
                snapshot = JSON.parse(line);
            } catch {
                throw unread(`its line ${index + 1} is no JSON`);
            }
            if (snapshot === null || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw unread(`its line ${index + 1} is no snapshot`);
            return snapshot as AnchorStateSnapshot;
        });
        try {
            return mergedAnchorState(...lines);
        } catch (error) {
            // The merge's words name a slot as the line wrote it: the refusal says which kind of fault, never them.
            if (!(error instanceof TypeError)) throw error;
            throw unread('a line of it is no snapshot');
        }
    };
    return {
        load,
        save(snapshot: AnchorStateSnapshot): void {
            const held = load();
            const merged = mergedAnchorState(held, snapshot);
            if (held !== null && JSON.stringify(merged) === JSON.stringify(held)) return;
            appendLine(path, merged, (why) => refusedHere('anchor_state_invalid', 'none', 'The anchor\'s state could not be written', `${place}: ${why}`));
        },
    };
}

/**
 * `value`'s JSON appended to `path` as one whole line, in one write of the file opened to append, and synced: none written over; a write
 * that fails, or one cut short, refused by `refused`. `after`, a newline, puts it on a line of its own whatever line another run left cut short.
 */
function appendLine(path: string, value: unknown, refused: FileRefused, after = ''): void {
    written(refused, () => {
        mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
        const fd = openSync(path, constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600);
        try {
            const line = `${after}${JSON.stringify(value)}\n`;
            if (writeSync(fd, line) !== Buffer.byteLength(line)) throw refused('a line written short');
            fsyncSync(fd);
        } finally {
            closeSync(fd);
        }
    });
}

/**
 * A file's lock for one write, `<file>.lock`: a link to a file of the run's own, `<file>.lock.<pid>.<hex>.next`, so that a dead run's
 * lock stands alone once its own file is removed as a leftover (removeLeftovers), and is broken. Null where a live run holds it: the
 * write waits for none. Two runs breaking one dead lock at once may both hold it, one write lost at worst; a failure refused by `refused`.
 */
export function lockOf(lock: string, refused: FileRefused): string | null {
    written(refused, () => mkdirSync(dirname(lock), { recursive: true, mode: 0o700 }));
    removeLeftovers(lock);
    const own = `${lock}.${process.pid}.${randomBytes(6).toString('hex')}.next`;
    written(refused, () => closeSync(openSync(own, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600)));
    for (const breaking of [false, true]) {
        try {
            linkSync(own, lock);
            return own;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
                rmSync(own, { force: true });
                throw refused(codeOf(error));
            }
        }
        let links: number;
        try {
            links = lstatSync(lock).nlink;
        } catch {
            continue;
        }
        if (breaking || links > 1) break;
        rmSync(lock, { force: true });
    }
    rmSync(own, { force: true });
    return null;
}

/** A lock given back: its name, where it is still this save's own, then the save's file. */
export function unlockOf(lock: string, own: string): void {
    let mine = false;
    try {
        mine = lstatSync(lock).ino === lstatSync(own).ino;
    } catch {
        mine = false;
    }
    if (mine) rmSync(lock, { force: true });
    rmSync(own, { force: true });
}

/**
 * The masker's certificates the core served this profile, a cache the SDK verifies again, read as the union of its lines, the latest
 * first. A save under its folder's lock writes it whole on one line: its additions first, another run's since this store read it kept,
 * what this store read and let go gone; beside a live run's lock it appends its additions, one beside a rename lost.
 */
export function certificatesFile(places: Places, profile: string): CertificateStore {
    const path = join(places.state, `certificates-${profile}.json`);
    const lock = `${path}.lock`;
    // By its place, the profile by its role: its name is a word of the user's.
    const place = inState('certificates-<profile>.json');
    const refused = unwritable(place);
    // What this store last read of the file, or wrote: what a save lets go of where it no longer holds it.
    let loaded: Certificates | null = null;
    // A cache the SDK verifies again: one that does not read holds none, its refusal answered by nothing.
    const text = (): string => {
        try {
            return readTextIfThere(path, unreadable(place)) ?? '';
        } catch {
            return '';
        }
    };
    // A document's texts read as one, or null for what is none: a line, or a file written whole across lines.
    const documentOf = (text: string): Certificates | null => {
        let read: unknown;
        try {
            read = JSON.parse(text);
        } catch {
            return null;
        }
        const document = read as { readonly certificates?: unknown; readonly rootRevocations?: unknown } | null;
        if (document === null || typeof document !== 'object' || !Array.isArray(document.certificates)) return null;
        const strings = (entries: unknown): string[] => (Array.isArray(entries) ? entries.filter((entry): entry is string => typeof entry === 'string') : []);
        return { certificates: strings(document.certificates), rootRevocations: strings(document.rootRevocations) };
    };
    // The union of the lines' documents, the latest save's first, or null where no line is one.
    const linesOf = (content: string): Certificates | null => {
        const documents = content.split('\n').reverse().map(documentOf).filter((document) => document !== null);
        if (documents.length === 0) return null;
        return {
            certificates: [...new Set(documents.flatMap((document) => document.certificates))],
            rootRevocations: [...new Set(documents.flatMap((document) => document.rootRevocations ?? []))],
        };
    };
    const read = (): Certificates | null => {
        const content = text();
        return linesOf(content) ?? documentOf(content);
    };
    // What a save keeps of a list: what it is given that the file lacks, then the file's, those given or another run's, in its order.
    const kept = (given: readonly string[], held: readonly string[], read: readonly string[] | null): string[] => {
        const [giving, holding, reading] = [new Set(given), new Set(held), new Set(read ?? [])];
        return [...given.filter((entry) => !holding.has(entry)), ...held.filter((entry) => giving.has(entry) || !reading.has(entry))];
    };
    const same = (texts: readonly string[], held: readonly string[]) => new Set(held).size === texts.length && texts.every((entry) => held.includes(entry));
    return {
        load: () => (loaded = read()),
        save(document: Certificates): void {
            const own = lockOf(lock, refused);
            if (own === null) {
                // The lines alone: a file written whole across lines, which load reads whole, holds none, so this save appends all it is given.
                const held = linesOf(text());
                const added = (texts: readonly string[], kept: ReadonlySet<string>) => texts.filter((entry) => !kept.has(entry));
                const certificates = added(document.certificates, new Set(held?.certificates));
                const rootRevocations = added(document.rootRevocations ?? [], new Set(held?.rootRevocations));
                if (held !== null && certificates.length === 0 && rootRevocations.length === 0) return;
                appendLine(path, { certificates, rootRevocations }, refused, '\n');
                loaded = { certificates: [...certificates, ...(held?.certificates ?? [])], rootRevocations: [...rootRevocations, ...(held?.rootRevocations ?? [])] };
                return;
            }
            try {
                const held = read();
                const next = {
                    certificates: kept(document.certificates, held?.certificates ?? [], loaded?.certificates ?? null),
                    rootRevocations: kept(document.rootRevocations ?? [], held?.rootRevocations ?? [], loaded?.rootRevocations ?? null),
                };
                if (held === null || !same(next.certificates, held.certificates) || !same(next.rootRevocations, held.rootRevocations ?? [])) writeStateFile(path, next, refused);
                loaded = next;
            } finally {
                unlockOf(lock, own);
            }
        },
    };
}

/**
 * A profile's anchor state and certificates for one tool call of the local MCP, whose client is the call's: each file read at the call's
 * first load, later loads that read, a save passed on where it adds. None outlives the call: a floor another run raised between two calls
 * is read by the next before it verifies; a command, whose client may take many documents, reads the files before each take.
 */
export function callStores(places: Places, profile: string): { readonly anchorState: AnchorStateStore; readonly certificates: CertificateStore } {
    const [stateFile, kept] = [anchorStateFile(places, profile), certificatesFile(places, profile)];
    let state: { readonly held: AnchorStateSnapshot | null } | undefined;
    let document: { readonly held: Certificates | null } | undefined;
    return {
        anchorState: {
            load: () => (state ??= { held: stateFile.load() }).held,
            save(snapshot: AnchorStateSnapshot): void {
                const held = (state ??= { held: stateFile.load() }).held;
                const merged = mergedAnchorState(held, snapshot);
                if (held !== null && JSON.stringify(merged) === JSON.stringify(held)) return;
                stateFile.save(merged);
                state = { held: merged };
            },
        },
        certificates: {
            load: () => (document ??= { held: kept.load() }).held,
            save(given: Certificates): void {
                kept.save(given);
                document = { held: given };
            },
        },
    };
}
