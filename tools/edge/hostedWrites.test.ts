// What a host of the hosted MCP is told of a write whose answer it does not have, and of a call it may make again (services/masker/src/edge/mcp/
// server.ts, calledAgain and sentAgain), on the real servers and tables. The same call made again soon is the same write (sameCall.test.ts): where
// the enqueue was sent and nothing said of it, the step says that the write may have been made, to call again, and what to do once that no longer
// holds; where nothing reached the queue, that this call wrote nothing. A tool's result has no header, so its step says the seconds. The REST edge
// beside it, whose client holds the key, says the table's words. The table of jobs is read at each case: what the step says is so.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { SERVICE_IDENTITY } from '../../packages/masker-wire/src/index.ts';
import { PROBLEMS, type ProblemCode } from '../../packages/surface/src/index.ts';
import { MCP_REVISION } from '../../packages/surface/src/mcp.ts';
import { CoreUnavailable, createEdgeCore, type CoreAnswer } from '../../services/masker/src/edge/core.ts';
import { EDGE_LIMITS } from '../../services/masker/src/edge/limits.ts';
import { closedPort } from '../creation/testing/world.ts';
import { PROJECT, SPACE, edgeWorld, newMemoryId, type EdgeHooks, type EdgeReply, type EdgeWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const PERHAPS = "The write may have been made, but no answer gave its job's id. Call genesysbrain_ingest again in 5 seconds: within 5 minutes of the first call, with the same "
    + 'arguments, it is the same write. Past them it may be another: first look for what it says with genesysbrain_search in its Space: found, it need not be written again; not '
    + 'found, it may still be waiting to be indexed, so look again later, or stop and tell your person before any other call of genesysbrain_ingest.';
/** A failure of the core's own, which the same call may meet for good: it is reported too. */
const PERHAPS_FAILED = `${PERHAPS} Where it fails so again, report it to the operator.`;
const NOTHING = 'Nothing was written by this call: call genesysbrain_ingest again in 5 seconds.';
const NOTHING_AROUND = 'Send the request again in 5 seconds: if it was a write, it wrote nothing.';

/** The writes the core holds: each its page's job. */
const jobs = async (world: EdgeWorld) => Number((await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE kind = 'page'`)[0]?.n);

/** A tool's call by a host of today's, or of an older revision. */
function called(world: EdgeWorld, bearer: string, name: string, args: Readonly<Record<string, unknown>>, revision: string = MCP_REVISION): Promise<EdgeReply> {
    const today = revision === MCP_REVISION;
    return world.request('POST', '/mcp', {
        bearer, headers: { 'mcp-protocol-version': revision, ...(today ? { 'mcp-method': 'tools/call', 'mcp-name': name } : {}) },
        body: {
            jsonrpc: '2.0', id: 1, method: 'tools/call',
            params: { name, arguments: args, ...(today ? { _meta: { 'io.modelcontextprotocol/protocolVersion': revision, 'io.modelcontextprotocol/clientCapabilities': {} } } : {}) },
        },
    });
}
const written = (world: EdgeWorld, bearer: string, revision?: string, note = 'a TEST note') => called(world, bearer, 'genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: `The TEST depot opens at nine, says ${note}.` }, revision);
/** The same write by the REST edge, its key and its memory id the client's. */
const byRest = (world: EdgeWorld, bearer: string) => world.request('POST', `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`, {
    bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId: newMemoryId(), content: 'The TEST depot opens at nine.' }, operationId: 'edgeIngestMemory',
});

/** What a refusal tells a model, in a tool's result: its code, its class and its step. */
function resultOf(reply: EdgeReply, what = ''): { readonly code: string; readonly action: string; readonly retryable: boolean; readonly nextStep: string } {
    const { result } = reply.body as { readonly result?: { readonly isError?: boolean; readonly content: ReadonlyArray<{ readonly text: string }> } };
    assert.deepEqual([reply.status, result?.isError], [200, true], `${what}: ${reply.text}`);
    const { code, action, retryable, nextStep } = JSON.parse(result!.content[0]!.text) as ReturnType<typeof resultOf>;
    return { code, action, retryable, nextStep };
}
/** What the edge's refusal around a tool tells a host: its status, its Retry-After, its code and its step. */
const aroundOf = (reply: EdgeReply) => {
    const { error } = reply.body as { readonly error?: { readonly data: { readonly code: string; readonly nextStep: string } } };
    return [reply.status, reply.headers['retry-after'], error?.data.code, error?.data.nextStep];
};
const declared = (code: ProblemCode, nextStep: string = PROBLEMS[code].nextStep) => ({ code, action: PROBLEMS[code].action, retryable: PROBLEMS[code].retryable, nextStep });

/** A hook that holds its call until the request's deadline, which the lesson fires once the call is there. */
function held(world: EdgeWorld): { readonly hold: () => Promise<never>; readonly passed: () => Promise<void> } {
    let reached!: () => void;
    const there = new Promise<void>((resolve) => { reached = resolve; });
    return { hold: () => { reached(); return new Promise<never>(() => {}); }, passed: async () => { await there; world.timer.fireAll(); } };
}

// @lesson -- red with the table's step for a write whose answer was lost (services/masker/src/edge/mcp/server.ts; work.ts, edgeIngest): a host told to
// ask again under a key it does not hold; with a second write made of the call that the step asks for; or with a mark the REST edge's client is told by.
test('@lesson a write of the hosted MCP whose enqueue was sent and nothing said of it may have been made, and the refusal says so, to call again and until when, and past that to look for it: followed, the call is answered the first\'s job and writes nothing more; its code, its action and its retryable the table\'s: its answer lost, the core\'s own failure in its place, to be reported where it comes again, the request\'s deadline passed; by a host of today\'s and an older one\'s; the REST edge the same refusals in the table\'s words, its client\'s key its own', WAITS, async (t) => {
    const world = await edgeWorld(t, { limits: { ...EDGE_LIMITS, perAddress: { perMinute: 6_000, burst: 600 } } });
    const [{ bearer }, child] = [await world.mcpToken(), await world.child()];
    const failed = (status: number, code: string): NonNullable<EdgeHooks['afterEnqueue']> => () => ({ ok: false, refusal: { status, code } });
    const cases: ReadonlyArray<readonly [string, NonNullable<EdgeHooks['afterEnqueue']>, ProblemCode]> = [
        ['its answer lost', () => { throw new CoreUnavailable(); }, 'unavailable'],
        ['the core\'s way to its database lost', failed(503, 'unavailable'), 'unavailable'], ['the core\'s deadline', failed(503, 'deadline_exceeded'), 'deadline_exceeded'],
        ['a failure of the core\'s', failed(500, 'internal'), 'internal'],
    ];
    let made = 0;
    /** The step followed: the same call, answered the job its first one made, and no second. */
    const followed = async (what: string, revision: string) => {
        const again = (await written(world, bearer, revision, `${what}, ${revision}`)).body as { readonly result?: { readonly structuredContent?: { readonly repeated?: boolean } } };
        assert.equal(again.result?.structuredContent?.repeated, true, `${what}, ${revision}: ${JSON.stringify(again)}`);
        assert.equal(await jobs(world), made, `${what}, ${revision}: no second write`);
    };
    for (const [what, lost, code] of cases) {
        world.hooks.afterEnqueue = lost;
        for (const revision of [MCP_REVISION, '2025-11-25']) {
            assert.deepEqual(resultOf(await written(world, bearer, revision, `${what}, ${revision}`)), declared(code, code === 'internal' ? PERHAPS_FAILED : PERHAPS), `${what}, ${revision}`);
            made += 1;
            assert.equal(await jobs(world), made, `${what}: the write was made`);
            await followed(what, revision);
        }
        const rest = await byRest(world, child.bearer);
        assert.deepEqual([(rest.body as { code: string }).code, (rest.body as { nextStep: string }).nextStep], [code, PROBLEMS[code].nextStep], `${what}: the REST edge`);
        assert.doesNotMatch(rest.text, /unconfirmed|may have been made/, `${what}: nothing of the mark on the wire`);
        made += 1;
    }
    for (const revision of [MCP_REVISION, '2025-11-25']) {
        const { hold, passed } = held(world);
        world.hooks.afterEnqueue = hold;
        const reply = written(world, bearer, revision, `the deadline, ${revision}`);
        await passed();
        assert.deepEqual(aroundOf(await reply), [503, '5', 'deadline_exceeded', PERHAPS], `the deadline, ${revision}`);
        made += 1;
        assert.equal(await jobs(world), made, 'the deadline: the write was made');
        await followed('the deadline', revision);
    }
    const { hold, passed } = held(world);
    world.hooks.afterEnqueue = hold;
    const rest = byRest(world, child.bearer);
    await passed();
    assert.deepEqual([(await rest).status, ((await rest).body as { nextStep: string }).nextStep], [503, PROBLEMS.deadline_exceeded.nextStep], 'the deadline at the REST edge');
    // Past those minutes: the write is there to be found.
    world.hooks.afterEnqueue = undefined;
    const worker = await world.worker(t);
    await worker.settled();
    const found = await called(world, bearer, 'genesysbrain_search', { projectId: PROJECT, spaces: [SPACE], question: 'When does the TEST depot open?' });
    const { data } = (found.body as { result: { structuredContent: { data: ReadonlyArray<{ text?: string }> } } }).result.structuredContent;
    assert.ok(data.length > 0 && data.every((row) => String(row.text).includes('opens at nine')), `the step followed: ${found.text.slice(0, 400)}`);
});

// @lesson -- red with a write that reached no one said to be perhaps made (services/masker/src/edge/work.ts, edgeIngest): a host sent to look for what
// is not there; or with the deadline's word kept from an enqueue the core refused.
test('@lesson a write of the hosted MCP that reached no queue says that this call wrote nothing, and that it may be made again, the seconds in the step: the admission unanswered or refused, the enqueue sent to no one, its ticket refused, its key said another\'s twice, the Space\'s epoch moved twice, or once and the admission again unanswered, the masking\'s time run out; around the tool, the deadline passed before the enqueue or after the core refused it; no job in the table', WAITS, async (t) => {
    const world = await edgeWorld(t, { limits: { ...EDGE_LIMITS, perAddress: { perMinute: 6_000, burst: 600 } }, harnessDurations: true });
    const { bearer } = await world.mcpToken();
    const nobody = createEdgeCore({
        origin: `https://127.0.0.1:${await closedPort()}`, tls: { ...world.h.authority.issue(SERVICE_IDENTITY.masker), ca: world.h.authority.ca }, timer: () => () => {},
    });
    let turned = 0;
    const moved: NonNullable<EdgeHooks['beforeEnqueue']> = async (request) => { turned += 1; await world.rotate(); return request; };
    const cases: ReadonlyArray<readonly [string, EdgeHooks, ProblemCode]> = [
        ['the admission unanswered', { afterAdmit: () => { throw new CoreUnavailable(); } }, 'unavailable'],
        ['the admission refused, the core\'s failure', { afterAdmit: () => ({ ok: false, refusal: { status: 503, code: 'unavailable' } }) }, 'unavailable'],
        ['the enqueue sent to no one', { beforeEnqueue: async (request) => { await nobody.enqueue(request, new AbortController().signal); return request; } }, 'unavailable'],
        ['its ticket refused', { beforeEnqueue: (request) => ({ ...request, ticket: `${request.ticket}x` }) }, 'unavailable'],
        ['its key another\'s, twice', { beforeEnqueue: (request) => ({ ...request, ticket: 'TEST' }), afterEnqueue: () => ({ ok: false, refusal: { status: 422, code: 'idempotency_key_reused' } }) }, 'unavailable'],
        ['the epoch moved twice', { beforeEnqueue: moved }, 'unavailable'],
        ['the epoch moved, and the admission again unanswered', { beforeEnqueue: moved, afterAdmit: (answer) => { if (turned > 0) throw new CoreUnavailable(); return answer; } }, 'unavailable'],
        ['the masking\'s time run out', { afterAdmit: (answer) => { world.h.clock.advance(13_000); return answer; } }, 'deadline_exceeded'],
    ];
    for (const [what, hooks, code] of cases) {
        Object.assign(world.hooks, { afterAdmit: undefined, beforeEnqueue: undefined, afterEnqueue: undefined }, hooks);
        turned = 0;
        assert.deepEqual(resultOf(await written(world, (await world.mcpToken()).bearer), what), declared(code, NOTHING), what);
        assert.equal(await jobs(world), 0, `${what}: nothing written`);
    }
    Object.assign(world.hooks, { afterAdmit: undefined, beforeEnqueue: undefined });
    // The deadline: before the enqueue; and in the admission again, once the core refused the enqueue for the Space's epoch.
    turned = 0;
    for (const what of ['before the enqueue', 'after an enqueue refused'] as const) {
        const { hold, passed } = held(world);
        world.hooks.beforeEnqueue = moved;
        world.hooks.afterAdmit = (answer): Promise<typeof answer> | typeof answer => (what === 'before the enqueue' || turned > 0 ? hold() : answer);
        const reply = written(world, bearer);
        await passed();
        assert.deepEqual(aroundOf(await reply), [503, '5', 'deadline_exceeded', NOTHING_AROUND], what);
        assert.equal(await jobs(world), 0, `${what}: nothing written`);
    }
    assert.equal(turned, 1, 'the control: one enqueue sent, and refused');
    Object.assign(world.hooks, { afterAdmit: undefined, beforeEnqueue: undefined });
    assert.equal((await written(world, bearer)).status, 200, 'the control');
    assert.equal(await jobs(world), 1);
});

