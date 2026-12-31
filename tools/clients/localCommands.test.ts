// The CLI's help and its own commands, as a person runs them in a TEST home with no keychain and no core: `gb --help` is the whole
// view's -- every command, the core's and the CLI's own, and the global flags -- with no profile and no request; `gb init` holds the
// project, the app and the Spaces to their ids' forms, so that a placeholder such as `<projectId>` is refused and no manifest
// written; `gb shell` takes nothing after it; and `gb profile add` replaces a profile of the same name with --force alone, the same one
// added again taken. A refusal made before any request says the next step of its cause, never the operation's, which the command's
// help says; a list of ids the places of those of another form.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { typed } from '../../apps/cli/src/help.ts';
import { main } from '../../apps/cli/src/main.ts';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { CLIENT_PROBLEMS, CLI_COMMANDS, LOCAL_COMMANDS, OPERATIONS } from '../../packages/sdk/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { OPENED_TOOL_NAMES, toolOperationId } from '../../packages/masker-wire/src/index.ts';
import { KEY_SCOPE_FIXED, READ_CONE_WRITE, SURFACE } from '../../packages/surface/src/index.ts';
import { GB_ENTRY } from './testing/world.ts';

type Home = { readonly dir: string; readonly work: string; readonly env: Record<string, string>; readonly anchor: string };

/** A TEST home: its XDG folders, a working folder and an anchor's file that compiles; no profile. Removed at the test's end. */
function home(t: TestContext): Home {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-local-')));
    chmodSync(dir, 0o700);
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const work = join(dir, 'work');
    mkdirSync(work);
    const anchor = join(dir, 'TEST-anchor.json');
    writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
    return { dir, work, anchor, env: { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), PATH: '/usr/bin:/bin', TZ: 'UTC' } };
}

/** `gb <args>` to its end: its status, its streams, and its stdout read as JSON where it is some. */
function gb(at: Home, args: readonly string[]) {
    const run = spawnSync(process.execPath, [GB_ENTRY, ...args], { cwd: at.work, env: at.env, encoding: 'utf8' });
    let json: Record<string, unknown> | null = null;
    try {
        json = JSON.parse(run.stdout) as Record<string, unknown>;
    } catch {
        json = null;
    }
    return { status: run.status, stdout: run.stdout, stderr: run.stderr, json };
}

/** `gb profile add <name>` of the TEST endpoint, or another, and the flags given after. */
const profileAdd = (at: Home, name: string, endpoint = 'https://test.example', ...flags: string[]) => gb(at, ['profile', 'add', name, '--endpoint', endpoint,
    '--environment', 'dev', '--issuer', 'https://idp.test.example', '--client-id', 'TEST', '--anchor', at.anchor, ...flags]);

const configOf = (at: Home) => JSON.parse(readFileSync(join(at.dir, 'config', 'genesysbrain', 'config.json'), 'utf8')) as { profiles: Record<string, { endpoint: string }> };

/**
 * `gb <args>` run by main in this process, `act` done the first time it puts a file at `path`, by a rename over it or a link to it -- what
 * another process does at that moment --: its status, its streams, and its stdout read as JSON where it is some.
 */
async function gbActingAt(at: Home, args: readonly string[], path: string, act: () => void) {
    const real = { renameSync: fs.renameSync, linkSync: fs.linkSync };
    let acted = false;
    const acting = (call: (from: fs.PathLike, to: fs.PathLike) => void) => (from: fs.PathLike, to: fs.PathLike): void => {
        if (!acted && to === path) {
            acted = true;
            act();
        }
        call(from, to);
    };
    Object.assign(fs, { renameSync: acting(real.renameSync), linkSync: acting(real.linkSync) });
    syncBuiltinESMExports();
    let [stdout, stderr] = ['', ''];
    try {
        const status = await main({
            argv: args, env: at.env, cwd: at.work, platform: process.platform, signal: new AbortController().signal,
            streams: { out: (text) => { stdout += text; }, err: (text) => { stderr += text; } },
            stdin: async () => '', lines: async function* () {}, input: async function* () {}, read: (file) => readFileSync(file),
        });
        let json: Record<string, unknown> | null = null;
        try {
            json = JSON.parse(stdout) as Record<string, unknown>;
        } catch {
            json = null;
        }
        return { status, stdout, stderr, json, acted };
    } finally {
        Object.assign(fs, real);
        syncBuiltinESMExports();
    }
}

