// What a deletion of the CLI deletes is named on its own line: the parameter its operation's path ends with, by a flag or a bare word,
// never by the working folder's manifest, which names what the folder works in (apps/cli/src/context.ts, inputsOf). Every command of the
// view whose operation is a DELETE, with nothing named, is refused as a usage error before any request -- under `gb --admin` no session
// is opened, in its shell the line sends nothing of its own --, and the project, the Space and the app the manifest names stay live;
// named on the line, each is deleted, one DELETE. Of its containers the project still comes from the manifest, and the Space only where the
// manifest names one alone: a document, a conversation, a turn or a fact is looked for in no Space of several that its line does not say.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFlags } from '../../apps/cli/src/args.ts';
import { remove } from '../../apps/cli/src/commands/chat.ts';
import { PATTERNS, flagsOf, inputsOf, spaceNamed, type Context } from '../../apps/cli/src/context.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { GenesysBrainError, OPERATIONS, type ClientOperation, type OperationId } from '../../packages/sdk/src/index.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { clientsWorld, type ClientsWorld } from './testing/world.ts';

/** The view's commands whose operation's path ends with a parameter: each with its operation and that parameter. */
const ENDED = PATTERNS.flatMap((pattern) => {
    const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
    const end = /\{([A-Za-z]+)\}$/.exec(operation.path)?.[1];
    return end === undefined ? [] : [{ pattern, operation, end }];
});

/** The deletions: what each deletes is the parameter its path ends with. */
const DELETIONS = ENDED.filter((c) => c.operation.method === 'DELETE');

/** What reached the core since `from`: its method and path, a project's, a Space's and an app's id as placeholders. */
const reached = (world: ClientsWorld, from: number) => world.h.answered.slice(from).map((a) => `${a.method} ${(a.path ?? '')
    .replace(/prj_[a-f0-9]+/, '{prj}').replace(/space_[a-f0-9]+/, '{space}').replace(/app_[a-f0-9]+/, '{app}')}`);

/** The shell's frame alone: its session's exchange, and its logout. */
const FRAME = ['POST /v1/sessions', 'DELETE /v1/sessions/current'];

/** A run's problem code, or null where it printed none. */
const codeOf = (stdout: string): string | null => (stdout.trim() === '' ? null : (JSON.parse(stdout) as { code?: string }).code ?? null);

// @lesson -- red with the deleted parameter left to the manifest (apps/cli/src/context.ts, inputsOf): `gb projects delete` with nothing
// named took the manifest's project, `gb spaces delete` its first Space and `gb apps delete` its app; or with the rule held to every
// method, `gb apps get` and `gb projects update` refused the manifest's app and project.
test('@lesson a deletion\'s command takes what it deletes from its own line alone: with a manifest naming a project, a Space and an app, nothing named is a usage error for every DELETE of the view; named by each of its flags, or a bare word where the command reads one, the line\'s id is taken, its containers the manifest\'s; a command of another method takes its path\'s last parameter from the manifest still', (t) => {
    const manifest = { format: 'gb-manifest/1', project: projectIdOf('manifest'), spaces: [spaceIdOf('manifest')], app: `app_${'a'.repeat(24)}` };
    const ctx = { manifest } as unknown as Context;
    const commands = DELETIONS.map((d) => d.pattern.view.command);
    t.diagnostic(`the deletions of the view: ${commands.join(', ')}`);
    for (const command of ['gb projects delete', 'gb spaces delete', 'gb apps delete']) assert.ok(commands.includes(command), command);
    const lineOf = (c: (typeof ENDED)[number]) => (args: readonly string[]) => inputsOf(ctx, c.pattern, c.operation, parseFlags(args, flagsOf(c.operation)));
    for (const deletion of DELETIONS) {
        const [command, deleted, line] = [deletion.pattern.view.command, deletion.end, lineOf(deletion)];
        assert.throws(() => line([]), (error: unknown) => error instanceof GenesysBrainError && error.code === 'usage', `${command}, nothing named`);
        const named = `TEST-named-${deleted}`;
        const namings = [...flagsOf(deletion.operation)].filter(([, spec]) => spec.input === deleted).map(([flag]) => [`--${flag}`, named]);
        // A project and a Space are never a bare word (args.ts); the resource past them is, the first the command reads so: a turn's deletion reads
        // its conversation by it, and its turn by its flag alone.
        const bare = [...deletion.pattern.placeholders, ...deletion.operation.inputs.filter((i) => i.in === 'path' && i.name !== 'projectId' && i.name !== 'spaceId')
            .map((i) => i.name)][0];
        if (bare === deleted) namings.push([named]);
        for (const args of namings) {
            const input = line(args);
            assert.equal(input[deleted], named, `${command} ${args.join(' ')}`);
            if (deleted !== 'projectId') assert.equal(input.projectId, manifest.project, `${command} ${args.join(' ')}: its project the manifest's`);
        }
    }
    // The rule's edge: a command of another method, nothing named, takes the parameter its path ends with from the manifest.
    const given: Readonly<Record<string, string>> = { projectId: manifest.project, spaceId: manifest.spaces[0]!, appId: manifest.app };
    const kept = ENDED.filter((c) => c.operation.method !== 'DELETE' && given[c.end] !== undefined);
    t.diagnostic(`another method, the manifest's: ${kept.map((c) => c.pattern.view.command).join(', ')}`);
    assert.ok(kept.length > 0, 'a command of another method the manifest fills');
    for (const c of kept) assert.equal(lineOf(c)([])[c.end], given[c.end], c.pattern.view.command);
});