// @lesson -- red with a call given an earlier one's job with no word of what that job is worth now (services/masker/src/edge/mcp/server.ts, calledAgain): a model that made the
// call again after a failure, or a deletion, believes the memory written; with the word in the structured content too, which a program of 1.0.0 reads; or with a
// time at which the same call is the same write still.
test('@lesson a call of the hosted MCP\'s ingest answered with the job of the same call made before it says in its text what to do once that job has ended, by how it ended, and when the same call is another write; nothing while it waits, and nothing of a call\'s own job, ended or not; its structured content the job alone; the step followed, ten minutes after the first call, the memory written anew', WAITS, async (t) => {
    const world = await edgeWorld(t, { limits: { ...EDGE_LIMITS, perAddress: { perMinute: 6_000, burst: 600 } } });
    const { bearer } = await world.mcpToken();
    const resultsOf = (reply: EdgeReply) => {
        const { content, structuredContent } = (reply.body as { result: { content: ReadonlyArray<{ text: string }>; structuredContent: { jobId: string; state: string; repeated: boolean } } }).result;
        const { nextStep, ...said } = JSON.parse(content[0]!.text) as Record<string, unknown>;
        assert.deepEqual([content.length, said], [1, structuredContent], reply.text);
        return { nextStep, ...structuredContent };
    };
    const first = resultsOf(await written(world, bearer));
    const waiting = resultsOf(await written(world, bearer));
    assert.deepEqual([first.repeated, first.nextStep, waiting.repeated, waiting.state, waiting.nextStep], [false, undefined, true, 'queued', undefined]);
    for (const [state, ended] of [['succeeded', 'succeeded, and its memory may have been deleted since'], ['failed', 'failed'], ['refused', 'was refused'], ['abandoned', 'was abandoned']] as const) {
        await world.h.scratch.sql`UPDATE core.ingest_jobs SET state = ${state}, attempts = 3, request = NULL, type_map = NULL, tier3_ns = NULL, sealed = NULL, finished_at = now(), outcome = '{}'::jsonb WHERE job_id = ${first.jobId}`;
        for (const revision of [MCP_REVISION, '2025-11-25']) {
            const again = resultsOf(await written(world, bearer, revision));
            assert.deepEqual([again.jobId, again.repeated, again.state, again.nextStep], [first.jobId, true, state,
                `This job is an earlier call's, the same as this one: it ${ended}. Look for the memory with genesysbrain_search; to write it again, call genesysbrain_ingest 10 minutes after that call.`], `${state}, ${revision}`);
        }
    }
    assert.equal(await jobs(world), 1, 'one write');
    world.h.clock.advance(600_000);
    // Written anew, and ended as it was received, as a write is that a newer one of its memory overtook: its own job, and no earlier call's.
    world.hooks.afterEnqueue = (answer) => (answer.ok ? { ok: true, value: { ...answer.value, state: 'succeeded' } } : answer);
    const anew = resultsOf(await written(world, bearer));
    assert.deepEqual([anew.repeated, anew.state, anew.nextStep, anew.jobId === first.jobId, await jobs(world)], [false, 'succeeded', undefined, false, 2], 'ten minutes after the first');
});

