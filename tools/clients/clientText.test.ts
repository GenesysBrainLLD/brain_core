// @lesson A client's text through the clients that write it, on the real core and masker: the TypeScript SDK, the CLI as an agent's or a
// person's script runs it, and the local MCP's tools. A name, an amount and a name padded to a thumbprint's 43 characters, each as a field a
// search's list does not name and as its consent's model, are each client's own refusal, naming the argument and never the value, before
// any request; as the holder of a bulk revocation, which only the core can hold to its rows, they reach it, bound in the holder's lock and
// the statement that revokes alone, as the revokers' protocol binds a holder, and it answers none revoked, writes no audit's row and keeps
// them in no line and no answer. Each boundary crossed is counted: the core's answers on the route, the masker's calls, the statements.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { generateClientKey } from '../../packages/client/src/index.ts';
import { GenesysBrainError, MCP_PROTOCOL_VERSION, Secret, type Credential, type GenesysBrain } from '../../packages/sdk/src/index.ts';
import { projectIdOf, spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { ok, personMakesAgent, personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld, type ClientsWorld } from './testing/world.ts';

const INPUTS = Object.freeze({ name: 'Tessa Coppervale', amount: '12,500.00 EUR', padded: 'TessaCoppervale'.padEnd(43, 'A') });
const QUESTION = 'What did I sign?';

/** A project, a Space and an app made through the SDK under an administrator's session, and a key of the app that searches. */
async function workspace(world: ClientsWorld) {
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { projectId } = await admin.createProject({ name: 'TEST-project' });
    const { spaceId } = await admin.createSpace({ projectId, name: 'notes' });
    const app = await admin.createApp({ projectId, name: 'TEST-agent', kind: 'agent' });
    if (!('appId' in app)) throw new Error('a dry run where an app was asked');
    const agentKey = await generateClientKey();
    const issued = await admin.createKey({ projectId, appId: String(app.appId), spaces: [spaceId], operations: ['search'], clientKey: agentKey });
    if (!('apiKey' in issued) || !(issued.apiKey instanceof Secret)) throw new Error('no secret in the issue');
    const credential: Credential = { kind: 'apiKey', bearer: issued.apiKey, clientKey: agentKey };
    return { admin, projectId, spaceId, credential };
}

/** What a client's step crossed: the search route's answers, the masker's calls, the statements; and whether `text` is in a line or an answer. */
async function counted(world: ClientsWorld, text: string, step: () => Promise<unknown>) {
    const answered = world.h.answered.length;
    const lines = world.h.lines.length;
    const masker = world.calls.question;
    world.h.log.clear();
    const result = await step();
    const crossed = [
        world.h.answered.slice(answered).filter((a) => a.path?.endsWith('/search')).length, world.calls.question - masker,
        world.h.log.statements().filter((one) => !/pg_catalog\.pg_type/.test(one)).length,
    ];
    const said = `${JSON.stringify(world.h.lines.slice(lines))}\n${JSON.stringify(world.h.answered.slice(answered))}`;
    return { crossed, kept: said.includes(text), result };
}

test('@lesson through the TypeScript SDK and the CLI, a search\'s field or its consent\'s model that is a name, an amount or a padded name: the client\'s invalid_request naming the argument, never the value; the search route asked nothing, the masker nothing', async (t) => {
    const world = await clientsWorld(t);
    const { projectId, spaceId, credential } = await workspace(world);
    const agent = world.sdk(credential);
    const { agent: script } = await personMakesAgent(world, { operations: ['search'] });
    for (const [kind, text] of Object.entries(INPUTS)) {
        for (const [argument, over, flags] of [
            ['fields', { fields: ['text', text] }, ['--fields', `text,${text}`]],
            ['consent', { consent: { mode: 'clear', model: text } }, ['--consent', JSON.stringify({ mode: 'clear', model: text })]],
        ] as const) {
            const sdk = await counted(world, text, () => agent.search({ projectId, question: QUESTION, spaces: [spaceId], ...over } as never).then(() => null, (error: unknown) => error));
            const error = sdk.result as GenesysBrainError;
            assert.ok(error instanceof GenesysBrainError && error.code === 'invalid_request' && error.message.includes(argument), `${kind}, ${argument}: ${String(error)}`);
            assert.ok(!`${error.message} ${JSON.stringify(error)}`.includes(text), `${kind}, ${argument}: the value in the SDK's error`);
            t.diagnostic(`SDK, ${kind}, ${argument}: search answered, maskings, statements ${JSON.stringify(sdk.crossed)}`);
            assert.deepEqual([sdk.crossed[0], sdk.crossed[1], sdk.kept], [0, 0, false], `SDK, ${kind}, ${argument}`);
            const cli = await counted(world, text, () => world.gb(['search', '--file', '-', ...flags], { ...script, stdin: QUESTION }));
            const run = cli.result as Awaited<ReturnType<ClientsWorld['gb']>>;
            assert.ok(run.status !== 0 && `${run.stdout}${run.stderr}`.includes(argument), `${kind}, ${argument}: ${run.stdout}${run.stderr}`);
            assert.ok(!`${run.stdout}${run.stderr}`.includes(text), `${kind}, ${argument}: the value printed`);
            t.diagnostic(`CLI, ${kind}, ${argument}: search answered, maskings, statements ${JSON.stringify(cli.crossed)}`);
            assert.deepEqual([cli.crossed[0], cli.crossed[1], cli.kept], [0, 0, false], `CLI, ${kind}, ${argument}`);
        }
    }
});

test('@lesson through the local MCP, genesysbrain_search with a field or a consent\'s model that is a name, an amount or a padded name: isError invalid_request by its input schema, the value in no result, the SDK not called', async () => {
    const meta = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };
    const base = { projectId: projectIdOf('TEST'), question: QUESTION, spaces: [spaceIdOf('TEST')] };
    const calls = Object.entries(INPUTS).flatMap(([kind, text]) => [
        [`${kind}-fields`, text, { ...base, fields: ['text', text] }], [`${kind}-consent`, text, { ...base, consent: { mode: 'clear', model: text } }],
    ] as const);
    const lines = [...calls.map(([id, , args]) => ({ id, args })), { id: 'control', args: base }]
        .map(({ id, args }) => JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { _meta: meta, name: 'genesysbrain_search', arguments: args } }));
    const called: unknown[] = [];
    const written: string[] = [];
    let answered!: () => void;
    const all = new Promise<void>((resolve) => { answered = resolve; });
    await serveMcp({
        version: 'TEST', err: () => {}, signal: new AbortController().signal,
        out: (line) => { written.push(line); if (written.length === lines.length) answered(); },
        lines: async function* () { yield* lines; await all; },
        client: async () => ({ call: async (_operationId: string, input: unknown) => { called.push(input); return { data: [], partial: false, presentation: { requested: 'masked', effective: 'masked' } }; } }) as unknown as GenesysBrain,
    });
    const results = new Map(written.map((line) => {
        const answer = JSON.parse(line) as { id: string; result: { isError?: boolean; content: Array<{ text: string }> } };
        return [answer.id, answer.result] as const;
    }));
    for (const [id, text] of calls) {
        const result = results.get(id);
        assert.deepEqual([result?.isError, (JSON.parse(result?.content[0]?.text ?? '{}') as { code?: string }).code], [true, 'invalid_request'], `${id}: ${JSON.stringify(result)}`);
        assert.ok(!JSON.stringify(result).includes(text), `${id}: the value in the result`);
    }
    assert.equal(results.get('control')?.isError, undefined, 'the control');
    assert.deepEqual(called, [base], 'the SDK called once, for the control alone');
});

