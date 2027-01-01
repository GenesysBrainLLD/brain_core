// A refusal is the last thing said (docs/guide/cli-from-a-program.md): the last line of the stderr is what the person does next, whatever the
// command closes as it ends. `gb --admin` closes at its end a session that no keychain keeps, and says so, or that it could not; a shell
// closes it at its own, past every line it ran. Run as where a keychain keeps the session and as where none does -- by a stand-in of Linux's
// tool, or with none of it on the PATH, whatever this machine has (testing/secretTool.ts) --, by the CLI as a process of its own.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PROBLEMS } from '../../packages/surface/src/problems.ts';
import { loopbackFront, profileThrough, type Front } from './testing/front.ts';
import { ok, personMakesWorkspace } from './testing/person.ts';
import { secretTool } from './testing/secretTool.ts';
import { clientsWorld, type CliRun, type ClientsWorld } from './testing/world.ts';

const CLOSED = "gb: the administrator's session is closed";

type Said = { readonly code: string; readonly nextStep: string };

/** The refusal a run ended with, its next step the very last line of the stderr; and the lines before it. */
function lastSaid(run: CliRun, what: string): { readonly refusal: Said; readonly before: readonly string[] } {
    const refusal = JSON.parse(run.stdout.trimEnd().split('\n').at(-1)!) as Said;
    const lines = run.stderr.trimEnd().split('\n');
    assert.equal(lines.at(-1), `gb: next step: ${refusal.nextStep}`, `${what}: ${run.stderr}`);
    return { refusal, before: lines.slice(0, -1) };
}

type Kept = { readonly world: ClientsWorld; readonly projectId: string; readonly front: Front; readonly systems: ReadonlyArray<readonly [string, readonly string[], Readonly<Record<string, string>>, boolean]> };

/** A person's workspace, a profile through a front of the suite's, and the systems a command runs on: each its flags, its environment, and whether the session is kept past the command. */
async function onEachSystem(t: TestContext): Promise<Kept> {
    const world = await clientsWorld(t, { double: { names: [{ surface: 'Quarrowdesk', category: 'organization' }] } });
    const { projectId } = await personMakesWorkspace(world);
    const front = await loopbackFront(t, world.connect);
    ok(await world.gb(profileThrough(world, 'front', front.url)), 'gb profile add front');
    const tool = secretTool(t);
    const none = join(world.home, 'no-tool');
    mkdirSync(none);
    return {
        world, projectId, front,
        systems: [['a keychain that keeps it', [], tool.env, true], ['--no-keep', ['--no-keep'], tool.env, false], ['no keychain tool', [], { ...tool.env, PATH: none }, false]],
    };
}

const MISSING = ['apps', 'get', '--app', `app_${'a'.repeat(24)}`];
const TYPE = ['types', 'declare', 'support_ticket', '--description', 'A ticket of the Quarrowdesk.', '--unit-key', 'ticket', '--subject', 'ticket', '--succession', 'state',
    '--fields', JSON.stringify([{ name: 'ticket', type: 'string', description: 'Its number.', required: true }])];

// @lesson -- red with a refusal printed where its call is refused (apps/cli/src/main.ts, runOperation), before the session its command opened is
// closed: whoever reads the last line reads how the logout went, and not what to do of what they asked. Seen where no keychain keeps it, as on a
// server; a Mac's, which does, hides it.
test('@lesson under gb --admin the last line is the refusal\'s next step, whether a keychain keeps the session or the command closes it, before that line; the words a type is refused for, the flags of a write perhaps made, its exit status as ever', async (t) => {
    const { world, projectId, front, systems } = await onEachSystem(t);
    for (const [system, flags, env, keeps] of systems) {
        const run = (args: readonly string[], stdin?: string) => world.gb(['--profile', 'front', '--admin', ...flags, '--no-retry', ...args], { env, ...(stdin === undefined ? {} : { stdin }) });
        const closed = (before: readonly string[]) => before.filter((line) => line === CLOSED).length;
        const missing = await run([...MISSING, '--project', projectId]);
        const { refusal, before } = lastSaid(missing, `${system}: an app that is not there`);
        assert.deepEqual([missing.status, refusal.code, refusal.nextStep, closed(before)], [5, 'app_not_found', PROBLEMS.app_not_found.nextStep, keeps ? 0 : 1], system);
        // What the line sent is still there to be told, once its session is closed.
        const declared = await run([...TYPE, '--project', projectId]);
        const words = lastSaid(declared, `${system}: a type refused for a word`);
        assert.deepEqual([declared.status, words.refusal.code, closed(words.before)], [2, 'type_holds_data', keeps ? 0 : 1], system);
        assert.ok(words.before.some((line) => line.endsWith('read as an organization\'s name: "Quarrowdesk"')), declared.stderr);
        front.arm((method, path) => method === 'POST' && path.endsWith('/spaces'), { drop: true });
        const lost = await run(['spaces', 'create', 'second', '--project', projectId]);
        const write = lastSaid(lost, `${system}: a write with no answer`);
        assert.deepEqual([lost.status, write.refusal.code, closed(write.before)], [7, 'transport_failed', keeps ? 0 : 1], system);
        assert.match(write.refusal.nextStep, /give the same line again soon with --idempotency-key [0-9a-f-]{36}, and it is the same write; much later, look first at what is there\.$/u, system);
    }
});