// @lesson -- red with `gb --help` read past the help, into the profile (apps/cli/src/main.ts, main): with no profile it answered
// profile_missing, and with one a refusal of the command line. Its control: a command's own --help, its view.
test('@lesson gb --help is the whole view with no profile and no manifest that reads: every command with its summary, the CLI\'s own, the global flags; words that begin commands narrow it', (t) => {
    const at = home(t);
    const whole = gb(at, ['--help']);
    assert.equal(whole.status, 0, whole.stderr);
    assert.equal(whole.stderr, '');
    const help = whole.json as { commands: Array<{ command: string; session: unknown; summary: string }>; localCommands: Array<{ command: string }>; flags: string[] };
    assert.deepEqual(help.commands.map((c) => c.command), CLI_COMMANDS.map((c) => c.command), 'every command of the core\'s');
    assert.deepEqual(help.localCommands.map((c) => c.command), LOCAL_COMMANDS.map((c) => c.command), 'every command of the CLI\'s own');
    for (const command of help.commands) {
        const view = CLI_COMMANDS.find((c) => c.command === command.command)!;
        assert.deepEqual([command.summary, command.session], [OPERATIONS[view.operationId as keyof typeof OPERATIONS].summary, view.session], command.command);
    }
    assert.ok(['--help', '--version', '--profile', '--admin', '--format'].every((flag) => help.flags.includes(flag)), help.flags.join(' '));
    // A manifest that does not read is no help's concern, nor a profile, which the help never reads.
    writeFileSync(join(at.work, 'genesysbrain.json'), '{');
    assert.deepEqual(gb(at, ['--help']).json, help, 'the same with a manifest that does not read');
    assert.equal(profileAdd(at, 'TEST').status, 0);
    assert.deepEqual(gb(at, ['--help']).json, help, 'the same with a profile');
    // Words that begin commands: those commands; words that begin none, a refusal of the command line, never the profile's.
    assert.deepEqual((gb(at, ['memories', '--help']).json as typeof help).commands.map((c) => c.command), ['gb memories ingest']);
    assert.deepEqual((gb(at, ['keys', '--help']).json as typeof help).commands.map((c) => c.command), CLI_COMMANDS.map((c) => c.command).filter((c) => c.startsWith('gb keys ')));
    const none = gb(at, ['TEST-nothing', '--help']);
    assert.deepEqual([none.status, none.json?.code], [2, 'usage'], none.stderr);
    // The control: a command's own --help prints its view, as gb describe does.
    assert.equal(gb(at, ['jobs', 'get', '--help']).json?.operationId, 'getJob');
});