// @lesson -- red with the deleted parameter left to the manifest (apps/cli/src/context.ts, inputsOf): with nothing named, `gb --admin
// apps delete`, `spaces delete` and `projects delete` each opened a session and deleted what the folder's manifest names, 204.
test('@lesson in a folder whose manifest names a project, a Space and an app, each deletion\'s command with nothing named is refused as a usage error before any request -- gb --admin opens no session, its shell sends nothing of the line\'s own -- and the three stay live; the controls, each named on its line, one DELETE each', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId, person } = await personMakesWorkspace(world);
    const live = async () => (await world.h.scratch.sql<Array<{ project: boolean; space: boolean; app: boolean }>>`SELECT
        (SELECT deleted_at IS NULL FROM core.projects WHERE project_id = ${projectId}) AS project,
        (SELECT deleted_at IS NULL FROM core.clusters WHERE project_id = ${projectId} AND cluster_id = ${spaceId}) AS space,
        (SELECT deleted_at IS NULL FROM core.apps WHERE project_id = ${projectId} AND app_id = ${appId}) AS app`)[0];
    const [authorized, answered] = [world.provider.authorizations.length, world.h.answered.length];
    for (const { pattern } of DELETIONS) {
        const run = await world.gb(['--admin', ...pattern.words], person);
        assert.deepEqual([run.status, codeOf(run.stdout)], [2, 'usage'], `gb --admin ${pattern.words.join(' ')}: ${run.stdout}${run.stderr}`);
    }
    assert.deepEqual([world.provider.authorizations.length - authorized, world.h.answered.length - answered], [0, 0], 'no session opened, no request made');
    const from = world.h.answered.length;
    const shell = await world.gb(['--admin'], { ...person, stdin: DELETIONS.map((d) => `${d.pattern.words.join(' ')}\n`).join('') });
    assert.deepEqual(reached(world, from), FRAME, 'the shell: nothing but its own exchange and logout');
    assert.deepEqual(shell.stdout.trim().split('\n').map(codeOf), DELETIONS.map(() => 'usage'), shell.stdout);
    assert.equal(shell.status, 2, 'the shell\'s status, its last line\'s');
    assert.deepEqual(await live(), { project: true, space: true, app: true }, 'what the manifest names, live');
    // The controls: each named on its line, one DELETE each between the session's exchange and its logout.
    for (const [args, route] of [
        [['apps', 'delete', appId], 'DELETE /v1/projects/{prj}/apps/{app}'],
        [['spaces', 'delete', '--space', spaceId], 'DELETE /v1/projects/{prj}/spaces/{space}'],
        [['projects', 'delete', '--project-id', projectId], 'DELETE /v1/projects/{prj}'],
    ] as const) {
        const before = world.h.answered.length;
        ok(await world.gb(['--admin', ...args], person), `gb --admin ${args.join(' ')}`);
        assert.deepEqual(reached(world, before), [FRAME[0], route, FRAME[1]], args.join(' '));
    }
    assert.deepEqual(await live(), { project: false, space: false, app: false }, 'the controls: each deleted');
});

