// What a question's model comes to, told at every door that needs its vector: the product's own client of the provider, on OpenAI's double and
// a gateway's errors on the loopback, under the real core, masker, edge and clients. A wait is a wait, `unavailable`, asked again; the provider
// that refuses the installation's key, scope, address or account is `model_provider_refused`, which no retry ends and which sends its reader to
// whoever runs the installation; another lasting refusal keeps the wait's code, its detail saying who may end it. Nothing the provider wrote, no
// key, address or model's name, is in what a caller reads: the cause is on the core's line, its outcome, its status and its code.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serveMcp } from '../../apps/cli/src/mcp/server.ts';
import { CHAT_PURPOSES, MODEL_SETTINGS, ModelClient, readModelSettings } from '../../packages/model-client/src/index.ts';
import { gatewayError } from '../../packages/model-client/src/testing/gatewayDouble.ts';
import { EVERY_MODEL } from '../../packages/model-client/src/testing/models.ts';
import { OPENAI_ERRORS, embeddingsAnswer, openaiDouble, openaiError } from '../../packages/model-client/src/testing/openaiDouble.ts';
import type { Answer } from '../../packages/model-client/src/testing/server.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { GenesysBrainError, MCP_PROTOCOL_VERSION, exportClientKey, generateClientKey, type ApiKeyCreated, type App, type GenesysBrain, type Secret } from '../../packages/sdk/src/index.ts';
import { PROBLEMS, QUESTION_REFUSED, QUOTA_SPENT, SURFACE } from '../../packages/surface/src/index.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { vectorOf } from '../../services/core/src/embedding/testing/transport.ts';
import { insertEdgeChild, insertEdgeMcpToken, insertRefreshFamily } from '../../services/core/src/repositories/testing/edgeCredentials.ts';
import { EDGE_HOST, edgeBearer, newMemoryId, sendTo } from '../edge/testing/world.ts';
import { personMakesWorkspace } from './testing/person.ts';
import { PERSON, clientsWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
/** The key the client calls the double with: TEST material, which OpenAI's own words for a refused one repeat a part of. */
const KEY = 'sk-TEST-key-0123456789abcdefghijklmnopqrstuvwxyz';
const MODEL = 'text-embedding-3-large';
const NAME = 'Orsolya Thrennick';
const QUESTION = `What did ${NAME} sign?`;
const META = { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} };

/** What a door answers a refusal with, as its reader reads it. */
type Said = { readonly code?: unknown; readonly action?: unknown; readonly retryable?: unknown; readonly status?: unknown; readonly detail?: unknown; readonly nextStep?: unknown };

const WAIT = ['unavailable', 'retry', true, 503, undefined] as const;
const REFUSED = ['model_provider_refused', 'ask_admin', false, 503, undefined] as const;
const SPENT = ['unavailable', 'retry', true, 503, QUOTA_SPENT] as const;
const LASTING = ['unavailable', 'retry', true, 503, QUESTION_REFUSED] as const;

