// The feed through the clients on the real core (tools/clients/testing/world.ts): an agent follows what changed in its Space through the CLI's
// `gb changes`, the TypeScript SDK's readChanges and the local MCP's genesysbrain_changes, each from no cursor and then on from its own, and
// each one's description says what the feed promises; the Python SDK's is tools/clients/pythonSdk.test.ts's. Invented names only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { MCP_PROTOCOL_VERSION, OPERATIONS, Secret, type Credential, type GenesysBrain } from '../../packages/sdk/src/index.ts';
import { FEED_PROMISE } from '../../packages/surface/src/index.ts';
import { ok, personMakesAgent } from './testing/person.ts';
import { PERSON, clientsWorld } from './testing/world.ts';

type Page = { readonly items: ReadonlyArray<{ readonly documentId: string; readonly change: string; readonly stage: number }>; readonly cursor: string; readonly fromStart: boolean };

/** The local MCP server in this process over `sdk`, asked `calls` in order: each answer's result, by its order. */
async function served(sdk: GenesysBrain, calls: ReadonlyArray<readonly [string, Record<string, unknown>?]>): Promise<Array<Record<string, unknown>>> {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const lines = calls.map(([method, params], i) => JSON.stringify({ jsonrpc: '2.0', id: i, method, params: { _meta: meta, ...params } }));
    const written: string[] = [];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal, client: async () => sdk,
        out: (line) => { written.push(line); if (written.length === lines.length) answered(); },
        lines: async function* () { yield* lines; await all; },
    });
    return written.map((line) => JSON.parse(line) as { id: number; result: Record<string, unknown> }).sort((a, b) => a.id - b.id).map((answer) => answer.result);
}

// @lesson -- red with the feed left out of a client (packages/surface/src/operations/changes.ts, x-gb-cli and x-gb-mcp; declaration.ts,
// genesysbrain_changes), or its promise out of its description: an agent of that client cannot learn what changed, or is told it sees every change.
test('@lesson an agent follows what changed in its Space through the CLI, the TypeScript SDK and the local MCP, from no cursor and on from its own; each says what the feed promises', { timeout: 240_000 }, async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, agent } = await personMakesAgent(world, { operations: ['ingest', 'search'] });
    const worker = await world.worker(t);
    ok(await world.gb(['memories', 'ingest', '--content', 'TEST The depot opened at nine.'], agent), 'gb memories ingest');
    await worker.ended(3);
    const first = ok<Page>(await world.gb(['changes'], agent), 'gb changes');
    assert.deepEqual([first.items.map((item) => [item.change, item.stage]), first.fromStart], [[['stage', 3]], true], 'the CLI: its write, from the start');
    const on = ok<Page>(await world.gb(['changes', '--cursor', first.cursor], agent), 'gb changes --cursor');
    assert.deepEqual([on.items, on.fromStart], [[], false], 'the CLI: on from its cursor, nothing more');
    assert.ok(ok<{ summary: string }>(await world.gb(['changes', '--help'], agent), 'gb changes --help').summary.includes(FEED_PROMISE));
    // The SDK's agent, a key of another app of the project: its own write, which the CLI's key never reads.
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const app = await admin.createApp({ projectId, name: 'TEST-follower', kind: 'agent' });
    if (!('appId' in app)) throw new Error('a dry run where an app was asked');
    const clientKey = await generateClientKey();
    const issued = await admin.createKey({ projectId, appId: String(app.appId), spaces: [spaceId], operations: ['ingest', 'search'], clientKey });
    if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    const sdk = world.sdk({ kind: 'apiKey', bearer: issued.apiKey, clientKey } satisfies Credential);
    await sdk.ingestMemory({ projectId, spaceId, content: 'TEST The depot closed at six.' });
    await worker.ended(6);
    const page = await sdk.readChanges({ projectId, spaces: [spaceId] }) as unknown as Page;
    assert.deepEqual([page.items.length, page.items[0]?.change, page.fromStart], [1, 'stage', true], 'the SDK: its own write alone');
    assert.notEqual(page.items[0]?.documentId, first.items[0]?.documentId);
    assert.deepEqual((await sdk.readChanges({ projectId, spaces: [spaceId], cursor: page.cursor }) as unknown as Page).items, [], 'the SDK: on from its cursor');
    assert.ok(String(OPERATIONS.readChanges.summary).includes(FEED_PROMISE));
    // The local MCP over the same key, as a host's model calls it.
    const [listed, called] = await served(sdk, [['tools/list'], ['tools/call', { name: 'genesysbrain_changes', arguments: { projectId, spaces: [spaceId] } }]]);
    const tool = (listed!.tools as Array<{ name: string; description: string }>).find((each) => each.name === 'genesysbrain_changes');
    assert.ok(tool?.description.includes(FEED_PROMISE), JSON.stringify(tool));
    const told = JSON.parse((called!.content as Array<{ text: string }>)[0]!.text) as Page;
    assert.deepEqual([called!.isError ?? false, told.items.map((item) => item.documentId)], [false, [page.items[0]!.documentId]], 'the local MCP: the same change');
});