// @lesson -- red with a tool's result that names a Retry-After it has no header for (services/masker/src/edge/mcp/server.ts, calledAgain): a host that
// asks again at once, and is refused again.
test('@lesson a call of the hosted MCP past its host\'s rate says in its step the seconds until the next, a write\'s that it wrote nothing too; the methods beside the tools and the edge\'s own limit, whose answer has the header, name it', WAITS, async (t) => {
    const world = await edgeWorld(t, { limits: { ...EDGE_LIMITS, perAddress: { perMinute: 6_000, burst: 600 }, perSubject: { perMinute: 4, burst: 1 } } });
    const { bearer } = await world.mcpToken();
    assert.equal((await called(world, bearer, 'genesysbrain_spaces', { projectId: PROJECT })).status, 200, 'the bucket\'s one token');
    const calls: ReadonlyArray<readonly [string, Readonly<Record<string, unknown>>, string]> = [
        ['genesysbrain_spaces', { projectId: PROJECT }, 'Call genesysbrain_spaces again in 15 seconds.'],
        ['genesysbrain_get_job', { projectId: PROJECT, jobId: `job_${'0'.repeat(32)}` }, ''],
        ['genesysbrain_search', { projectId: PROJECT, spaces: [SPACE], question: 'Which depot?' }, 'Call genesysbrain_search again in 15 seconds.'],
        ['genesysbrain_ingest', { projectId: PROJECT, spaceId: SPACE, content: 'A TEST note.' }, 'Nothing was written by this call: call genesysbrain_ingest again in 15 seconds.'],
    ];
    for (const [name, args, step] of calls.filter(([, , said]) => said !== '')) assert.deepEqual(resultOf(await called(world, bearer, name, args)), declared('rate_limited', step), name);
    const listed = await world.request('POST', '/mcp', { bearer, headers: { 'mcp-protocol-version': '2025-11-25' }, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } });
    assert.deepEqual(aroundOf(listed), [429, '15', 'rate_limited', PROBLEMS.rate_limited.nextStep], 'the list, its header there');
    world.h.clock.advance(14_000);
    assert.deepEqual(resultOf(await called(world, bearer, ...(calls[0]!.slice(0, 2) as [string, Record<string, unknown>]))).nextStep, 'Call genesysbrain_spaces again in 1 second.', 'a second left');
    assert.equal(await jobs(world), 0);
});