/** Each thing the provider answers the question's call with: what the caller reads, and what the core's line holds of it. */
const CAUSES: ReadonlyArray<readonly [what: string, answer: Answer, said: readonly unknown[], line: Readonly<Record<string, unknown>>]> = [
    ['a rate limit', OPENAI_ERRORS.rateLimited('31'), WAIT, { failure: 'no_vector', provider: { outcome: 'retry', status: 429, code: 'rate_limit_exceeded' } }],
    ['an overload, with no code', OPENAI_ERRORS.overloaded(), WAIT, { failure: 'no_vector', provider: { outcome: 'retry', status: 503 } }],
    ['no answer at all', { drop: true }, WAIT, { failure: 'no_vector', provider: { outcome: 'retry' } }],
    ['a quota spent', OPENAI_ERRORS.quota(), SPENT, { failure: 'no_vector', provider: { outcome: 'deferred', status: 429, code: 'insufficient_quota' } }],
    ['the key refused', OPENAI_ERRORS.invalidKey(KEY), REFUSED, { failure: 'ModelCallMisconfigured', provider: { outcome: 'configuration', status: 401, code: 'invalid_api_key' } }],
    ['the scope refused, by a code no list holds', openaiError(403, 'invalid_request_error', 'a_code_of_its_own', 'TEST'), REFUSED,
        { failure: 'ModelCallMisconfigured', provider: { outcome: 'configuration', status: 403, code: 'unlisted' } }],
    ['another address, a redirect', { status: 302, headers: { location: 'https://elsewhere.example/v1/embeddings' } }, REFUSED,
        { failure: 'ModelCallMisconfigured', provider: { outcome: 'configuration', status: 302 } }],
    ['the account stopped', gatewayError('tenant_offboarded'), REFUSED, { failure: 'ModelCallStopped', provider: { outcome: 'stop', status: 403, code: 'tenant_offboarded' } }],
    ['another refusal that lasts', OPENAI_ERRORS.inputTooLong(), LASTING, { failure: 'no_vector', provider: { outcome: 'refused', status: 400 } }],
    ['a model not served', OPENAI_ERRORS.modelNotFound(MODEL), LASTING, { failure: 'no_vector', provider: { outcome: 'refused', status: 404, code: 'model_not_found' } }],
    ['an answer that holds no vector', { status: 200, body: { object: 'list', model: MODEL, data: [], usage: { prompt_tokens: 1, total_tokens: 1 } } }, WAIT, { failure: 'no_vector' }],
];

/** A project with a page and a conversation, an agent's key of every operation, the provider's double behind its questions, its writes' jobs too where `jobs`, and the edge. */
async function asked(t: TestContext, jobs = false) {
    const provider: { refusal: Answer | null; from: number; calls: number } = { refusal: null, from: 0, calls: 0 };
    const double = await openaiDouble((request) => {
        provider.calls += 1;
        return provider.refusal !== null && provider.calls > provider.from ? provider.refusal : embeddingsAnswer((request.body as { input: string[] }).input.map((text) => vectorOf(text, 1536)));
    });
    t.after(() => double.close());
    const settings = readModelSettings({ ...EVERY_MODEL, [MODEL_SETTINGS.baseUrl]: double.url, [MODEL_SETTINGS.apiKey]: KEY, [MODEL_SETTINGS.attempts]: '1' }, { purposes: CHAT_PURPOSES, dimensions: 1536 });
    const transport = new ModelClient({ settings });
    const world = await clientsWorld(t, { edge: true, embeddings: transport, double: { names: [{ surface: NAME, category: 'person' }] } });
    const { projectId, spaceId } = await personMakesWorkspace(world);
    const { bearer, key } = await world.h.signIn(PERSON, { use: 'admin' });
    const admin = world.sdk({ kind: 'session', bearer, clientKey: key, use: 'admin' });
    const { appId } = await admin.createApp({ projectId, name: 'TEST-agent-of-the-table', kind: 'agent' }) as App;
    const clientKey = await generateClientKey({ extractable: true });
    const issued = await admin.createKey({ projectId, appId, operations: ['ingest', 'search', 'chat'], spaces: [spaceId], clientKey }) as ApiKeyCreated;
    const apiKey = (issued.apiKey as unknown as Secret).reveal();
    const sdk = world.sdk({ kind: 'apiKey', bearer: apiKey, clientKey }, { retries: 0 });
    const worker = await world.worker(t, jobs ? { embeddings: { transport, embeddingModelName: MODEL } } : {});
    await sdk.ingestMemory({ projectId, spaceId, content: `${NAME} signed the lease of the TEST depot.` });
    await worker.ended(3);
    const { conversationId } = await sdk.createConversation({ projectId, spaceId });
    const credentials = join(world.home, 'agent-of-the-table.env');
    writeFileSync(credentials, `GB_API_KEY=${apiKey}\nGB_CLIENT_KEY=${await exportClientKey(clientKey)}\n`, { mode: 0o600 });
    /** Asks with the provider answering `refusal` from the call after the first `from`: what was said, and the core's line of it. */
    const meeting = async <T>(refusal: Answer | null, ask: () => Promise<T>, from = 0): Promise<{ readonly said: T; readonly line: Readonly<Record<string, unknown>> }> => {
        // Past the credential's limits, whatever was asked before.
        world.h.clock.advance(20_000);
        Object.assign(provider, { refusal, from, calls: 0 });
        world.h.lines.length = 0;
        const said = await ask();
        return { said, line: world.h.lines.filter((line) => line.message === 'http_answered').at(-1) ?? {} };
    };
    return { world, sdk, worker, projectId, spaceId, conversationId, env: { GB_CREDENTIALS: credentials }, provider: double, meeting };
}

