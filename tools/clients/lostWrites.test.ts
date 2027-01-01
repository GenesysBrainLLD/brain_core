// A write the core made and whose answer never came (testing/cuttingFront.ts), on the real core: what its refusal holds, its Idempotency-Key
// and its ids, given by the caller or made by the call, makes it the same write again -- by the TypeScript SDK, each operation that takes a key,
// and by `gb`, which says the flags that do. The rows are counted: the same write again adds none. The Python SDK is held to the same refusals
// by the common vectors (tools/clients/vectors.ts, SENT_UNDER).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { CLIENT_STEPS, GenesysBrainError, OPERATIONS, Secret, type OperationId, type WriteSent } from '../../packages/sdk/src/index.ts';
import { cuttingFront } from './testing/cuttingFront.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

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
        const again = /The write may have been made: give the same line again with (--.*), and it is the same write\.$/u.exec(problem.nextStep)?.[1] ?? '';
        assert.deepEqual([...again.matchAll(/--([a-z-]+)/gu)].map((found) => found[1]), flags, `${line.join(' ')}: ${problem.nextStep}`);
        for (const value of again.split(' ').filter((word) => !word.startsWith('--'))) assert.ok(Object.values(problem.write).map(String).includes(value), `${value}: in write`);
        assert.ok(run.stderr.includes(`gb: next step: ${problem.nextStep}`), run.stderr);
        const before = await rowsOf(world);
        front.cuts = () => false;
        ok(await world.gb([...line, ...again.split(' ')], options), `${line.join(' ')} ${again}`);
        assert.deepEqual(await rowsOf(world), before, `${line.join(' ')}: not a row more`);
    }
});

// @lesson -- red with a key's line said to be the same write again (apps/cli/src/commands/keys.ts, SECRET_LOST): each run makes its client key anew, so
// that the line is another request under the first one's key, refused, while a key nobody can use lives on.
test('@lesson `gb` says of a key whose making had no answer, issued or adopted, that its secret went with it, and how to end it: the key its list names rotated with no overlap by the line it says, its heir stored; no key of the request in `write`, which the same line would not be', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, appId } = await personMakesAgent(world);
    const colleague = await world.h.signIn('colleague', { use: 'admin' });
    const person = await world.h.signIn(PERSON, { use: 'admin' });
    await world.sdk({ kind: 'session', bearer: person.bearer, clientKey: person.key, use: 'admin' }).addAdministrator({ projectId, subject: 'colleague' });
    const theirs = await world.sdk({ kind: 'session', bearer: colleague.bearer, clientKey: colleague.key, use: 'admin' })
        .createKey({ projectId, appId, spaces: [spaceId], operations: ['ingest'], clientKey: await generateClientKey() }) as { readonly keyId: string };
    const front = await cuttingFront(world.connect);
    t.after(() => front.close());
    ok(await world.gb([...world.profileArgs().map((word) => (word === world.connect ? front.url : word)), '--force']), 'the profile, through the front');
    type Key = { readonly keyId: string; readonly revokedAt: string | null; readonly expiresAt: string | null };
    const keys = async (): Promise<readonly Key[]> => ok<{ data: readonly Key[] }>(await world.gb(['--admin', 'keys', 'list', '--all']), 'gb keys list').data;
    const scope = ['--app', appId, '--spaces', spaceId, '--operations', 'ingest'];
    for (const [what, line] of [['issued', ['keys', 'create', ...scope]], ['adopted', ['keys', 'adopt', theirs.keyId]]] as const) {
        const there = new Set((await keys()).map(({ keyId }) => keyId));
        front.cuts = ({ method, path }) => method === 'POST' && /\/(?:keys|adoptions)$/u.test(path);
        const run = await world.gb(['--no-retry', '--admin', ...line, '--out', join(world.home, `${what}-lost.env`)]);
        front.cuts = () => false;
        const problem = JSON.parse(run.stdout) as { readonly code: string; readonly nextStep: string; readonly write?: unknown };
        assert.deepEqual([run.status, problem.code, problem.write], [7, 'transport_failed', undefined], `${what}: ${run.stdout}${run.stderr}`);
        const said = /its secret went with the answer: gb --admin keys list names it where it is there\. Rotate it then with no overlap, gb (--admin keys create --replaces) <keyId> (--overlap 0) with its app/u.exec(problem.nextStep);
        assert.ok(said !== null && !problem.nextStep.includes('the same write'), `${what}: ${problem.nextStep}`);
        const made = (await keys()).filter(({ keyId }) => !there.has(keyId));
        assert.equal(made.length, 1, `${what}: the key the core made`);
        const heir = ok<Key>(await world.gb([...said[1]!.split(' '), made[0]!.keyId, ...said[2]!.split(' '), ...scope, '--out', join(world.home, `${what}.env`)]), `${what}: the line it says`);
        assert.ok((await keys()).find(({ keyId }) => keyId === made[0]!.keyId)!.expiresAt !== null, `${what}: the key nobody holds ended`);
        ok(await world.gb(['memories', 'ingest', '--project', projectId, '--space', spaceId, '--content', `TEST: ${what}.`], { env: { GB_CREDENTIALS: join(world.home, `${what}.env`) } }), `${what}: its heir ${heir.keyId}, which writes`);
    }
});
