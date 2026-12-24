// How ./tools/up ends what it started, and what it says while it is on: its certificates' warning, each day of their last two weeks; told to
// stop at rest, as it starts, or while the server it asks says nothing; its stdout's reader gone; killed at rest, by a Ctrl-C its whole group
// hears, its keeper killed, or both. Each ends with nothing of it left but what the folder keeps, and with no signal but the one that ended it.
// On the NER's double and the judge's (testing/upWorld.ts). Needs a server: DATABASE_URL, or the pinned one (tools/db-up). TEST MATERIAL ONLY.
//
// @lesson -- red where a product left on says nothing of an end that comes near, says it more than once a day, or is kept from ending by it.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DOUBLES_STOPPED, ENDS_WITHIN_MS, KEPT, WAITS, alive, end, endedInTheirOrder, goneAt, keeperOf, under, upWorld, type Up, type UpWorld } from './testing/upWorld.ts';

const AT_REST = /^up: Ctrl-C ends all of it; the next run finds it$/m;

let world: UpWorld;
const closers: Array<() => void> = [];
before(async () => { world = await upWorld(); });
after(async () => {
    for (const close of closers) close();
    await world?.close();
});

/** Resolves once nothing listens on a port of the folder's, or at the bound: what it is then asked says which. */
const portsLetGo = async (): Promise<void> => {
    for (const until = Date.now() + ENDS_WITHIN_MS; (await world.listening()).length > 0 && Date.now() < until;) await new Promise((resolve) => { setTimeout(resolve, 20); });
};

/** A run at rest whose processes are given, ended whatever becomes of it. */
async function atRest(t: TestContext, given: Readonly<Record<string, string>> = {}): Promise<{ readonly run: Up; readonly its: readonly number[] }> {
    const run = world.turnedOn(t, { ...world.environment, ...given });
    await run.until(AT_REST);
    const its = under(run.pid);
    t.after(() => { for (const pid of its.filter(alive)) end(pid); });
    return { run, its };
}