/** A call's refusal as the SDK reads it, or null where it was answered. */
const refusalOf = async (call: Promise<unknown>): Promise<Said | null> => {
    try {
        await call;
        return null;
    } catch (error) {
        if (!(error instanceof GenesysBrainError)) throw error;
        return error.toProblem();
    }
};
const members = (said: Said | null): unknown[] => [said?.code, said?.action, said?.retryable, said?.status, said?.detail];

// @lesson -- red with a condition of noVector taken out (services/core/src/http/answers.ts): the key refused, or the account stopped, told as a wait or
// as a 500 to be asked again later; a refusal that lasts with nothing said of who ends it; and with why a question has no vector told to no line
// (embedding/factEmbedder.ts, onUnread), or a status or a code there is none of written as one; and with the refusal undeclared by an operation
// that needs a question's vector, or declared by one that needs none.
test('@lesson at each route that needs a question\'s vector, the search, the records\' and a turn\'s: a rate, an overload, a call unanswered, a quota and an answer with no vector are a wait; the key, the scope, the address and the account refused are model_provider_refused, whoever runs the installation the next step; another lasting refusal and a model not served keep the wait\'s code, their detail saying so; each cause on the core\'s line alone; and the operations that declare the refusal are those, at the core and at the edge', WAITS, async (t) => {
    const { sdk, projectId, spaceId, conversationId, provider, meeting } = await asked(t);
    const routes: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
        ['search', () => sdk.search({ projectId, question: QUESTION, spaces: [spaceId] })],
        ['toolRecordSearch', () => sdk.toolRecordSearch({ projectId, spaces: [spaceId], query: 'who signed the lease' })],
        ['sendMessage', () => sdk.sendMessage({ projectId, spaceId, conversationId, text: QUESTION, want: 'rows' })],
    ];
    assert.deepEqual(SURFACE.operations.filter((operation) => operation['x-gb-errors']?.includes('model_provider_refused')).map(({ operationId }) => operationId).sort(),
        ['edgeSearch', 'internalEdgeSearch', ...routes.map(([route]) => route)].sort(), 'each operation that needs a question\'s vector, and no other, declares it');
    for (const [route, ask] of routes) {
        assert.equal((await meeting(null, () => refusalOf(ask()))).said, null, `${route}: the control, the vector given`);
        for (const [what, answer, said, cause] of CAUSES) {
            const met = await meeting(answer, () => refusalOf(ask()));
            assert.deepEqual(members(met.said), said, `${route}, ${what}`);
            assert.equal(met.said?.nextStep, PROBLEMS[said[0] as 'unavailable'].nextStep, `${route}, ${what}: its code's step`);
            assert.deepEqual([met.line.problem, met.line.outcome], [said[0], cause], `${route}, ${what}: the core's line`);
            // The code no list holds is the one thing of any answer the line refuses, and says it does.
            assert.equal(met.line.refused, (cause.provider as { code?: string } | undefined)?.code === 'unlisted' ? 1 : undefined, `${route}, ${what}: nothing else refused of the line`);
            const read = JSON.stringify(met.said);
            for (const word of ['Incorrect API key', KEY.slice(0, 8), KEY.slice(-4), new URL(provider.url).host, 'elsewhere.example', MODEL, 'a_code_of_its_own', 'invalid_api_key', 'tenant_offboarded']) {
                assert.ok(!read.includes(word), `${route}, ${what}: ${word} in what its caller reads: ${read}`);
            }
        }
    }
});