// @lesson -- red with the same: where the logout fails, or a signal comes as it waits, the last line said how the session ends, twice over, and the
// command's own refusal was above it.
test('@lesson where the logout of a command\'s own session fails, or a signal comes as it waits, that is said before the refusal, whose next step is the last line still; the exit status the refusal\'s, or the signal\'s', async (t) => {
    const { world, projectId, front, systems } = await onEachSystem(t);
    const isLogout = (method: string, path: string) => method === 'DELETE' && path.endsWith('/sessions/current');
    for (const [system, flags, env, keeps] of systems.filter(([, , , kept]) => !kept)) {
        assert.ok(!keeps);
        const line = ['--profile', 'front', '--admin', ...flags, ...MISSING, '--project', projectId];
        front.arm(isLogout, { rewrite: () => ({ status: 502, type: 'text/html', body: 'TEST bad gateway' }) });
        const failed = await world.gb(['--no-retry', ...line], { env });
        const close = lastSaid(failed, `${system}: the logout failed`);
        assert.deepEqual([failed.status, close.refusal.code, close.before.filter((said) => said.startsWith("gb: the administrator's session did not close: ")).length], [5, 'app_not_found', 1], failed.stderr);
        const cut = world.start(['--no-retry', ...line], { env });
        front.arm(isLogout, { before: () => { cut.child.kill('SIGINT'); }, drop: true });
        cut.child.stdin!.end();
        const signalled = await cut.done;
        const after = lastSaid(signalled, `${system}: a signal as the logout waits`);
        assert.deepEqual([signalled.status, after.refusal.code], [130, 'app_not_found'], signalled.stderr);
    }
});

// @lesson -- red with a shell's refusals held to its end, or said after its session closed: of two lines refused the first one's step stands
// before the second's, each at the end of its own line, and the session closes once, past them all.
test('@lesson in the administrator\'s shell each line\'s refusal ends that line, its next step before anything the next one says; the session, where no keychain keeps it, closes once at the shell\'s end; the exit status the last line\'s', async (t) => {
    const { world, projectId, systems } = await onEachSystem(t);
    for (const [system, flags, env, keeps] of systems) {
        const shell = await world.gb(['--admin', ...flags], { env, stdin: `${[...MISSING, '--project', projectId].join(' ')}\nkeys list --nothing\napps list --project ${projectId}\n${[...MISSING, '--project', projectId].join(' ')}\n` });
        const [missing, unknown, listed, again] = shell.stdout.trimEnd().split('\n').map((line) => JSON.parse(line) as Said & { readonly data?: unknown });
        assert.deepEqual([shell.status, missing!.code, unknown!.code, Array.isArray(listed!.data), again!.code], [5, 'app_not_found', 'usage', true, 'app_not_found'], `${system}: ${shell.stdout}${shell.stderr}`);
        const lines = shell.stderr.trimEnd().split('\n').filter((line) => /^gb: (?:[a-z_]+: |next step: |the administrator's session is closed$)/u.test(line) && !line.startsWith('gb: issue: '));
        assert.deepEqual(lines.map((line) => line.split(': ')[1]), ['app_not_found', 'next step', 'usage', 'next step', 'app_not_found', 'next step', ...(keeps ? [] : ["the administrator's session is closed"])], `${system}: ${shell.stderr}`);
        assert.deepEqual(lines.filter((line) => line.startsWith('gb: next step: ')).map((line) => line.slice('gb: next step: '.length)), [missing!.nextStep, unknown!.nextStep, again!.nextStep], system);
    }
});