// @lesson -- red with gb init holding its values to no form (apps/cli/src/commands/local.ts, init): a placeholder such as `<projectId>`,
// an empty value, a flag taken for one, a Space twice or past a search's 50 written into the manifest, every search of the folder
// refused after it. Its control: the ids of a project, an app and two Spaces, written; and fifty Spaces.
test('@lesson gb init refuses each placeholder, an empty value, a flag taken for a value, a Space twice and Spaces past 50, no manifest written; ids of their forms written', (t) => {
    const at = home(t);
    assert.equal(profileAdd(at, 'TEST').status, 0);
    const project = 'prj_0123456789abcdef01234567';
    const [notes, beta] = [spaceIdOf('notes'), spaceIdOf('beta')];
    const manifest = join(at.work, 'genesysbrain.json');
    const refused: ReadonlyArray<readonly [string, readonly string[]]> = [
        ['the project\'s placeholder', ['--project', '<projectId>']],
        ['the app\'s placeholder', ['--project', project, '--app', '<appId>']],
        ['the Space\'s placeholder', ['--project', project, '--space', '<spaceId>']],
        ['a Space\'s placeholder among two', ['--project', project, '--spaces', `${notes},<spaceId>`]],
        ['an empty project', ['--project=']],
        ['an empty app', ['--project', project, '--app=']],
        ['a flag taken for the project', ['--project', '--force']],
        ['an app of no app\'s form', ['--project', project, '--app', 'TEST-agent']],
        ['an empty Space', ['--project', project, '--space', '']], ['a Space given as nothing', ['--project', project, '--space=']],
        ['an empty Space beside one', ['--project', project, '--space', notes, '--space', '']], ['an empty Space in a list', ['--project', project, '--spaces', `${notes},,${beta}`]],
        ['a flag taken for a Space', ['--project', project, '--space', '--force']],
        ['a list of no Space', ['--project', project, '--spaces', ',']], ['a Space named twice', ['--project', project, '--space', notes, '--spaces', `${beta},${notes}`]],
        ['51 Spaces', ['--project', project, '--spaces', Array.from({ length: 51 }, (_, i) => spaceIdOf(String(i))).join(',')]],
    ];
    for (const [what, flags] of refused) {
        const run = gb(at, ['init', ...flags]);
        assert.deepEqual([run.status, run.json?.code], [2, 'usage'], `${what}: ${run.stderr}`);
        assert.equal(existsSync(manifest), false, `${what}: no manifest written`);
    }
    const app = 'app_89abcdef0123456789abcdef';
    const written = gb(at, ['init', '--project', project, '--app', app, '--space', notes, '--space', 'space_0123456789abcdef01234567']);
    assert.equal(written.status, 0, written.stderr);
    assert.deepEqual(JSON.parse(readFileSync(manifest, 'utf8')), {
        format: 'gb-manifest/1', profile: 'TEST', endpoint: 'https://test.example', project, app, spaces: [notes, 'space_0123456789abcdef01234567'],
    });
    // One there: a placeholder refused before the file is read, and with --force the ids written over it.
    assert.equal(gb(at, ['init', '--project', '<projectId>', '--force']).status, 2);
    assert.equal(gb(at, ['init', '--project', projectIdOf('TEST'), '--force']).status, 0);
    assert.equal((JSON.parse(readFileSync(manifest, 'utf8')) as { project: string }).project, projectIdOf('TEST'));
    const fifty = Array.from({ length: 50 }, (_, i) => spaceIdOf(String(i)));
    assert.equal(gb(at, ['init', '--project', project, '--spaces', fifty.join(','), '--force']).status, 0, 'the control: fifty Spaces');
    assert.deepEqual((JSON.parse(readFileSync(manifest, 'utf8')) as { spaces: string[] }).spaces, fifty);
});