test('@lesson the holder of a bulk revocation that is a name, an amount or a padded name, through the TypeScript SDK and the CLI under an administrator\'s session: none revoked, no audit\'s row, the holder in no line and no answer', async (t) => {
    const world = await clientsWorld(t);
    const { admin, projectId } = await workspace(world);
    const { person } = await personMakesWorkspace(world);
    const audits = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT pg_catalog.count(*)::int AS n FROM core.audit_logs`)[0]!.n;
    for (const [kind, text] of Object.entries(INPUTS)) {
        const before = await audits();
        const sdk = await counted(world, text, () => admin.revokeKeysHeldBy({ projectId, heldBy: text }));
        t.diagnostic(`SDK, ${kind}: statements ${String(sdk.crossed[2])}`);
        assert.deepEqual([sdk.result, await audits() - before, sdk.kept, boundIn(world, text)], [{ revoked: 0 }, 0, false, ['the lock', 'the kill']], `SDK, ${kind}`);
        const cli = await counted(world, text, () => world.gb(['--admin', 'keys', 'revoke', '--held-by', text], person));
        const run = cli.result as Awaited<ReturnType<ClientsWorld['gb']>>;
        t.diagnostic(`CLI, ${kind}: statements ${String(cli.crossed[2])}`);
        assert.deepEqual([ok<unknown>(run, `gb keys revoke --held-by, ${kind}`), await audits() - before, cli.kept, boundIn(world, text)], [{ revoked: 0 }, 0, false, ['the lock', 'the kill']], `CLI, ${kind}`);
    }
});

/** The statements whose parameters hold `text`, by what each is: the holder's lock and the statement that revokes, as the revokers' protocol binds a holder. */
const boundIn = (world: ClientsWorld, text: string): string[] => world.h.log.logged().filter(({ detail }) => detail.includes(text))
    .map(({ statement }) => (/pg_advisory_xact_lock/.test(statement) ? 'the lock' : /UPDATE core\.api_keys/i.test(statement) ? 'the kill' : statement.slice(0, 80)));