/** The commands that take a thing away from a Space, each with a line that names all it takes but the Space, and whether it is the administration's. */
const IN_A_SPACE: ReadonlyArray<readonly [command: string, line: readonly string[], admin: boolean, route: string]> = [
    ['gb chat delete', ['chat', 'delete', `conv_${'0'.repeat(24)}`], false, 'DELETE /conversations/{id}'],
    ['gb chat delete --message <messageId>', ['chat', 'delete', `conv_${'0'.repeat(24)}`, '--message', '0'.repeat(32)], false, 'DELETE /conversations/{id}/messages/{id}'],
    ['gb chat forget', ['chat', 'forget', `conv_${'0'.repeat(24)}`, '0'.repeat(32), '--ids', '1'.repeat(32)], false, 'POST /conversations/{id}/messages/{id}/forget'],
    ['gb documents delete', ['documents', 'delete', `doc_${'0'.repeat(32)}`], true, 'DELETE /documents/{id}'],
];

/** What a line gives a command of the table under a manifest of `spaces`, null for no manifest, or the refusal it meets. */
function under(spaces: readonly string[] | undefined | null, command: string, args: readonly string[]): Record<string, unknown> | GenesysBrainError {
    const pattern = PATTERNS.find((p) => p.view.command === command)!;
    const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
    const ctx = { manifest: spaces === null ? null : { format: 'gb-manifest/1', project: projectIdOf('manifest'), ...(spaces === undefined ? {} : { spaces }) } } as unknown as Context;
    const parsed = parseFlags(args, flagsOf(operation, command.startsWith('gb chat delete') ? remove.flags : {}));
    try {
        const input = inputsOf(ctx, pattern, operation, parsed);
        spaceNamed(ctx, { pattern, operation, parsed });
        return input;
    } catch (error) {
        if (error instanceof GenesysBrainError) return error;
        throw error;
    }
}

// @lesson -- red with the Space left to the manifest's first (apps/cli/src/context.ts, spaceNamed; profile.ts, withManifest): each of the four
// took it with no word of it; or with the rule held to every command, `gb chat new` and `gb members remove` refused the first.
test('@lesson a line that takes a thing away from a Space and names none has the manifest\'s Space only where the manifest names one alone, once or twice; of several, a usage error that says how many and the flag; of none, the refusal of a missing input, with the flag; by either flag, the line\'s; every other command of a Space goes on taking the first, and no other deletion is asked for one', () => {
    const [first, second] = [spaceIdOf('first'), spaceIdOf('second')];
    const ofASpace = PATTERNS.filter((p) => (OPERATIONS[p.view.operationId as OperationId] as ClientOperation).path.includes('/{spaceId}/')).map((p) => p.view.command);
    const taking = IN_A_SPACE.map(([command]) => command);
    assert.deepEqual(taking.filter((command) => !ofASpace.includes(command)), [], 'each a command of the table');
    for (const [command, line] of IN_A_SPACE) {
        const args = line.slice(2);
        for (const alone of [[first], [first, first]]) assert.equal((under(alone, command, args) as Record<string, unknown>).spaceId, first, `${command}, the one Space`);
        const said = under([first, second, first], command, args) as GenesysBrainError;
        assert.deepEqual([said.code, said.detail], ['usage', `${command} names no Space, and this folder's manifest names 2: say which with --space <spaceId>`]);
        for (const none of [null, undefined, []]) {
            const missing = under(none, command, args) as GenesysBrainError;
            assert.deepEqual([missing.code, missing.action, missing.detail], ['invalid_request', 'fix_request', `${command} names no Space, and no manifest of this folder names one: say which with --space <spaceId>`]);
        }
        for (const flag of ['--space', '--space-id']) for (const spaces of [null, [first], [first, second]]) {
            assert.equal((under(spaces, command, [...args, flag, second]) as Record<string, unknown>).spaceId, second, `${command} ${flag}`);
        }
    }
    const others = ofASpace.filter((command) => !taking.includes(command));
    assert.ok(others.includes('gb chat new') && others.includes('gb members remove <subject>'), others.join(', '));
    for (const command of others) assert.equal((under([first, second], command, []) as Record<string, unknown>).spaceId, first, `${command}: the first`);
    // Of every command over an operation, the four alone are asked one: a project, an app, a key or a Space itself is deleted with none said.
    const askedOne = PATTERNS.filter((pattern) => {
        const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
        const ctx = { manifest: { format: 'gb-manifest/1', project: projectIdOf('manifest'), spaces: [first, second] } } as unknown as Context;
        try {
            spaceNamed(ctx, { pattern, operation, parsed: parseFlags([], flagsOf(operation, {})) });
            return false;
        } catch (error) {
            return (error as GenesysBrainError).code === 'usage';
        }
    });
    assert.deepEqual(askedOne.map((pattern) => pattern.view.command).sort(), [...taking].sort());
});