// @lesson -- red with an agent's own search's refusal left to the names of errors (services/core/src/http/answers.ts, thrown): a reason whose
// first vector came and whose agent's search the provider refuses answered 500 internal.
test('@lesson an answer\'s agent whose own search meets the key refused, the question\'s vector given: the request is refused model_provider_refused, no rows\' step said; a wait it meets is the agent\'s, told that search read nothing, and the request answered', WAITS, async (t) => {
    const { world, sdk, projectId, spaceId, meeting } = await asked(t);
    const reason = () => {
        let step = 0;
        world.model.script = () => (step++ === 0 ? { text: JSON.stringify(callWritten('search', { query: 'who signed the lease' })) } : { text: JSON.stringify(answerWritten('I could not read it.', [])) });
        return sdk.search({ projectId, question: QUESTION, spaces: [spaceId], want: 'reason' });
    };
    const refused = await meeting(OPENAI_ERRORS.invalidKey(KEY), () => refusalOf(reason()), 1);
    assert.deepEqual(members(refused.said), REFUSED);
    assert.deepEqual(refused.line.outcome, { failure: 'ModelCallMisconfigured', provider: { outcome: 'configuration', status: 401, code: 'invalid_api_key' } });
    const waited = await meeting(OPENAI_ERRORS.quota(), reason, 1);
    assert.equal((waited.said as { answer?: { noAnswer?: { cause?: string } } }).answer?.noAnswer?.cause, 'no_supported_answer', 'answered, its agent having read nothing');
    assert.ok(world.model.attempts.some((attempt) => attempt.prompt.includes('the search could not read these words')), 'the agent told so');
});

// @lesson -- red with the refusal, or the lasting one's detail, undeclared or left out at the edge (packages/surface/src/operations/content.ts;
// services/masker/src/edge/core.ts and edge/mcp/server.ts, CORE_DETAILS): a host at the edge told to ask again what no wait ends, or a bare 503.
test('@lesson the provider\'s refusal is the same at every door: the REST edge, the hosted MCP\'s tool and the local one\'s, `gb search`, its exit status an administrator\'s to be asked; a lasting refusal\'s detail with it, and a wait still a wait, exit 7', WAITS, async (t) => {
    const { world, sdk, projectId, spaceId, env, meeting } = await asked(t);
    const edge = world.edge!;
    const now = () => new Date(world.h.clock.now());
    const until = () => new Date(world.h.clock.now() + 900_000);
    const host = { host: `${EDGE_HOST}:${edge.port}`, 'content-type': 'application/json' };
    const args = { projectId, question: QUESTION, spaces: [spaceId] };
    const call = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { _meta: META, name: 'genesysbrain_search', arguments: args } };
    /** What a tool's result says, a refusal's text read. */
    const tool = (result: { readonly isError?: boolean; readonly content: ReadonlyArray<{ readonly text: string }> }): Said | null => (result.isError === true ? JSON.parse(result.content[0]!.text) as Said : null);
    const doors: ReadonlyArray<readonly [string, () => Promise<Said | null>]> = [
        ['the REST edge', async () => {
            const { bearer: mother } = await world.h.signIn(PERSON);
            const [{ session_id: motherId }] = await world.h.scratch.sql<Array<{ session_id: string }>>`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(mother)}`;
            const child = edgeBearer();
            await insertEdgeChild(world.h.database.db, motherId, { tokenHash: bearerSecretHash(child), subject: PERSON, createdAt: now(), expiresAt: until() });
            const { projectId: _, ...body } = args;
            const reply = await sendTo(edge.port, edge.ca, 'POST', `/v1/projects/${projectId}/search`, { ...host, authorization: `Bearer ${child}` }, Buffer.from(JSON.stringify(body)));
            return reply.status === 200 ? null : { ...reply.body as Said, status: reply.status };
        }],
        ['the hosted MCP', async () => {
            const family = await insertRefreshFamily(world.h.database.db, { subject: PERSON, createdAt: now(), expiresAt: until() });
            const token = edgeBearer();
            await insertEdgeMcpToken(world.h.database.db, family, { tokenHash: bearerSecretHash(token), subject: PERSON, createdAt: now(), expiresAt: until() });
            const reply = await sendTo(edge.port, edge.ca, 'POST', '/mcp', {
                ...host, authorization: `Bearer ${token}`, 'mcp-protocol-version': MCP_PROTOCOL_VERSION, 'mcp-method': 'tools/call', 'mcp-name': 'genesysbrain_search',
            }, Buffer.from(JSON.stringify(call)));
            assert.equal(reply.status, 200, reply.text);
            const said = tool((reply.body as { result: Parameters<typeof tool>[0] }).result);
            return said === null ? null : { ...said, status: 503 };
        }],
        ['the local MCP', async () => {
            const written: string[] = [];
            let answered!: () => void;
            const one = new Promise<void>((resolve) => { answered = resolve; });
            await serveMcp({
                version: 'TEST', err: () => {}, signal: t.signal, client: async (): Promise<GenesysBrain> => sdk, out: (line) => { written.push(line); answered(); },
                lines: async function* () { yield JSON.stringify(call); await one; },
            });
            return tool((JSON.parse(written[0]!) as { result: Parameters<typeof tool>[0] }).result);
        }],
    ];
    const cases = [[OPENAI_ERRORS.invalidKey(KEY), REFUSED, 4], [OPENAI_ERRORS.modelNotFound(MODEL), LASTING, 7], [OPENAI_ERRORS.quota(), SPENT, 7]] as const;
    for (const [door, ask] of doors) {
        assert.equal((await meeting(null, ask)).said, null, `${door}: the control, the vector given`);
        for (const [answer, said] of cases) assert.deepEqual(members((await meeting(answer, ask)).said), said, `${door}: ${String(said[0])}`);
    }
    for (const [answer, said, exit] of cases) {
        const { said: run } = await meeting(answer, () => world.gb(['--no-retry', 'search', '--file', '-', '--project', projectId, '--spaces', spaceId], { env, stdin: QUESTION }));
        assert.equal(run.status, exit, run.stdout + run.stderr);
        const printed = JSON.parse(run.stdout) as Said;
        assert.deepEqual(members(printed), said, 'gb search');
        assert.ok(run.stderr.includes(`gb: next step: ${PROBLEMS[said[0]].nextStep}`), run.stderr);
    }
});

