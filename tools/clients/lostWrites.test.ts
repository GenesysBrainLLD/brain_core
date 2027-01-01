// A write the core made and whose answer never came (testing/cuttingFront.ts), on the real core: what its refusal holds, its Idempotency-Key
// and its ids, given by the caller or made by the call, makes it the same write again -- by the TypeScript SDK, each operation that takes a key,
// and by `gb`, which says the flags that do. The rows are counted: the same write again adds none. The Python SDK is held to the same refusals
// by the common vectors (tools/clients/vectors.ts, SENT_UNDER). An API key's line is another request each time it is given: what `gb` says of
// one whose answer was lost is run as it is printed.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { CLIENT_STEPS, GenesysBrainError, OPERATIONS, Secret, type OperationId, type WriteSent } from '../../packages/sdk/src/index.ts';
import { afterCall } from '../../packages/sdk/src/client.ts';
import { PROBLEMS } from '../../packages/surface/src/problems.ts';
import { cuttingFront, type CuttingFront } from './testing/cuttingFront.ts';
import { keptWorld, type Kept } from './testing/keptSession.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { PERSON, clientsWorld, type CliRun, type ClientsWorld } from './testing/world.ts';

/** The rows of each of the core's tables but the sessions', which a sign-in writes: what a second write would add to. */
async function rowsOf(world: ClientsWorld): Promise<Record<string, number>> {
    const tables = await world.h.scratch.sql<Array<{ name: string }>>`SELECT tablename AS name FROM pg_catalog.pg_tables WHERE schemaname = 'core' AND tablename NOT LIKE '%session%' ORDER BY 1`;
    const counted = await Promise.all(tables.map(async ({ name }) => {
        const [row] = await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.${world.h.scratch.sql(name)}`;
        return [name, row!.n] as const;
    }));
    return Object.fromEntries(counted);
}

/** Identities of a project, as its registry holds one: what links, vetoes and unmerges name. */
const [A, B, C] = ['0a0a0a0a0a0a0a0a', '0b0b0b0b0b0b0b0b', '0c0c0c0c0c0c0c0c'];

// @lesson -- red with the key and the ids a call minted left off its refusal (packages/sdk/src/client.ts, sentUnder), or its zone: nobody holds
// what makes the write the same, and made again it is a second one, or refused as another under the key.
test('@lesson each write that takes a key, its answer lost once the core made it, is refused transport_failed with what it was sent under, and made again with that is the first, answered as such, not a row more: by the SDK, whether the call minted it or its caller gave it', async (t) => {
    const world = await clientsWorld(t);
    const front = await cuttingFront(world.connect);
    t.after(() => front.close());
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const over = { connect: front.url, retries: 0 };
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' }, over);
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-agent', kind: 'agent' }) as { readonly appId: string };
    const agentKey = await generateClientKey();
    const issued = await admin.createKey({ projectId, appId, spaces: [spaceId], operations: ['ingest', 'search'], clientKey: agentKey }) as unknown as { readonly apiKey: Secret };
    const agent = world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey: agentKey }, over);
    const person = await world.h.signIn(PERSON);
    const data = world.sdk({ kind: 'session', bearer: person.bearer, clientKey: person.key }, over);
    const { conversationId } = await data.createConversation({ projectId, spaceId });
    for (const id of [A, B, C]) await world.h.scratch.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${projectId}, ${id}, 'name', 'PERSON', ${id.repeat(4)})`;
    const writes: ReadonlyArray<readonly [OperationId, typeof admin, Readonly<Record<string, unknown>>]> = [
        ['createProject', admin, { name: 'TEST-second' }], ['createSpace', admin, { projectId, name: 'second' }], ['createApp', admin, { projectId, name: 'TEST-second', kind: 'agent' }],
        ['createKey', admin, { projectId, appId, spaces: [spaceId], operations: ['ingest'], clientKey: await generateClientKey() }], ['createEndUser', agent, { projectId }],
        ['createConversation', data, { projectId, spaceId }], ['ingestMemory', agent, { projectId, spaceId, content: 'TEST: the depot moved.' }],
        ['sendMessage', data, { projectId, spaceId, conversationId, text: 'TEST: the depot moved.', want: 'rows' }],
        ['linkIdentities', admin, { projectId, identity: A, other: B }], ['vetoIdentities', admin, { projectId, identity: A, other: C }],
        ['unmergeIdentities', admin, { projectId, members: [B], generation: 2 }], ['removeUnmerge', admin, { projectId, unmerge: 3, generation: 3 }],
        // The same ids given by the caller: carried as they were given.
        ['ingestMemory', agent, { projectId, spaceId, content: 'TEST: the depot moved again.', idempotencyKey: globalThis.crypto.randomUUID(), memoryId: '0123456789abcdef0123456789abcdef', zone: 60 }],
    ];
    const asked = new Set<string>();
    for (const [operationId, client, input] of writes) {
        front.cuts = ({ method }) => method === 'POST';
        const lost = await client.call(operationId, input as never).then((value) => value as unknown, (error: unknown) => error);
        assert.ok(lost instanceof GenesysBrainError && lost.code === 'transport_failed' && lost.write !== null, `${operationId}: ${String(lost)}`);
        assert.match(front.lost.at(-1)!, / 20[0-2]$/u, `${operationId}: the core made it`);
        assert.ok(lost.nextStep!.endsWith(CLIENT_STEPS.written_under), lost.nextStep!);
        const minted = OPERATIONS[operationId].inputs.filter((one) => one.name === 'idempotencyKey' || one.name === 'zone' || (one.minted && one.in !== 'reply')).map(({ name }) => name);
        assert.deepEqual(Object.keys(lost.write).sort(), minted.sort(), `${operationId}: its key and what its client makes`);
        for (const name of Object.keys(lost.write) as Array<keyof WriteSent>) if (input[name] !== undefined) assert.equal(lost.write[name], input[name], `${operationId}: ${name}, as it was given`);
        const before = await rowsOf(world);
        front.cuts = () => false;
        await client.call(operationId, { ...input, ...lost.write } as never);
        assert.deepEqual(await rowsOf(world), before, `${operationId}: made again, not a row more`);
        asked.add(operationId);
    }
    // The control: the same input with nothing of its refusal's is another write.
    const before = await rowsOf(world);
    await agent.ingestMemory({ projectId, spaceId, content: 'TEST: the depot moved.' });
    assert.ok((await rowsOf(world)).ingest_jobs! > before.ingest_jobs!, 'a second write');
    const keyed = Object.values(OPERATIONS).filter((operation) => operation.idempotency === 'required').map((operation) => operation.operationId as string);
    // Those whose input is another person's or key's state are the proof's, and take their key the same way.
    assert.deepEqual(keyed.filter((id) => !asked.has(id)).sort(), ['adoptKey', 'confirmErasure', 'createClosingGrant']);
});

// @lesson -- red with the flags of a lost write left unsaid (apps/cli/src/main.ts, writtenBy), or said again where the line gives them: the line is
// given again as another write, or refused for a flag given twice.
test('@lesson `gb` says of a write whose answer was lost the flags that make the same line the same write, and holds their values in `write`; the line given again with them is the first write, not a row more', async (t) => {
    const world = await clientsWorld(t);
    const { agent, projectId } = await personMakesAgent(world, { operations: ['ingest', 'search', 'chat'] });
    const front = await cuttingFront(world.connect);
    t.after(() => front.close());
    const profile = world.profileArgs();
    ok(await world.gb([...profile.map((word) => (word === world.connect ? front.url : word)), '--force']), 'the profile, through the front');
    const conversation = ok<{ conversationId: string }>(await world.gb(['chat', 'new'], agent), 'gb chat new').conversationId;
    const given = globalThis.crypto.randomUUID();
    const stdin = 'TEST: the depot moved.';
    const cases: ReadonlyArray<readonly [string[], Parameters<ClientsWorld['gb']>[1], readonly string[]]> = [
        [['memories', 'ingest', '--content', stdin], agent, ['idempotency-key', 'memory-id', 'zone']], [['memories', 'ingest', '--file', '-', '--idempotency-key', given, '--zone', '60'], { ...agent, stdin }, ['memory-id']],
        [['chat', 'send', conversation, '--want', 'rows', '--file', '-'], { ...agent, stdin }, ['idempotency-key', 'message', 'zone']], [['chat', 'new'], agent, ['idempotency-key']],
        [['--admin', 'spaces', 'create', 'second', '--project', projectId], {}, ['idempotency-key']],
    ];
    for (const [line, options, flags] of cases) {
        front.cuts = ({ method, path }) => method === 'POST' && !path.endsWith('/sessions');
        const run = await world.gb(['--no-retry', ...line], options);
        const problem = JSON.parse(run.stdout) as { readonly code: string; readonly nextStep: string; readonly write: Record<string, unknown> };
        assert.deepEqual([run.status, problem.code], [7, 'transport_failed'], `${line.join(' ')}: ${run.stdout}${run.stderr}`);
        const again = /The write may have been made: give the same line again soon with (--.*), and it is the same write; much later, look first at what is there\.$/u.exec(problem.nextStep)?.[1] ?? '';
        assert.deepEqual([...again.matchAll(/--([a-z-]+)/gu)].map((found) => found[1]), flags, `${line.join(' ')}: ${problem.nextStep}`);
        for (const value of again.split(' ').filter((word) => !word.startsWith('--'))) assert.ok(Object.values(problem.write).map(String).includes(value), `${value}: in write`);
        assert.ok(run.stderr.includes(`gb: next step: ${problem.nextStep}`), run.stderr);
        const before = await rowsOf(world);
        front.cuts = () => false;
        ok(await world.gb([...line, ...again.split(' ')], options), `${line.join(' ')} ${again}`);
        assert.deepEqual(await rowsOf(world), before, `${line.join(' ')}: not a row more`);
    }
});

/** The profile of the world's with every request through the front. */
const through = async (world: ClientsWorld, gb: ClientsWorld['gb'], front: CuttingFront) =>
    ok(await gb([...world.profileArgs().map((word) => (word === world.connect ? front.url : word)), '--force']), 'the profile, through the front');

type Key = {
    readonly keyId: string; readonly appId: string; readonly name?: string; readonly spaces: readonly string[]; readonly readSpaces: readonly string[]; readonly operations: readonly string[];
    readonly clear: string; readonly readClear: string; readonly clientKeyThumbprint: string; readonly expiresAt: string;
};
/** What a key may do, by every member that says it. */
const scopeOf = ({ appId, name, spaces, readSpaces, operations, clear, readClear }: Key) => ({ appId, name, spaces, readSpaces, operations, clear, readClear });

/** The words of a line as a shell gives them to the program it names. */
const asAShell = (line: string): string[] => spawnSync('/bin/sh', ['-c', `printf '%s\\0' ${line}`], { encoding: 'utf8' }).stdout.split('\0').slice(0, -1);

/** What is said where no write was sent, or a dry run's answer was lost: nothing was made. */
const UNMADE = `Ask a read again once the core is reachable. ${CLIENT_STEPS.not_written}`;

/** The step of a key whose answer was lost: one alone, in the place of the core's; the line that lists the keys, the thumbprint to look for, and the line that ends the one that has it, edited as the step says. */
function keyStep(run: CliRun, what: string, made: 'key' | 'adoption' = 'key'): { readonly list: string[]; readonly thumbprint: string; readonly ends: (key: Key) => string[]; readonly said: string } {
    const problem = JSON.parse(run.stdout) as { readonly nextStep: string; readonly write?: unknown };
    assert.equal(problem.write, undefined, `${what}: no key of the request in \`write\`, which the same line would not be`);
    const said = /^The (key|adoption) may have been made, and (?:its|the new key's) secret went with the answer\. Wait a minute, then look for it: gb (.+?) shows each key's clientKeyThumbprint, and this one's is ([A-Za-z0-9_-]{43})\. Where a key has it, this ends that key and stores another in its place, its keyId in the place of <keyId>(, its read Spaces as the list shows them)?: gb (.+)\. Where none has it, the \1 was not made: give the line again\. Where you cannot tell, as where the list is refused, stop there\.$/u.exec(problem.nextStep);
    assert.ok(said !== null && said[1] === made, `${what}: ${problem.nextStep}`);
    return { said: problem.nextStep, list: asAShell(said[2]!), thumbprint: said[3]!, ends: (key) => asAShell(said[5]!.replace('<keyId>', key.keyId)).map((word, i, words) => (said[4] !== undefined && words[i - 1] === '--read-spaces' ? key.readSpaces.join(',') : word)) };
}

// @lesson -- red with a key's line said to be the same write again (apps/cli/src/commands/keys.ts, lostKey): each run makes its client key anew, so
// that the line is another request under the first one's key, refused, while a key nobody can use lives on. Red too with the core's own step said
// before it, which has that line given again; with the key looked for by its being new, where an app's other key was made at the same time; and
// with the line that ends it short of what the command asked, a read Space or a level, which the core refuses as another scope, or of the end of a
// key adopted, which a rotation puts ninety days from then. And with the same said of a key that the core refused, which was not made: whoever
// reads it looks for what is not there.
test('@lesson `gb` says of a key whose making had no answer one step: to look for it by its thumbprint, and the line that ends it, each run as printed -- of every permission it was asked with, issued, rotated or adopted, its answer lost or its deadline passed --; where none has it, the line given again makes one; of a dry run, that it makes none', async (t) => {
    const { world, gb, admin, projectId } = await keptWorld(t);
    const { data: [{ spaceId }] } = ok<{ data: [{ spaceId: string }] }>(await admin(['spaces', 'list']), 'gb spaces list');
    const { data: [{ appId }] } = ok<{ data: [{ appId: string }] }>(await admin(['apps', 'list']), 'gb apps list');
    const { spaceId: reads } = ok<{ spaceId: string }>(await admin(['spaces', 'create', 'reads']), 'a second Space');
    const colleague = await world.h.signIn('colleague', { use: 'admin' });
    const person = await world.h.signIn(PERSON, { use: 'admin' });
    await world.sdk({ kind: 'session', bearer: person.bearer, clientKey: person.key, use: 'admin' }).addAdministrator({ projectId, subject: 'colleague' });
    // A colleague's, with an end that no rotation gives by itself, and a Space it reads deleted since.
    const { spaceId: gone } = ok<{ spaceId: string }>(await admin(['spaces', 'create', 'gone']), 'a third Space');
    const soon = new Date(world.h.clock.now() + 7 * 86_400_000).toISOString();
    const theirs = await world.sdk({ kind: 'session', bearer: colleague.bearer, clientKey: colleague.key, use: 'admin' })
        .createKey({ projectId, appId, spaces: [spaceId], readSpaces: [reads, gone], readClear: 'on_request', operations: ['ingest', 'search'], expiresAt: soon, clientKey: await generateClientKey() }) as { readonly keyId: string };
    ok(await admin(['spaces', 'delete', '--space', gone]), 'that Space deleted');
    const held = ok<Key>(await admin(['keys', 'create', '--app', appId, '--spaces', spaceId, '--operations', 'ingest']), 'a key in the keychain');
    const front = await cuttingFront(world.connect);
    t.after(() => front.close());
    await through(world, gb, front);
    const file = (name: string) => join(world.home, `${name} key.env`);
    const keyed = ({ method, path }: { readonly method: string; readonly path: string }) => method === 'POST' && /\/(?:keys|adoptions)$/u.test(path);
    const create = ['keys', 'create', '--app', appId, '--spaces', spaceId, '--operations', 'ingest'];
    const ends = new Date(world.h.clock.now() + 40 * 86_400_000).toISOString();
    const cases: ReadonlyArray<readonly [what: string, flags: readonly string[], line: readonly string[], cut: true | 'deadline_exceeded', global: readonly string[]]> = [
        ['issued', [], [...create, '--out', file('issued')], true, []],
        ['its deadline passed', [], [...create, '--clear', 'forbidden', '--out', file('late')], 'deadline_exceeded', []],
        ['of every permission', ['--no-keep', '--allow-working-tree'], ['keys', 'create', '--app', appId, '--spaces', spaceId, '--read-spaces', reads, '--read-clear', 'on_request', '--operations', 'ingest,search', '--name', "TEST the boat's own",
            '--expires-at', ends, '--out', file('whole')], true, ['--allow-working-tree', '--no-keep']],
        // The key the keychain holds still lives for its overlap, and the item takes no other until it ends: the line names a new file.
        ['rotated with an overlap', [], [...create, '--replaces', held.keyId, '--overlap', '1h'], true, []],
        ['adopted', [], ['keys', 'adopt', theirs.keyId, '--out', file('adopted')], 'deadline_exceeded', []],
    ];
    for (const [what, flags, line, cut, kept] of cases) {
        front.cuts = (request) => keyed(request) && cut;
        const lost = await gb(['--admin', ...flags, '--no-retry', ...line]);
        front.cuts = () => false;
        assert.equal(lost.status, 7, `${what}: ${lost.stdout}${lost.stderr}`);
        const { list, thumbprint, ends: ending, said } = keyStep(lost, what, what === 'adopted' ? 'adoption' : 'key');
        assert.ok(!said.includes('Idempotency-Key'), `${what}: ${said}`);
        assert.deepEqual(list, ['--profile', 'default', ...kept, '--admin', 'keys', 'list', '--project', projectId, '--all'], what);
        const found = ok<{ data: readonly Key[] }>(await gb(list), `${what}: the list it says`).data.filter((key) => key.clientKeyThumbprint === thumbprint);
        assert.equal(found.length, 1, `${what}: the key the core made, by its thumbprint`);
        const made = found[0]!;
        const words = ending(made);
        const heir = ok<Key & { stored: { kind: string; location: string } }>(await gb(words), `${what}: ${words.join(' ')}`);
        assert.deepEqual(scopeOf(heir), scopeOf(made), `${what}: another with all it may do`);
        if (what === 'of every permission') assert.deepEqual([made.expiresAt, heir.expiresAt, heir.name], [ends, ends, "TEST the boat's own"], what);
        if (what === 'adopted') assert.deepEqual([made.readSpaces, made.expiresAt, heir.expiresAt], [[reads], soon, soon], what);
        const after = ok<{ data: readonly Key[] }>(await gb(list), 'gb keys list').data.find((key) => key.keyId === made.keyId)!;
        assert.ok(Date.parse(after.expiresAt) <= world.h.clock.now(), `${what}: the key nobody holds ended`);
        assert.ok(heir.stored.kind === 'file-0600' && existsSync(heir.stored.location), what);
        ok(await gb(['memories', 'ingest', '--project', projectId, '--space', spaceId, '--content', `TEST: ${what}.`], { env: { GB_CREDENTIALS: heir.stored.location } }), `${what}: its heir writes`);
    }
    // No key the core made: none has the thumbprint, and the line given again makes one.
    front.meets = (request) => (keyed(request) ? 'deadline_exceeded' : null);
    const line = ['--admin', '--no-retry', ...create, '--out', file('none')];
    const none = keyStep(await gb(line), 'none made');
    front.meets = () => null;
    assert.ok(ok<{ data: readonly Key[] }>(await gb(none.list), 'the list it says').data.every((key) => key.clientKeyThumbprint !== none.thumbprint));
    ok(await gb(line), 'the line given again');
    front.cuts = keyed;
    const dry = JSON.parse((await gb(['--admin', '--no-retry', ...create, '--dry-run', '--out', file('dry')])).stdout) as { readonly nextStep: string };
    assert.equal(dry.nextStep, UNMADE);
    // One the core refused was not made: its refusal's own step, and no key to look for.
    front.cuts = () => false;
    const refused = JSON.parse((await gb(['--admin', 'keys', 'create', '--app', `app_${'a'.repeat(24)}`, '--spaces', spaceId, '--operations', 'ingest', '--out', file('refused')])).stdout) as { readonly code: string; readonly nextStep: string };
    assert.deepEqual([refused.code, refused.nextStep], ['app_not_found', PROBLEMS.app_not_found.nextStep]);
    // Nor was one that waits for a read of another that had no answer: the old key's, of an adoption, or the one the keychain holds.
    front.cuts = ({ method, path }) => method === 'GET' && /\/keys\/key_[0-9a-f]+$/u.test(path);
    for (const waits of [['keys', 'adopt', held.keyId, '--out', file('unread')], create]) {
        const unread = JSON.parse((await gb(['--admin', '--no-retry', ...waits])).stdout) as { readonly code: string; readonly nextStep: string };
        assert.deepEqual([unread.code, unread.nextStep], ['transport_failed', UNMADE], waits.join(' '));
    }
});

/** What befalls a write's command once its first answer is lost and its next try finds the kept session ended: how many answers more are lost, none unless it is said, and what the front meets then. */
type Then = { readonly loses?: number; readonly meets: (request: { readonly method: string; readonly path: string }, stop: () => void) => ReturnType<CuttingFront['meets']> };

/** A write under `gb --admin` whose first answer is lost and whose next try finds the kept session ended, and what ends the command `then`. */
async function endedAfterItsLoss({ world, tool, gb }: Kept, line: readonly string[], isWrite: (request: { readonly method: string; readonly path: string }) => boolean, { loses = 0, meets }: Then): Promise<CliRun> {
    const front = await cuttingFront(world.connect);
    await through(world, gb, front);
    ok(await gb(['--admin', 'projects', 'list']), 'the session kept');
    const run = world.start(['--admin', ...line], { env: tool.env });
    let sent = 0;
    front.cuts = (request) => isWrite(request) && (sent === 1 || (sent > 2 && sent <= 2 + loses));
    front.meets = (request) => {
        if (isWrite(request)) sent += 1;
        if (isWrite(request) && sent === 2) return 'unauthorized';
        return sent < 2 || (isWrite(request) && sent <= 2 + loses) ? null : meets(request, () => { run.child.kill('SIGINT'); });
    };
    run.child.stdin!.end();
    const ended = await run.done;
    await front.close();
    ok(await gb([...world.profileArgs(), '--force']), 'the profile, past no front');
    return ended;
}

// @lesson -- red with the refusal of the sign-in, or of the call made again after it, said as it came (apps/cli/src/againClient.ts): a try before had
// made the thing, and the person was told neither that it may be there nor the key that makes the line that same creation. Red too with the same
// words said twice, of a call whose own answer was lost again; and with a deletion, whose refusal holds no key, taken for one that made nothing.
test('@lesson a creation whose answer was lost, and whose next try finds the kept session ended, is said to be perhaps made, under its key, once, whatever ends the command then -- the sign-in the core does not answer, or a signal stops, or the call refused once signed in, its answer lost again before or not --; the line given again with it is that one; of a deletion, which takes no key, that it may be made', async (t) => {
    const kept = await keptWorld(t);
    const { admin, projectId } = kept;
    const apps = async () => ok<{ data: Array<{ appId: string; name: string }> }>(await admin(['apps', 'list', '--project', projectId]), 'gb apps list').data;
    const creates = ({ method, path }: { readonly method: string; readonly path: string }) => method === 'POST' && path.endsWith('/apps');
    const cases: ReadonlyArray<readonly [what: string, then: Then, status: number, code: string]> = [
        ['the sign-in does not go through', { meets: ({ path }) => (path.endsWith('/sessions') ? 'unavailable' : null) }, 7, 'unavailable'],
        ['a signal stops the sign-in', { meets: async ({ path }, stop) => { if (!path.endsWith('/sessions')) return null; stop(); await new Promise((resolve) => { setTimeout(resolve, 1_000); }); return 'unavailable'; } }, 130, 'restart_login'],
        ['a signal stops the call made again', { meets: async ({ path }, stop) => { if (!path.endsWith('/apps')) return null; stop(); await new Promise((resolve) => { setTimeout(resolve, 1_000); }); return 'unavailable'; } }, 130, 'internal'],
        ['refused once signed in', { meets: ({ path }) => (path.endsWith('/apps') ? 'invalid_request' : null) }, 2, 'invalid_request'],
        ['its answer lost again once signed in, then refused', { loses: 1, meets: ({ path }) => (path.endsWith('/apps') ? 'invalid_request' : null) }, 2, 'invalid_request'],
    ];
    for (const [what, then, status, code] of cases) {
        const line = ['apps', 'create', `TEST ${what}`, '--kind', 'agent', '--project', projectId];
        const run = await endedAfterItsLoss(kept, line, creates, then);
        const problem = JSON.parse(run.stdout) as { readonly code: string; readonly nextStep: string; readonly write?: { readonly idempotencyKey?: string } };
        assert.deepEqual([run.status, problem.code, problem.nextStep.split('may have been made').length - 1], [status, code, 1], `${what}: ${run.stdout}${run.stderr}`);
        const again = `--idempotency-key ${String(problem.write?.idempotencyKey)}`;
        assert.ok(problem.nextStep.includes(`${again}, and it is the same write`), `${what}: ${problem.nextStep}`);
        const named = async () => (await apps()).filter(({ name }) => name === `TEST ${what}`).length;
        assert.equal(await named(), 1, `${what}: the first try made it`);
        ok(await admin([...line, ...again.split(' ')]), `${what}: the line given again with its key`);
        assert.equal(await named(), 1, `${what}: the same one`);
    }
    const [app] = await apps();
    const gone = await endedAfterItsLoss(kept, ['apps', 'delete', app!.appId, '--project', projectId], ({ method, path }) => method === 'DELETE' && path.endsWith(app!.appId), cases[0]![1]);
    const problem = JSON.parse(gone.stdout) as { readonly code: string; readonly nextStep: string; readonly write?: unknown };
    assert.deepEqual([gone.status, problem.code, problem.write], [7, 'unavailable', undefined], gone.stdout);
    assert.ok(problem.nextStep.endsWith(CLIENT_STEPS.perhaps_written), problem.nextStep);
    assert.ok((await apps()).every(({ appId }) => appId !== app!.appId), 'the first try deleted it');
});

// @lesson -- red with what an earlier call left said of a refusal that says it already (packages/sdk/src/client.ts, afterCall): its step said twice.
test('@lesson a refusal that says of its own write that it may have been made is the same after an earlier call that left it so; one that does not, says it after its own step, with what the earlier was sent under', () => {
    const refusal = (nextStep: string, write: WriteSent | null) => new GenesysBrainError({ code: 'invalid_request', action: 'fix_request', retryable: false, title: 'TEST', status: 400, nextStep, write });
    const sent = { idempotencyKey: '7b0d9a52-6c1e-4f0b-9d3a-5e2f8c4b1a60' };
    const open = refusal(`TEST. ${CLIENT_STEPS.written_under}`, sent);
    assert.equal(afterCall(open, open), open);
    const said = afterCall(refusal('TEST.', null), open);
    assert.deepEqual([said.nextStep, said.write, said.status], [`TEST. ${CLIENT_STEPS.written_under}`, sent, 400]);
});