// @lesson -- red with the Space left to the manifest's first: `gb --admin documents delete` opened a session, asked the first Space and said
// `document_not_found`, and `gb chat delete` the same of a conversation that stands in the second, with no word of where either looked.
test('@lesson in a folder whose manifest names two Spaces, or none, each command that takes a thing away from a Space, its line naming none, is refused before any request, alone and in gb --admin\'s shell, no session opened for it; with --space it asks that Space alone, and a conversation of the second is deleted there; in a folder that names one, it asks that one', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId: first, person } = await personMakesWorkspace(world);
    const second = ok<{ spaceId: string }>(await world.gb(['--admin', 'spaces', 'create', 'TEST-second'], person), 'a second Space').spaceId;
    const conversation = ok<{ conversationId: string }>(await world.gb(['chat', 'new', '--space', second], person), 'a conversation of the second').conversationId;
    const lineOf = ([, words, admin]: (typeof IN_A_SPACE)[number]) => [...(admin ? ['--admin'] : []), ...words];
    /** What a line asks of the core, the Space it names by its place in the manifest, and the ids of what it takes away as one placeholder. */
    const asked = (from: number) => world.h.answered.slice(from).map((a) => `${a.method} ${(a.path ?? '').replace(`/v1/projects/${projectId}`, '')
        .replace(`/spaces/${first}`, 'first: ').replace(`/spaces/${second}`, 'second: ').replaceAll(/\/(?:conv_|doc_)?[a-f0-9]{24,32}(?=\/|$)/g, '/{id}')}`);
    /** Each command under a manifest of `spaces`, its line naming none: refused by `code`, its words `said`, alone and in the shell, nothing asked for it. */
    const refusedUnder = async (spaces: readonly string[], code: string, said: RegExp) => {
        ok(await world.gb(['init', '--project', projectId, ...spaces.flatMap((space) => ['--space', space]), '--force'], person), `the manifest of ${spaces.length}`);
        const [signedIn, answered] = [world.provider.authorizations.length, world.h.answered.length];
        for (const command of IN_A_SPACE) {
            const run = await world.gb(lineOf(command), person);
            assert.deepEqual([run.status, codeOf(run.stdout)], [2, code], `${command[0]}: ${run.stdout}${run.stderr}`);
            assert.match(run.stdout, said, command[0]);
        }
        assert.deepEqual([world.provider.authorizations.length - signedIn, world.h.answered.length - answered], [0, 0], `${spaces.length} Spaces: no session opened, no request made`);
        const shell = await world.gb(['--admin'], { ...person, stdin: IN_A_SPACE.map(([, words]) => `${words.join(' ')}\n`).join('') });
        assert.deepEqual(asked(answered), FRAME, `${spaces.length} Spaces: the shell asks nothing but its own exchange and logout`);
        assert.deepEqual(shell.stdout.trim().split('\n').map(codeOf), IN_A_SPACE.map(() => code), shell.stdout);
    };
    await refusedUnder([], 'invalid_request', /no manifest of this folder names one: say which with --space <spaceId>/);
    await refusedUnder([first, second], 'usage', /manifest names 2: say which with --space <spaceId>/);
    const at = (place: string, route: string) => route.replace(' ', ` ${place}: `);
    for (const [flag, space, place] of [['--space', second, 'second'], ['--space-id', first, 'first']] as const) {
        const from = world.h.answered.length;
        for (const command of IN_A_SPACE) await world.gb([...lineOf(command), flag, space], person);
        assert.deepEqual(asked(from).filter((a) => !FRAME.includes(a)), IN_A_SPACE.map(([, , , route]) => at(place, route)), `${flag}: the Space it names, alone`);
    }
    ok(await world.gb(['chat', 'delete', conversation, '--space', second], person), 'the conversation deleted where it stands');
    ok(await world.gb(['init', '--project', projectId, '--space', second, '--force'], person), 'the manifest of one');
    const from = world.h.answered.length;
    for (const command of IN_A_SPACE) await world.gb(lineOf(command), person);
    assert.deepEqual(asked(from).filter((a) => !FRAME.includes(a)), IN_A_SPACE.map(([, , , route]) => at('second', route)), 'the one Space the manifest names');
});