// @lesson -- red with the guide's word for the client's id taken as that id (apps/cli/src/commands/local.ts, profileAdd): the line ./tools/up
// prints for a provider of one's own, copied with what it leaves to fill, makes a profile whose every sign-in the provider refuses.
test('@lesson gb profile add refuses the guide\'s word for an id, between < and >, given as the client\'s id: exit 2, nothing written, a profile there left as it was, --force or not; an id is taken as it is', (t) => {
    const at = home(t);
    const config = join(at.dir, 'config', 'genesysbrain', 'config.json');
    const add = (name: string, clientId: string, ...more: string[]) => gb(at, ['profile', 'add', name, '--endpoint', 'https://test.example', '--environment', 'dev', '--issuer', 'https://idp.test.example', '--client-id', clientId, '--anchor', at.anchor, ...more]);
    for (const [name, ...more] of [['TEST-new'], ['TEST'], ['TEST', '--force']] as const) {
        for (const word of ['<the CLI\'s client at the provider>', '<clientId>', '<…>', '<>']) {
            const before = existsSync(config) ? readFileSync(config, 'utf8') : null;
            const run = add(name, word, ...more);
            assert.deepEqual([run.status, run.json?.code], [2, 'usage'], `${name} ${word}: ${run.stdout}`);
            assert.match(String(run.json?.detail), /^--client-id was given the guide's word for the id, between < and >: give the id itself/);
            assert.equal(existsSync(config) ? readFileSync(config, 'utf8') : null, before, `${name} ${word}: nothing written`);
        }
        if (name === 'TEST-new') assert.equal(add('TEST', 'TEST').status, 0, 'a profile there');
    }
    for (const id of ['genesysbrain-cli', '0oa<TEST>1', 'https://test.example/client']) {
        assert.equal(add('TEST', id, '--force').status, 0, id);
        assert.equal((JSON.parse(readFileSync(config, 'utf8')) as { profiles: Record<string, { clientId: string }> }).profiles.TEST!.clientId, id);
    }
});

// @lesson -- red with no shell of the data plane, or one that takes what follows it into a shell of the default profile (apps/cli/src/
// main.ts, main): a word, a misspelt global flag, or --admin, whose shell is gb --admin's alone, opened it all the same.
test('@lesson gb shell takes no word or flag of its own, nor --admin: each refused as a usage error, its next step its help; with none, it reads its stdin\'s lines and ends with them, exit 0', (t) => {
    const at = home(t);
    assert.equal(profileAdd(at, 'TEST').status, 0);
    for (const [what, args] of [['a word', ['shell', 'TEST']], ['a flag', ['shell', '--TEST']], ['a global flag misspelt', ['shell', '--profle', 'TEST']],
        ['--admin', ['--admin', 'shell']]] as const) {
        const run = gb(at, args);
        assert.deepEqual([run.status, run.json?.code, run.json?.nextStep], [2, 'usage', 'gb shell --help prints what the command takes: give the line again by it.'],
            `${what}: ${run.stdout}${run.stderr}`);
    }
    const opened = gb(at, ['shell']);
    assert.deepEqual([opened.status, opened.stdout, opened.stderr], [0, '', ''], 'no line: no command run, nothing printed');
});

// @lesson -- red with gb profile add putting a profile in the place of one of the same name with no word of it (apps/cli/src/
// profile.ts, addProfile). Its control: the same profile added again, as ./tools/up prints its line on every run, taken.
test('@lesson gb profile add refuses another profile of a name it holds, its configuration as it was; the same one again taken; --force writes over it', (t) => {
    const at = home(t);
    assert.equal(profileAdd(at, 'TEST').status, 0);
    const first = readFileSync(join(at.dir, 'config', 'genesysbrain', 'config.json'), 'utf8');
    const again = profileAdd(at, 'TEST');
    assert.equal(again.status, 0, `the same profile again: ${again.stderr}`);
    assert.deepEqual(configOf(at), JSON.parse(first), 'the same profile, the same configuration');
    const other = profileAdd(at, 'TEST', 'https://other.test.example');
    assert.deepEqual([other.status, other.json?.code], [2, 'profile_exists'], other.stderr);
    assert.match(other.stderr, /--force/);
    assert.equal(readFileSync(join(at.dir, 'config', 'genesysbrain', 'config.json'), 'utf8'), first, 'the configuration as it was');
    // Another name is another profile; --force writes over the one of the name.
    assert.equal(profileAdd(at, 'TEST-other', 'https://other.test.example').status, 0);
    assert.equal(profileAdd(at, 'TEST', 'https://other.test.example', '--force').status, 0);
    assert.deepEqual(Object.fromEntries(Object.entries(configOf(at).profiles).map(([name, p]) => [name, p.endpoint])), { TEST: 'https://other.test.example', 'TEST-other': 'https://other.test.example' });
});

// @lesson -- red with --no-keep on gb profile add's line read as on any line and dropped (apps/cli/src/commands/local.ts, profileAdd): whoever
// runs an agent in their own terminal believes that the profile keeps none; or with a member written that the line did not ask for.
test('@lesson gb profile add --no-keep writes in the profile, and prints, that it keeps no administrator\'s session; a profile without it is written byte for byte as its line gives it; the one never put in the other\'s place but with --force', (t) => {
    const at = home(t);
    const keeps = { endpoint: 'https://test.example', environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: at.anchor };
    const written = () => readFileSync(join(at.dir, 'config', 'genesysbrain', 'config.json'), 'utf8');
    const holding = (profile: object) => `${JSON.stringify({ format: 'gb-config/1', default: 'TEST', profiles: { TEST: profile } })}\n`;
    assert.deepEqual([profileAdd(at, 'TEST').json, written()], [{ name: 'TEST', ...keeps, default: true }, holding(keeps)]);
    const refused = profileAdd(at, 'TEST', undefined, '--no-keep');
    assert.deepEqual([refused.json?.code, written()], ['profile_exists', holding(keeps)], 'another profile');
    const none = { ...keeps, noKeep: true };
    assert.deepEqual([profileAdd(at, 'TEST', undefined, '--no-keep', '--force').json, written()], [{ name: 'TEST', ...none, default: true }, holding(none)]);
    assert.deepEqual([profileAdd(at, 'TEST', undefined, '--no-keep').status, profileAdd(at, 'TEST').json?.code, written()], [0, 'profile_exists', holding(none)], 'taken again, and never made to keep one by a line that does not say so');
});

// @lesson -- red with two gb profile add at once each reading the configuration before the other wrote it (apps/cli/src/profile.ts,
// addProfile): the later write kept its own profile alone, the other's lost with no refusal.
test('@lesson two gb profile add at once, the other a process of its own the moment the first puts the configuration at its name: the other refused, config_busy, exit 7, its step to add it again, and added again once the first ended; no profile lost, the lock given back', async (t) => {
    const at = home(t);
    const config = join(at.dir, 'config', 'genesysbrain', 'config.json');
    let other: ReturnType<typeof gb> | null = null;
    const first = await gbActingAt(at, ['profile', 'add', 'TEST', '--endpoint', 'https://test.example', '--environment', 'dev', '--issuer', 'https://idp.test.example',
        '--client-id', 'TEST', '--anchor', at.anchor], config, () => { other = profileAdd(at, 'TEST-other', 'https://other.test.example'); });
    assert.deepEqual([first.acted, first.status], [true, 0], `the first: ${first.stderr}`);
    const said = other as ReturnType<typeof gb> | null;
    assert.deepEqual([said?.status, said?.json?.code, said?.json?.nextStep], [7, 'config_busy', CLIENT_PROBLEMS.config_busy!.nextStep], `the other, while the first writes: ${said?.stderr}`);
    assert.deepEqual(Object.keys(configOf(at).profiles), ['TEST'], 'the first\'s profile written');
    assert.equal(profileAdd(at, 'TEST-other', 'https://other.test.example').status, 0, 'the other added again');
    assert.deepEqual(Object.keys(configOf(at).profiles).sort(), ['TEST', 'TEST-other'], 'no profile lost');
    assert.deepEqual(readdirSync(dirname(config)).filter((name) => name !== 'config.json'), [], 'the lock given back, no file of the moment left');
});

// @lesson -- red with gb init looking for a manifest and then writing its own by a rename over the name (apps/cli/src/commands/local.ts,
// init; apps/cli/src/store.ts, writeStateFile): a manifest another run made in between written over, with no refusal.
test('@lesson two gb init at once, neither with --force, the other a process of its own the moment the first puts its manifest at its name: the other\'s manifest kept, the first refused as one there, usage, exit 2, no file of the moment left; --force writes over it', async (t) => {
    const at = home(t);
    assert.equal(profileAdd(at, 'TEST').status, 0);
    const manifest = join(at.work, 'genesysbrain.json');
    const projectOf = () => (JSON.parse(readFileSync(manifest, 'utf8')) as { project: string }).project;
    let other: ReturnType<typeof gb> | null = null;
    const first = await gbActingAt(at, ['init', '--project', projectIdOf('TEST')], manifest, () => { other = gb(at, ['init', '--project', projectIdOf('TEST-other')]); });
    assert.equal((other as ReturnType<typeof gb> | null)?.status, 0, 'the other, first at the name, made its manifest');
    assert.deepEqual([first.acted, first.status, first.json?.code, first.json?.detail], [true, 2, 'usage', 'genesysbrain.json in the working folder exists: --force writes over it'],
        `the first: ${first.stdout}${first.stderr}`);
    assert.equal(projectOf(), projectIdOf('TEST-other'), 'the other\'s manifest kept');
    assert.deepEqual(readdirSync(at.work), ['genesysbrain.json'], 'no file of the moment left');
    assert.equal(gb(at, ['init', '--project', projectIdOf('TEST'), '--force']).status, 0, 'gb init --force');
    assert.equal(projectOf(), projectIdOf('TEST'), '--force writes over it');
});

/** The operations of a key's two cones: its administration, its write and its reads. */
const OF_THE_CONES = ['createKey', 'adoptKey', 'getKey', 'listKeys', 'revokeKey', 'ingestMemory', 'search', 'getCurrentCredential', 'listSpaces'] as const;
/** The operations of a row's writing and of what a read narrows to, past the cones': a job's read and each opened tool. */
const OF_THE_ROWS = ['getJob', ...OPENED_TOOL_NAMES.map((name) => toolOperationId(name))] as const;

/** A usage error's next step: what the help of the command its line names prints, given again. */
const lineStep = (command: string) => `${command} --help prints what the command takes: give the line again by it.`;

/**
 * An operation's next step as its declaration writes it once, said by its command's --help and gb describe, in text with the operations it
 * names as the commands that call them, and by gb --help's JSON; a usage error of its line says its own cause's, the command's help, and never
 * the operation's.
 */
function saysItsStep(at: Home, operationId: string) {
    const declared = SURFACE.operations.find((o) => o.operationId === operationId)!;
    const { summary, description = '', 'x-gb-next-step': step = '' } = declared;
    assert.ok(step !== '' && !`${summary} ${description}`.includes(step), `${operationId}: its step declared, and written once`);
    const command = CLI_COMMANDS.find((c) => c.operationId === operationId)!.command;
    const words = command.split(' ').slice(1).filter((word) => !word.startsWith('<'));
    const listed = (gb(at, ['--help']).json as { commands: Array<{ command: string; nextStep: unknown }> }).commands;
    assert.equal(listed.find((c) => c.command === command)?.nextStep, step, `gb --help, ${command}`);
    for (const args of [[...words, '--help'], ['describe', ...words]]) {
        assert.equal(gb(at, args).json?.nextStep, step, `gb ${args.join(' ')}, JSON`);
        assert.ok(gb(at, ['--format', 'text', ...args]).stdout.replace(/\s+/g, ' ').includes(`Next: ${typed(step)} `), `gb ${args.join(' ')}, text`);
    }
    const usage = lineStep(['gb', ...words].join(' '));
    const refused = gb(at, [...words, '--TEST-no-flag']);
    assert.deepEqual([refused.status, refused.json?.code, refused.json?.nextStep], [2, 'usage', usage], `${command}'s usage error, JSON: ${refused.stderr}`);
    const text = gb(at, ['--format', 'text', ...words, '--TEST-no-flag']);
    assert.ok(text.stdout.split('\n').includes(`nextStep: ${usage}`) && text.stderr.split('\n').includes(`gb: next step: ${usage}`), `${command}'s usage error, text: ${text.stdout}${text.stderr}`);
    assert.ok(![refused, text].some((run) => `${run.stdout}${run.stderr}`.includes(step)), `${command}'s usage error: never the operation's step, another cause's`);
}

// @lesson -- red with a command's next step left to its operation's description, which the CLI's table does not carry, and said by none
// of its help (apps/cli/src/commands/describe.ts, describeCommand; apps/cli/src/main.ts, helpOf): `gb keys get --help` saying a key's
// metadata alone. A usage error of its line says the step of its cause all the same.
test('@lesson each operation of a key\'s cones says its next step as its declaration writes it once, the core\'s refusals the same sentence: its command\'s --help and gb describe, in JSON and in text, and gb --help\'s JSON; a usage error of its line the step of its cause', (t) => {
    const at = home(t);
    assert.equal(profileAdd(at, 'TEST').status, 0);
    const declared = (id: string) => SURFACE.operations.find((o) => o.operationId === id)!;
    assert.deepEqual([declared('ingestMemory')['x-gb-next-step'], declared('createKey')['x-gb-next-step']], [READ_CONE_WRITE, KEY_SCOPE_FIXED], 'the refusals of the core say it');
    for (const operationId of OF_THE_CONES) saysItsStep(at, operationId);
});

// @lesson -- red with a job's read or an opened tool declaring no next step (packages/surface/src/operations/jobs.ts, tools.ts): `gb jobs get`
// said nothing of the document and the version a write is cited by, a tool's help nothing of the cones it reads through.
test('@lesson a job\'s read and each opened tool say their next step as their declaration writes it once: their command\'s --help and gb describe, in JSON and in text, and gb --help\'s JSON; a usage error of their line the step of its cause', (t) => {
    const at = home(t);
    assert.equal(profileAdd(at, 'TEST').status, 0);
    for (const operationId of OF_THE_ROWS) saysItsStep(at, operationId);
});

/** A missing profile's next step: the line that adds one, or one the configuration holds named. */
const PROFILE_STEP = 'Add a profile with gb profile add <name> --endpoint <origin> --environment <prod|staging|dev> --issuer <url> --client-id <id> --anchor <file>, '
    + 'or name one the configuration holds with --profile or GB_PROFILE.';

/** A usage error's next step where its line names no command: what every command's help prints. */
const EVERY_STEP = 'gb --help lists every command, and gb <command> --help prints what each takes: give the line again by them.';

/**
 * The refusal of `gb <args>`, in JSON and in text, on the stream its line writes the problem to -- the stdout, or gb mcp serve's stderr,
 * its stdout MCP's alone --: its code, and its next step, said alike in the problem and on the stderr's line, or said nowhere.
 */
function refusal(at: Home, args: readonly string[], stream: 'stdout' | 'stderr'): readonly [unknown, unknown] {
    const [json, text] = [gb(at, args), gb(at, ['--format', 'text', ...args])];
    const what = `gb ${args.join(' ')}`;
    assert.deepEqual([json.status, text.status], [2, 2], `${what}: ${json.stdout}${json.stderr}`);
    if (stream === 'stderr') assert.deepEqual([json.stdout, text.stdout], ['', ''], `${what}: the stdout MCP's alone`);
    const problem = JSON.parse(json[stream].split('\n')[0]!) as { code?: unknown; nextStep?: unknown };
    const after = (said: string, head: string) => said.split('\n').find((line) => line.startsWith(head))?.slice(head.length);
    assert.deepEqual([after(text[stream], 'nextStep: '), after(json.stderr, 'gb: next step: '), after(text.stderr, 'gb: next step: ')],
        [problem.nextStep, problem.nextStep, problem.nextStep], `${what}: its step alike in JSON and in text`);
    return [problem.code, problem.nextStep];
}

// @lesson -- red with a refusal made before any request saying its operation's next step whatever its cause (apps/cli/src/output.ts,
// printRefusal; apps/cli/src/main.ts): no profile said to write in a key's spaces, a manifest that does not parse to cite a write by its
// document.
test('@lesson a refusal made before any request says the next step of its cause, in JSON and in text, on the stdout and on gb mcp serve\'s stderr: a missing profile the line that adds one; a line the CLI does not read, or an argument off its form, its command\'s --help, every command\'s where it names none; another cause its code\'s', (t) => {
    const at = home(t);
    for (const [args, stream] of [
        [['memories', 'ingest', '--content', 'TEST'], 'stdout'], [['--profile', 'TEST-nowhere', 'jobs', 'get'], 'stdout'],
        [['mcp', 'serve'], 'stderr'], [['--profile', 'TEST-nowhere', 'mcp', 'serve'], 'stderr'],
    ] as const) assert.deepEqual(refusal(at, args, stream), ['profile_missing', PROFILE_STEP], args.join(' '));
    assert.equal(profileAdd(at, 'TEST').status, 0);
    assert.deepEqual(refusal(at, ['mcp', 'serve', 'TEST-word'], 'stderr'), ['usage', lineStep('gb mcp serve')]);
    assert.deepEqual(refusal(at, ['TEST-nothing'], 'stdout'), ['usage', EVERY_STEP]);
    assert.deepEqual(refusal(at, ['keys', 'revoke', '--held-by'], 'stdout'), ['usage', lineStep('gb keys revoke --held-by')], 'a command its flag names');
    const keys = ['keys', 'create', '--project', projectIdOf('TEST'), '--app', `app_${'0'.repeat(24)}`, '--operations', 'search'];
    assert.deepEqual(refusal(at, [...keys, '--spaces', 'TEST-pasted'], 'stdout'), ['invalid_request', lineStep('gb keys create')]);
    assert.deepEqual(refusal(at, ['memories', 'ingest', '--content', 'TEST', '--idempotency-key', 'TEST-key'], 'stdout'), ['malformed_idempotency_key', lineStep('gb memories ingest')]);
    writeFileSync(join(at.work, 'genesysbrain.json'), '{');
    assert.deepEqual(refusal(at, ['jobs', 'get'], 'stdout'), ['manifest_invalid', CLIENT_PROBLEMS.manifest_invalid!.nextStep], 'another cause, its code\'s');
    assert.deepEqual(refusal(at, ['mcp', 'serve'], 'stderr'), ['manifest_invalid', CLIENT_PROBLEMS.manifest_invalid!.nextStep], 'another cause, on the stderr');
});

// @lesson -- red with a list of ids refused by its flag alone (apps/cli/src/context.ts, idsHeld): `--read-spaces` holding an id of another
// form second, named by the flag and no place. Its control: the minted ids pass it, the line refused after for the administrator's session.
test('@lesson a list of Space ids holding another form is refused by its flag and the places, from 0, of each such item, never what it holds, in JSON and in text, before any request; the minted ids pass', (t) => {
    const at = home(t);
    assert.equal(profileAdd(at, 'TEST').status, 0);
    const [one, two, pasted] = [spaceIdOf('one'), spaceIdOf('two'), 'TEST-pasted'];
    const line = (...cones: string[]) => ['keys', 'create', '--project', projectIdOf('TEST'), '--app', `app_${'0'.repeat(24)}`, ...cones, '--operations', 'search'];
    const placesOf = (detail: unknown) => /: another form at places? ([\d, ]+), from 0$/.exec(String(detail))?.[1]?.split(', ').map(Number) ?? null;
    for (const [flag, cones, places] of [
        ['--read-spaces', ['--spaces', one, '--read-spaces', `${two},${pasted}`], [1]],
        ['--spaces', ['--spaces', `${pasted},${one},${pasted}`, '--read-spaces', two], [0, 2]],
    ] as const) {
        const json = gb(at, line(...cones));
        assert.deepEqual([json.status, json.json?.code, String(json.json?.detail).startsWith(`${flag} is `), placesOf(json.json?.detail)], [2, 'invalid_request', true, places], json.stdout);
        const text = gb(at, ['--format', 'text', ...line(...cones)]);
        const detail = text.stdout.split('\n').find((said) => said.startsWith('detail: '))?.slice('detail: '.length);
        assert.deepEqual([text.status, placesOf(detail), text.stderr.split('\n')[0]], [2, places, `gb: invalid_request: ${detail}`], text.stdout);
        assert.ok(![json, text].some((run) => `${run.stdout}${run.stderr}`.includes(pasted)), `${flag}: never what it holds`);
    }
    const minted = gb(at, line('--spaces', one, '--read-spaces', two));
    assert.deepEqual([minted.status, minted.json?.code], [3, 'admin_session_required'], 'the control: the minted ids pass');
});
