// What a deletion of the CLI deletes is named on its own line: the parameter its operation's path ends with, by a flag or a bare word,
// never by the working folder's manifest, which names what the folder works in (apps/cli/src/context.ts, inputsOf). Every command of the
// view whose operation is a DELETE, with nothing named, is refused as a usage error before any request -- under `gb --admin` no session
// is opened, in its shell the line sends nothing of its own --, and the project, the Space and the app the manifest names stay live;
// named on the line, each is deleted, one DELETE. The containers -- a project, a Space -- still come from the manifest.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFlags } from '../../apps/cli/src/args.ts';
import { PATTERNS, flagsOf, inputsOf, type Context } from '../../apps/cli/src/context.ts';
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