// @lesson -- red with a job's reader told nothing of what its failure's name asks (packages/surface/src/operations/jobs.ts, JOB_READ): a writer told only to
// cite what it wrote sends its write again under its key, and is given the failed job back for a day.
test('@lesson a write whose job the provider\'s refusal failed: the job names the failure, and the next step of each read of a job, the core\'s and the edge\'s, says what that name asks -- to stop, to tell whoever runs the installation, and to send the write anew under a new key --, the ingest\'s own as it was; under its first key the failed job comes back, and under a new one, the provider answering, the write is made', WAITS, async (t) => {
    const { sdk, worker, projectId, spaceId, meeting } = await asked(t, true);
    const step = (operationId: string) => String(SURFACE.operations.find((operation) => operation.operationId === operationId)!['x-gb-next-step']);
    for (const [refusal, failure] of [[OPENAI_ERRORS.invalidKey(KEY), 'ModelCallMisconfigured'], [gatewayError('tenant_offboarded'), 'ModelCallStopped']] as const) {
        const write = { projectId, spaceId, memoryId: newMemoryId(), content: `${NAME} signed the lease of the TEST wharf.` };
        const first = randomUUID();
        const job = async (idempotencyKey: string) => {
            const { jobId } = await sdk.ingestMemory({ ...write, idempotencyKey });
            await worker.settled();
            return await sdk.getJob({ projectId, jobId }) as { readonly jobId: string; readonly state: string; readonly outcome: Readonly<Record<string, unknown>> };
        };
        const { said: failed } = await meeting(refusal, () => job(first));
        assert.deepEqual([failed.state, failed.outcome.failure], ['failed', failure], JSON.stringify(failed));
        for (const read of ['getJob', 'edgeGetJob']) assert.match(step(read), new RegExp(`\\b${failure}\\b.*, stop, tell whoever runs the installation .* send the write anew, under a new idempotency key`), read);
        assert.doesNotMatch(step('edgeIngestMemory'), /ModelCall/, 'the ingest\'s own');
        // The provider answers again: what the step says of each key is so.
        const { said: again } = await meeting(null, () => job(first));
        assert.deepEqual([again.jobId, again.state], [failed.jobId, 'failed'], 'its first key: the failed job');
        const { said: anew } = await meeting(null, () => job(randomUUID()));
        assert.deepEqual([anew.jobId === failed.jobId, anew.state], [false, 'succeeded'], `a new key: ${JSON.stringify(anew)}`);
    }
});
