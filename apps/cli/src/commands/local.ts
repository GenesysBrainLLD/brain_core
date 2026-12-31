// Two of the CLI's commands of its own, which call no operation (packages/surface/emitted/cli.json, localCommands): `gb profile add`,
// a profile of the user's by a gesture of the user's own -- the one way an endpoint enters the CLI --, one of the same name replaced
// with --force alone, and `gb init`, the working folder's manifest: the project, the app and the Spaces, each held to its id's form, so
// that no placeholder is written, the Spaces each once and at most a search's, which the manifest's Spaces default; and the profile,
// never a secret, the endpoint only as the profile's, for the check that a folder's manifest names the profile it was made with.

import { isAbsolute, join, resolve } from 'node:path';
import { SEARCH_MOST_SPACES } from '../../../../packages/masker-wire/src/index.ts';
import { MINTED_PROJECT_ID, MINTED_SPACE_ID } from '../../../../packages/seal/src/formats.ts';
import { LOCAL_COMMANDS } from '../../../../packages/sdk/src/index.ts';
import { atPlace } from '../../../../packages/surface/src/jsonSchema.ts';
import { parseFlags, usage, type FlagSpec } from '../args.ts';
import { APP_ID, type Io } from '../context.ts';
import { EXIT, printResult, type Format } from '../output.ts';
import { addProfile, readConfig, MANIFEST, MANIFEST_PLACE, type Manifest, type Places, type Profile } from '../profile.ts';
import { writeStateFile } from '../store.ts';
import { unwritable } from '../text.ts';

/** The flags gb init reads, each its usage's (packages/surface/src/declaration.ts, cli.localCommands). */
export const INIT_FLAGS: ReadonlyMap<string, FlagSpec> = new Map<string, FlagSpec>([
    ['project', { kind: 'value' }], ['app', { kind: 'value' }], ['space', { kind: 'list', empties: true }], ['spaces', { kind: 'list', empties: true }], ['force', { kind: 'switch' }],
]);

/** The flags gb profile add reads, each its usage's, beside --no-keep, a global flag, which it writes in the profile. */
export const PROFILE_FLAGS: ReadonlyMap<string, FlagSpec> = new Map<string, FlagSpec>([
    ['endpoint', { kind: 'value' }], ['environment', { kind: 'value' }], ['issuer', { kind: 'value' }], ['client-id', { kind: 'value' }], ['anchor', { kind: 'value' }],
    ['keychain', { kind: 'value' }], ['connect', { kind: 'value' }], ['default', { kind: 'switch' }], ['force', { kind: 'switch' }],
]);

/** A local command's line as its view declares it, which its help prints. */
export const usageOf = (command: string): string => LOCAL_COMMANDS.find((c) => c.command === command)?.usage ?? command;

/** A command's tokens after its words, each with its place on the line. */
type Tokens = { readonly tokens: readonly string[]; readonly at: readonly number[] };

/** `gb init`: the working folder's manifest, written new. */
export function init(io: Io, places: Places, format: Format, line: Tokens, named: string | null): number {
    const parsed = parseFlags(line.tokens, INIT_FLAGS, line.at);
    if (parsed.positionals.length > 0) usage(`gb init takes no argument, ${parsed.positionals.length} given: the project goes after --project, a Space after --space`);
    const config = readConfig(places);
    const name = named ?? config.default;
    if (name === null || !Object.hasOwn(config.profiles, name)) usage('gb init names a profile of the user\'s: add one with gb profile add');
    const project = parsed.flags.get('project');
    if (typeof project !== 'string') usage('gb init --project <projectId>');
    if (!MINTED_PROJECT_ID.test(project)) usage('--project is no project\'s id: prj_ and 24 lowercase hex, as the project\'s creation printed it');
    // A refused value is named by its flag and its place among that flag's values, never printed: a text pasted there may be a secret.
    const given = ['space', 'spaces'].flatMap((flag) => ((parsed.flags.get(flag) as string[] | undefined) ?? []).map((space, i) => ({ space, which: `--${flag}'s value ${atPlace(i)},` })));
    const spaces = given.map(({ space }) => space);
    if (spaces.includes('')) usage('--space and --spaces name a Space each: an empty one is none');
    for (const { space, which } of given) {
        if (space.startsWith('--')) usage(`${which} is a flag, taken for a Space's id: name the Space after --space`);
        const blank = MINTED_SPACE_ID.test(space.trim()) ? ', a blank around it' : '';
        if (!MINTED_SPACE_ID.test(space)) usage(`${which} is no Space's id${blank}: space_ and 24 lowercase hex, as the Space's creation printed it`);
    }
    const twice = given.find(({ space }, i) => spaces.indexOf(space) !== i);
    if (twice !== undefined) usage(`${twice.which} names a Space named before it`);
    if (spaces.length > SEARCH_MOST_SPACES) usage(`${spaces.length} Spaces: a search reads ${SEARCH_MOST_SPACES} at most, and a key holds as many`);
    const app = parsed.flags.get('app');
    if (typeof app === 'string' && !APP_ID.test(app)) usage('--app is no app\'s id: app_ and 24 lowercase hex, as the app\'s creation printed it');
    const manifest: Manifest = {
        format: 'gb-manifest/1', profile: name, endpoint: config.profiles[name]!.endpoint, project, ...(typeof app === 'string' ? { app } : {}),
        ...(spaces.length === 0 ? {} : { spaces }),
    };
    // Made at its name where none is, a link that fails where one is: a manifest another run makes meanwhile is never written over; --force
    // alone renames over one.
    if (!writeStateFile(join(io.cwd, MANIFEST), manifest, unwritable(MANIFEST_PLACE), parsed.flags.get('force') !== true)) usage(`${MANIFEST_PLACE} exists: --force writes over it`);
    printResult(io.streams, format, manifest);
    return EXIT.ok;
}

/** `gb profile add`: a profile of the user's; with --no-keep on its line, one under which no gb --admin keeps its session. */
export function profileAdd(io: Io, places: Places, format: Format, line: Tokens, noKeep: boolean): number {
    const parsed = parseFlags(line.tokens, PROFILE_FLAGS, line.at);
    const [name, ...extra] = parsed.positionals;
    if (name === undefined || extra.length > 0) usage(usageOf('gb profile add'));
    const value = (flag: string) => { const v = parsed.flags.get(flag); return typeof v === 'string' ? v : undefined; };
    const anchor = value('anchor');
    const keychain = value('keychain');
    const connect = value('connect');
    const profile = {
        endpoint: value('endpoint') ?? '', environment: (value('environment') ?? '') as Profile['environment'], issuer: value('issuer') ?? '', clientId: value('client-id') ?? '',
        anchor: anchor === undefined ? '' : isAbsolute(anchor) ? anchor : resolve(io.cwd, anchor),
        ...(keychain === undefined ? {} : { keychain: isAbsolute(keychain) ? keychain : resolve(io.cwd, keychain) }),
        ...(connect === undefined ? {} : { connect }), ...(noKeep ? { noKeep } : {}),
    } satisfies Profile;
    // The guide's word for the id, copied with the rest of the line: every sign-in of the profile would name a client the provider does not know.
    if (/^<[^<>]*>$/.test(profile.clientId)) usage('--client-id was given the guide\'s word for the id, between < and >: give the id itself, that of the CLI\'s client at the identity provider');
    const config = addProfile(places, name, profile, parsed.flags.get('default') === true, parsed.flags.get('force') === true);
    printResult(io.streams, format, { name, ...profile, default: config.default === name });
    return EXIT.ok;
}