test('on for the whole term of its certificates, a product says it once as it comes up, and warns of its end each day of the last two weeks, with the command that renews them, and no more past it', WAITS, async (t) => {
    const { run } = await atRest(t, { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(join(import.meta.dirname, 'testing', 'hoursPass.ts')).href}`.trim() });
    const warnings = () => run.text().match(/^up: WARNING: .+$/gm) ?? [];
    while (warnings().length < 14 && !t.signal.aborted) await new Promise((resolve) => { setTimeout(resolve, 20); });
    // The hours go on past the end, by this clock alone: the masker's own is the machine's, and it stops nothing here.
    await new Promise((resolve) => { setTimeout(resolve, 500); });
    process.kill(run.pid, 'SIGINT');
    await world.quiet(t, 'told to stop', run, 0, /^up: the database \S+ on \S+, made$/m);
    const [, until, renewal] = /^up: the masker's certificates hold until (.+ UTC), and the product stops then: before that day, stop it, with Ctrl-C, and run (.+)$/m.exec(run.text()) as unknown as [string, string, string];
    assert.deepEqual(warnings(), Array.from({ length: 14 }, () => `up: WARNING: the masker's certificates end on ${until}, within two weeks, and the product stops then: stop it, with Ctrl-C, run ${renewal}, and start it again`));
});

test('told to stop as it starts, on a port another holds by now, it draws another and ends; its stdout\'s reader gone, it ends and says so; the server it asks saying nothing, it waits for none of it', WAITS, async (t) => {
    const { folder, environment, turnedOn, quiet, kept } = world;
    const ports = () => JSON.parse(readFileSync(join(folder, 'ports.json'), 'utf8')) as Record<string, number>;
    const before = ports();
    const taken = createServer();
    await new Promise<void>((resolve) => { taken.listen(before.public, '127.0.0.1', resolve); });
    const starting = turnedOn(t, environment);
    await starting.until(/^up: the database /m);
    process.kill(starting.pid, 'SIGHUP');
    await starting.ended;
    await new Promise((resolve) => { taken.close(resolve); });
    await quiet(t, 'told to stop as it starts', starting, 0, /^up: the database /m);
    assert.deepEqual([ports().public === before.public, ports().edge === before.edge], [false, true]);
    // Its stdout's reader gone, and a run that was cut short as it wrote its ports.
    writeFileSync(join(folder, 'ports.json'), '{"public":');
    const gone = turnedOn(t, environment);
    gone.unread();
    await gone.ended;
    await quiet(t, 'its stdout\'s reader gone', gone, 1, /^up: its stdout's reader has gone$/m);
    // A server that takes the connection and says nothing: told to stop, it waits for none of it.
    const silent = createServer((socket) => { closers.push(() => { socket.destroy(); }); });
    await new Promise<void>((resolve) => { silent.listen(0, '127.0.0.1', resolve); });
    const asked = new Promise<void>((resolve) => { silent.once('connection', () => resolve()); });
    const waits = turnedOn(t, { ...environment, DATABASE_URL: `postgresql://postgres:TEST@127.0.0.1:${(silent.address() as { readonly port: number }).port}/postgres` });
    await asked;
    process.kill(waits.pid, 'SIGTERM');
    assert.deepEqual([(await waits.ended).code, waits.text(), kept()], [0, '', KEPT]);
    silent.close();
});

test('killed itself at rest, its keeper ends what it started as told, in their order, each saying so; by a terminal\'s Ctrl-C, which every process of its group hears, both runtimes its own, each ends after those that ask it', WAITS, async (t) => {
    const { listening, kept, sessionsGone, ownRuntimes } = world;
    const { run: killed, its: resting } = await atRest(t);
    process.kill(killed.pid, 'SIGKILL');
    assert.deepEqual(await killed.exited, { code: null, signal: 'SIGKILL' });
    assert.deepEqual([resting.length, await killed.remains(resting)], [5, { alive: [], open: false }], 'its keeper, the doubles, the masker, the API and the worker: none left, and no pipe held open');
    endedInTheirOrder(killed, [['doubles', DOUBLES_STOPPED]]);
    assert.deepEqual([await listening(), kept()], [[], KEPT], 'no port');
    await sessionsGone(t);
    // The runtimes leave a Ctrl-C to the command as the masker does: each ends after those that ask it, the runtimes after the masker, each
    // saying so, and nothing is left.
    const { run: ctrlC, its: group } = await atRest(t, ownRuntimes());
    for (const pid of [ctrlC.pid, ...group]) process.kill(pid, 'SIGINT');
    assert.deepEqual(await ctrlC.ended, { code: 0, signal: null }, ctrlC.text());
    endedInTheirOrder(ctrlC, [['ner', 'TEST the runtime ended'], ['judge', 'TEST the runtime ended'], ['doubles', DOUBLES_STOPPED]]);
    assert.deepEqual([group.length, group.filter(alive), await listening(), kept()], [9, [], [], KEPT]);
    await sessionsGone(t);
});

test('its keeper killed, or the command and its keeper at once, what it started ends by its signs of life, and nothing is left of it but its mark, which the next run finds stale and takes', WAITS, async (t) => {
    const { root, folder, environment, turnedOn, listening, kept, quiet, sessionsGone } = world;
    const { run: keeperKilled, its: orphans } = await atRest(t);
    process.kill(keeperOf(keeperKilled), 'SIGKILL');
    assert.equal((await keeperKilled.ended).code, 1);
    assert.match(keeperKilled.text(), /^up: the keeper ended: SIGKILL$/m);
    await goneAt(orphans, ENDS_WITHIN_MS);
    await portsLetGo();
    assert.deepEqual([orphans.length, orphans.filter(alive), await listening(), kept()], [5, [], [], [...KEPT, 'running']], 'its keeper, the doubles, the masker, the API and the worker: none left, no port');
    await sessionsGone(t);
    // No process of theirs left to read a line or end another: each ends by its sign of life all the same.
    const { run: bothKilled, its: theirs } = await atRest(t);
    for (const pid of [keeperOf(bothKilled), bothKilled.pid]) process.kill(pid, 'SIGKILL');
    await goneAt(theirs, ENDS_WITHIN_MS);
    await portsLetGo();
    assert.deepEqual([theirs.length, theirs.filter(alive), await listening(), kept()], [5, [], [], [...KEPT, 'running']], 'its keeper, the doubles, the masker, the API and the worker: none left, no port');
    await sessionsGone(t);
    // A run that takes the folder, then ends by itself.
    await quiet(t, 'the next', turnedOn(t, environment, [folder, '--settings', join(root, 'none')]), 1, /^up: \S+\/none cannot be read\n$/);
});
