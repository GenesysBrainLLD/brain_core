// The same call at the hosted MCP is the same write (services/masker/src/edge/mcp/sameCall.ts), on the real servers and tables, by the harness's clock.
// Made again within MCP_KEEPS_SECONDS of the first, wherever in the clock the first falls, a call of genesysbrain_ingest is answered with the first's job
// and writes nothing more: by the same masker, by another of its custody or by one started again, its token renewed, its arguments in another order and their
// defaults spelled out; the first answered, its answer lost, its job failed, or still under way. Ten minutes on it is another write; and so, at once, is
// any other call: a letter changed, another Space, another person, another host. The ids are swept on their own over every second of the clock; the
// servers are asked at the seconds where the ids turn, the memories counted each time in the core's tables. And what the core and the lines hold of a
// call is no text, and no id that anybody but a masker could work out of one.
//
// Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { spaceIdOf } from '../../packages/seal/src/testing/ids.ts';
import { MCP_KEEPS_SECONDS, MCP_REVISION } from '../../packages/surface/src/mcp.ts';
import { bearerSecretHash } from '../../services/core/src/bearer/bearerSecret.ts';
import { HARNESS_START_MS, rows } from '../../services/core/src/http/testing/harness.ts';
import { insertEpochWrap } from '../../services/core/src/repositories/enclaveWraps.ts';
import { TEST_CLIENT_ID, insertEdgeMcpToken } from '../../services/core/src/repositories/testing/edgeCredentials.ts';
import { CONTINUATION_KID_LABEL, freshSymmetricKey } from '../../services/masker/src/custody/keyring.ts';
import { secretsText, type SecretsDocument } from '../../services/masker/src/custody/secretStore.ts';
import { testCustody } from '../../services/masker/src/custody/testing/material.ts';
import { CoreUnavailable, type CoreRefusal } from '../../services/masker/src/edge/core.ts';
import { callOf, calledBy, drawnOf, memoryIdOf, storedKey, type DrawnKey } from '../../services/masker/src/edge/mcp/sameCall.ts';
import { OTHER, PROJECT, SPACE, SUBJECT, edgeBearer, edgeWorld, type EdgeHooks, type EdgeWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const CANARY = 'Zorabel Nuvvik';
const DOUBLE = { names: [{ surface: CANARY, category: 'person' as const }] };
/** Limits no count of calls here comes near. */
const WIDE = { perMinute: 60_000, burst: 6_000 };
const LIMITS = { perAddress: WIDE, total: WIDE, perSubject: WIDE, answer: WIDE, addresses: 100, subjects: 100 };

/** The ids turn every five minutes, one of the two at a time, so that what they do comes back every ten: a cycle, in milliseconds. */
const STEP = MCP_KEEPS_SECONDS * 1000;
const CYCLE = 2 * STEP;
const NONE = `doc_${'0'.repeat(32)}`;

type Args = Readonly<Record<string, unknown>>;
type Written = { readonly status: string; readonly jobId: string; readonly state: string; readonly repeated: boolean; readonly documentId: string; readonly version: number };

const call = (note: string, over: Args = {}): Args => ({
    projectId: PROJECT, spaceId: SPACE, content: `${CANARY} rang the Pellow bell, ${note}.`, replaces: { document: NONE, because: 'changed' }, ...over,
});
/** The same arguments as another host's model may write them: in another order, each default spelled out. */
const respelled = ({ projectId, spaceId, content, replaces }: Args): Args => ({
    consent: { mode: 'masked' }, replaces: Object.fromEntries(Object.entries(replaces as object).reverse()), publishToSpace: false, source: 'said', content, speaker: 'agent', spaceId, projectId,
});

/** A tool's result of genesysbrain_ingest called by an MCP host's credential, at a masker's edge. */
async function called(world: EdgeWorld, bearer: string, args: Args, edgePort = world.edgePort) {
    const reply = await world.request('POST', '/mcp', {
        bearer, edgePort, headers: { 'mcp-protocol-version': MCP_REVISION, 'mcp-method': 'tools/call', 'mcp-name': 'genesysbrain_ingest' },
        body: {
            jsonrpc: '2.0', id: 1, method: 'tools/call',
            params: { name: 'genesysbrain_ingest', arguments: args, _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_REVISION, 'io.modelcontextprotocol/clientCapabilities': {} } },
        },
    });
    return { result: (reply.body as { result?: { isError?: boolean; structuredContent: Written } }).result, text: reply.text };
}
async function written(world: EdgeWorld, bearer: string, args: Args, edgePort?: number): Promise<Written> {
    const { result, text } = await called(world, bearer, args, edgePort);
    assert.deepEqual([result?.isError, result?.structuredContent.status], [undefined, 'Accepted'], text);
    return result!.structuredContent;
}
/** A refused call, which told its host nothing of a job: what its step says of the write. */
async function refusedOf(world: EdgeWorld, bearer: string, args: Args): Promise<'perhaps' | 'nothing'> {
    const { result, text } = await called(world, bearer, args);
    assert.equal(result?.isError, true, text);
    return text.includes('The write may have been made') ? 'perhaps' : 'nothing';
}

/** What the core holds: its memories, and the jobs of their writes. */
async function stored(world: EdgeWorld): Promise<{ readonly memories: number; readonly writes: number }> {
    const [counted] = await world.h.scratch.sql<Array<{ memories: number; writes: number }>>`SELECT (SELECT count(*) FROM core.documents)::int AS memories,
        (SELECT count(*) FROM core.ingest_jobs WHERE kind = 'page')::int AS writes`;
    return { ...counted! };
}
/** The jobs of those writes, by their ids. */
const jobsOf = async (world: EdgeWorld): Promise<readonly string[]> => (await world.h.scratch.sql<Array<{ id: string }>>`SELECT job_id AS id FROM core.ingest_jobs WHERE kind = 'page'`).map(({ id }) => id);
const more = ({ memories, writes }: { readonly memories: number; readonly writes: number }, by: number, versions = by) => ({ memories: memories + by, writes: writes + versions });

/** The clock moved to the next time its cycle stands at `second`. */
const stands = (world: EdgeWorld, second: number): void => world.h.clock.advance((Math.round(second * 1000) - (world.h.clock.now() % CYCLE) + CYCLE) % CYCLE);
/** The host's token renewed: another bearer of its sign-in's family. */
async function renewed(world: EdgeWorld, family: string): Promise<string> {
    const bearer = edgeBearer();
    const now = world.h.clock.now();
    await insertEdgeMcpToken(world.h.database.db, family, { tokenHash: bearerSecretHash(bearer), subject: SUBJECT, createdAt: new Date(now), expiresAt: new Date(now + 900_000) });
    return bearer;
}

/** A door that what waits at it goes through once it is opened. */
function door(): { readonly opened: Promise<void>; readonly open: () => void } {
    let open = (): void => {};
    return { opened: new Promise<void>((resolve) => { open = resolve; }), open: () => open() };
}

/** What a call is written as: its own key, and its memory's id as drawn. */
const writtenAs = ([own]: readonly DrawnKey[]) => ({ key: own!.idempotencyKey, memory: own!.memories[0]! });
/** Whether a call looks where another was written: under a key of its own, by an id it knows the memory may have there. */
const finds = (later: readonly DrawnKey[], first: readonly DrawnKey[]): boolean =>
    later.some(({ idempotencyKey, memories }) => idempotencyKey === writtenAs(first).key && memories.includes(writtenAs(first).memory));
/** Whether two calls under way at once make one memory: under one key one operation at the core, under one memory's id one memory. */
const meet = (a: readonly DrawnKey[], b: readonly DrawnKey[]): boolean => writtenAs(a).key === writtenAs(b).key || writtenAs(a).memory === writtenAs(b).memory;

// @lesson -- red with ids drawn of whole minutes, of five or of ten, one second apart across a bound being two writes; with a key's or a memory's id
// turning with the other; with no key looked under but the call's own; or with the same call one write past ten minutes.
test('@lesson the ids of a call, at every second of their cycle and about each turn: the same one up to five minutes on finds what the first wrote and meets it under way, both ways of a ring that turned between them, whose old key out of it knows nothing; ten minutes on they share none; between the two either, by whether a step lies between, and never one id of an older memory', () => {
    const [mac, next] = [randomBytes(32), randomBytes(32)];
    assert.equal(HARNESS_START_MS % CYCLE, 0, 'a cycle opens');
    const turns = [0, STEP, CYCLE].flatMap((at) => [at - 1, at, at + 1]);
    const firsts = [...Array.from({ length: CYCLE / 1000 }, (_, second) => second * 1000), ...turns].map((at) => HARNESS_START_MS + at);
    let either = 0;
    for (const at of firsts) {
        const first = drawnOf([mac], at);
        for (const after of [0, 1, 1_000, 30_000, 299_000, STEP]) {
            const later = drawnOf([mac], at + after);
            assert.deepEqual([finds(later, first), meet(later, first)], [true, true], `${after} ms after ${at}`);
            // The ring turned between them; and the other way, by a masker that holds the new key and does not draw under it yet.
            assert.ok(finds(drawnOf([next, mac], at + after), first) && finds(drawnOf([mac, next], at + after), drawnOf([next, mac], at)), `${after} ms after ${at}, the ring turned`);
            assert.deepEqual([finds(drawnOf([next], at + after), first), meet(drawnOf([next], at + after), first)], [false, false], 'the old key out of the ring');
        }
        for (const after of [CYCLE, CYCLE + 1, CYCLE + STEP, 2 * CYCLE, 144 * CYCLE]) {
            const later = drawnOf([mac], at + after);
            assert.deepEqual([finds(later, first), meet(later, first)], [false, false], `${after} ms after ${at}`);
        }
        for (const after of [301_000, 450_000, CYCLE - 1]) {
            const later = drawnOf([mac], at + after);
            assert.equal(finds(later, first), meet(later, first), `${after} ms after ${at}: the first's write or another, never the memory written again`);
            if (after === 301_000 && finds(later, first)) either += 1;
        }
    }
    assert.ok(either > 590 && either < firsts.length, `a second past the five minutes, the first's still at ${either} of ${firsts.length} instants`);
});

// @lesson -- red with a pair minted at each call, as with ids a replica keeps in its memory; with the credential in the call in place of whose it is; with the
// arguments as they were written in place of what was read of them (services/masker/src/edge/mcp/server.ts, callTool).
test('@lesson the same call, its first wherever in the clock, 0, 1, 30 and 299 seconds on, by another masker of the custody, by the same, by one started again, its token renewed, its arguments in another order and their defaults spelled out: the first\'s job, and one memory; ten minutes on another', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    let beside = await world.another();
    for (const [second, where] of [
        [0, 'as the key turns'], [150, 'the memory\'s id to turn'], [299, 'a second before the memory\'s id turns'], [300, 'as the memory\'s id turns'], [450, 'the key to turn'], [599, 'a second before the key turns'],
    ] as const) {
        stands(world, second);
        const { bearer, family } = await world.mcpToken();
        const at = world.h.clock.now();
        const args = call(where);
        const before = await stored(world);
        const first = await written(world, bearer, args);
        assert.deepEqual([first.repeated, first.version, await stored(world)], [false, 1, more(before, 1)], where);
        for (const [after, by] of [[0, 'another'], [1, 'the same'], [30, 'another'], [299, 'one started again']] as const) {
            world.h.clock.advance(at + after * 1000 - world.h.clock.now());
            if (by === 'one started again') {
                await beside.close();
                beside = await world.another();
            }
            const again = await written(world, await renewed(world, family), respelled(args), by === 'the same' ? world.edgePort : beside.edgePort);
            assert.deepEqual(again, { ...first, repeated: true }, `${where}, ${after} s on, by ${by}`);
        }
        assert.deepEqual(await stored(world), more(before, 1), `${where}: one memory, one write`);
        world.h.clock.advance(at + CYCLE - world.h.clock.now());
        const later = await written(world, await renewed(world, family), args);
        assert.deepEqual([later.repeated, later.version, later.documentId === first.documentId, await stored(world)], [false, 1, false, more(before, 2)], `${where}, ten minutes on`);
    }
    // Between the five minutes and the ten, by whether a step lies between: the first's write, or another.
    for (const [second, after, same] of [[0, 301, true], [0, 599, true], [299, 301, false]] as const) {
        stands(world, second);
        const { bearer, family } = await world.mcpToken();
        const args = call(`${after} seconds after ${second}`);
        const first = await written(world, bearer, args);
        world.h.clock.advance(after * 1000);
        const later = await written(world, await renewed(world, family), args);
        assert.deepEqual([later.repeated, later.jobId === first.jobId], [same, same], `${after} s after the cycle's second ${second}`);
    }
});

// @lesson -- red with the caller left out of what is stored of a call, or her alone in it without her host (packages/masker-wire/src/edge.ts, callersOwn; services/
// core/src/repositories/edgeAdmission.ts, ownOf): two persons' one text written as one's memory; or with its project or its Space out of the call (sameCall.ts, callOf).
test('@lesson another call at the same instant is another write: a letter changed, another Space, the same in another project, published, another writer, kind or zone, another memory replaced, as wrong, or none; another person\'s, and the same person\'s by another host: no two a key or a memory\'s id alike', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    const second = spaceIdOf('second');
    await rows(world.h).space(PROJECT, second);
    await rows(world.h).member(PROJECT, second, SUBJECT);
    await rows(world.h).member(OTHER, SPACE, SUBJECT);
    const wrap = world.masker.custody.mintSpaceEpochKey(PROJECT, second);
    await insertEpochWrap(world.h.database.db, { projectId: PROJECT, clusterId: second, epoch: wrap.counter, keyId: wrap.kid, ciphertext: wrap.blob });
    const { bearer } = await world.mcpToken();
    const args = call('once');
    const first = await written(world, bearer, args);
    const others: ReadonlyArray<readonly [string, Args, string?]> = [
        ['a letter changed', { ...args, content: String(args.content).replace('bell', 'ball') }], ['another Space', { ...args, spaceId: second }], ['another project', { ...args, projectId: OTHER }],
        ['published', { ...args, publishToSpace: true }], ['a person\'s words', { ...args, speaker: 'person' }], ['a document', { ...args, source: 'document' }], ['a zone', { ...args, zone: 0 }],
        ['another memory replaced', { ...args, replaces: { document: NONE.replace('_0', '_1'), because: 'changed' } }], ['as wrong', { ...args, replaces: { document: NONE, because: 'wrong' } }],
        ['none replaced', { ...args, replaces: undefined }],
        ['another person', args, (await world.mcpToken('owner')).bearer], ['another host', args, (await world.mcpToken(SUBJECT, { clientId: 'https://another-host.suite.example/client.json' })).bearer],
    ];
    for (const [what, other, by = bearer] of others) assert.equal((await written(world, by, other)).repeated, false, what);
    assert.deepEqual(await stored(world), { memories: 1 + others.length, writes: 1 + others.length });
    const ids = await world.h.scratch.sql<Array<{ key: string; memory: string }>>`SELECT idempotency_key_digest AS key, memory_id AS memory FROM core.ingest_jobs WHERE kind = 'page'`;
    assert.deepEqual([new Set(ids.map(({ key }) => key)).size, new Set(ids.map(({ memory }) => memory)).size], [ids.length, ids.length]);
    assert.deepEqual(await written(world, bearer, respelled(args)), { ...first, repeated: true }, 'the control: the first, asked again');
});

// @lesson -- red with a call whose key's job names its memory by the key's other id told that its key was used twice (services/masker/src/edge/work.ts,
// edgeIngest), at the enqueue or after the Space's epoch moved; or with the memory's id turning where the key does: two memories.
test('@lesson the same call twice under way, the second a millisecond after the first and by another masker, neither there for the other\'s admission to find, whichever is written first: one memory, in one step or across a turn, and one write, but where the key turns, which makes two of the one memory; the call after them is answered with the job of either', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    const beside = await world.another();
    for (const [second, where, versions] of [
        [100, 'in one step', null], [299.999, 'across the memory\'s id\'s turn', null],
        // Written in their order, a version and the next; the second first, its version the memory's, and the first, which it overtook, none.
        [599.999, 'across the key\'s turn', { 0: [1, 2], 1: [0, 1] }],
    ] as const) {
        for (const leads of [0, 1] as const) {
            const what = `${where}, the ${leads === 0 ? 'first' : 'second'} written first`;
            stands(world, second);
            const { bearer } = await world.mcpToken();
            const args = call(what);
            const before = await stored(world);
            const [firstThere, bothThere, led] = [door(), door(), door()];
            let there = 0;
            world.hooks.beforeEnqueue = async (request) => {
                const at = there++;
                (at === 0 ? firstThere : bothThere).open();
                await bothThere.opened;
                if (at !== leads) await led.opened;
                return request;
            };
            world.hooks.afterEnqueue = (answer) => { led.open(); return answer; };
            const first = written(world, bearer, args);
            await firstThere.opened;
            world.h.clock.advance(1);
            const answers = await Promise.all([first, written(world, bearer, args, beside.edgePort)]);
            Object.assign(world.hooks, { beforeEnqueue: undefined, afterEnqueue: undefined });
            assert.deepEqual(await stored(world), more(before, 1, versions === null ? 1 : 2), what);
            assert.equal(new Set(answers.map(({ documentId }) => documentId)).size, 1, `${what}: one memory in both answers`);
            assert.deepEqual([new Set(answers.map(({ jobId }) => jobId)).size, answers.map(({ version }) => version), answers.map(({ repeated }) => repeated)],
                versions === null ? [1, [1, 1], [leads === 1, leads === 0]] : [2, versions[leads], [false, false]], what);
            world.h.clock.advance(1_000);
            const after = await written(world, bearer, args);
            assert.ok(after.repeated && answers.some(({ jobId }) => jobId === after.jobId), `${what}: the call after them`);
            assert.deepEqual(await stored(world), more(before, 1, versions === null ? 1 : 2), `${what}: nothing more`);
        }
    }
    // The first written as the second is sent, by another masker eleven seconds before, the memory's id turned between the two.
    let first: Written | undefined;
    const between = async (world: EdgeWorld, bearer: string, args: Args) => {
        world.hooks.beforeEnqueue = undefined;
        world.h.clock.advance(-11_000);
        first = await written(world, bearer, args, beside.edgePort);
        world.h.clock.advance(11_000);
    };
    for (const what of ['the Space rekeyed under the second, which masks again', 'the second\'s admission again unanswered'] as const) {
        stands(world, 290);
        const { bearer } = await world.mcpToken();
        const args = call(what);
        const before = await stored(world);
        world.h.clock.advance(11_000);
        if (what.startsWith('the Space')) {
            world.hooks.beforeEnqueue = async (request) => {
                world.hooks.beforeEnqueue = async (again) => { await between(world, bearer, args); return again; };
                await world.rotate();
                return request;
            };
        } else {
            world.hooks.beforeEnqueue = async (request) => {
                await between(world, bearer, args);
                world.hooks.afterAdmit = () => { throw new CoreUnavailable(); };
                return request;
            };
            assert.equal(await refusedOf(world, bearer, args), 'nothing', what);
            world.hooks.afterAdmit = undefined;
        }
        assert.deepEqual(await written(world, bearer, args), { ...first!, repeated: true }, what);
        assert.deepEqual(await stored(world), more(before, 1), what);
    }
});

// @lesson -- red with a call that finds its first's job told the key was used twice, or with one that looks for the first under its own key alone: a host
// that follows its refusal's step writes twice.
test('@lesson the same call a second after one that was refused and wrote nothing is the first write; after one whose answer was lost, whose job has failed or whose memory has been deleted since, the first\'s job, no second made -- ten minutes on, another --: within a step, across the memory\'s id\'s turn and across the key\'s', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    const unanswered = (): never => { throw new CoreUnavailable(); };
    const worker = await world.worker(t);
    for (const second of [100, 299, 599]) {
        stands(world, second);
        const { bearer } = await world.mcpToken();
        const admin = await world.h.signIn('owner', { use: 'admin' });
        const before = await stored(world);
        const [refused, lost, failed, deleted] = ['refused', 'lost', 'failed', 'deleted'].map((how) => call(`${how} at ${second}`)) as [Args, Args, Args, Args];
        const gone = await written(world, bearer, deleted);
        await worker.settled();
        const deletion = await world.h.request('DELETE', `/v1/projects/${PROJECT}/spaces/${SPACE}/documents/${gone.documentId}`, { headers: { authorization: `Bearer ${admin.bearer}` } });
        assert.equal(deletion.status, 204, JSON.stringify(deletion.body));
        world.hooks.afterAdmit = unanswered;
        assert.equal(await refusedOf(world, bearer, refused), 'nothing');
        world.hooks.afterAdmit = undefined;
        const jobs = await jobsOf(world);
        world.hooks.afterEnqueue = unanswered;
        assert.equal(await refusedOf(world, bearer, lost), 'perhaps');
        world.hooks.afterEnqueue = undefined;
        const unsaid = (await jobsOf(world)).filter((id) => !jobs.includes(id));
        assert.deepEqual([unsaid.length, jobs.length], [1, before.writes + 1], 'the one written, its answer lost; the one refused never');
        const made = await written(world, bearer, failed);
        await worker.settled();
        await world.h.scratch.sql`UPDATE core.ingest_jobs SET state = 'failed', attempts = 3, request = NULL, type_map = NULL, tier3_ns = NULL, sealed = NULL, finished_at = now(),
            outcome = '{"failure":"x"}'::jsonb WHERE job_id = ${made.jobId}`;
        world.h.clock.advance(1_000);
        assert.equal((await written(world, bearer, refused)).repeated, false, `${second}: after a refusal, the first write`);
        const found = await written(world, bearer, lost);
        assert.deepEqual([found.repeated, found.version, found.jobId], [true, 1, unsaid[0]], `${second}: after an answer lost, the job it did not name`);
        assert.deepEqual(await written(world, bearer, failed), { ...made, state: 'failed', repeated: true }, `${second}: after a job that failed, that job`);
        assert.deepEqual(await written(world, bearer, deleted), { ...gone, state: 'succeeded', repeated: true }, `${second}: after its memory's deletion, its job`);
        assert.deepEqual(await stored(world), { memories: before.memories + 3, writes: before.writes + 4 }, `${second}: one memory each, and the one deleted not back`);
        await worker.settled();
        world.h.clock.advance(CYCLE);
        const { bearer: later } = await world.mcpToken();
        for (const [what, args, was] of [['failed', failed, made], ['deleted', deleted, gone]] as const) {
            const anew = await written(world, later, args);
            assert.deepEqual([anew.repeated, anew.jobId === was.jobId], [false, false], `${second}: ${what}, and ten minutes on written anew`);
        }
    }
});

/** As many keys of K_cont's, each fresh, as a ring's document lists them. */
const manyKeys = (count: number): SecretsDocument['continuationKeys']['keys'] => Array.from({ length: count }, () => freshSymmetricKey(CONTINUATION_KID_LABEL, (n) => new Uint8Array(randomBytes(n))))
    .map(({ kid, key }) => ({ kid, key: Buffer.from(key).toString('base64url') }));
/** A masker's secrets with the ring of K_cont given, its current key first. */
const ringed = (document: SecretsDocument, keys: SecretsDocument['continuationKeys']['keys']): string => secretsText({ ...document, continuationKeys: { current: keys[0]!.kid, keys } });

// @lesson -- red with a call looked for under the ring's current key alone (services/masker/src/custody/custody.ts, callMacs): a masker started again on a new
// key of K_cont, every call before it is written again.
test('@lesson the same call once the ring of K_cont has turned, by a masker that draws under the new key and accepts the old: the first\'s job, within a step and across each turn; and by one that accepts the new and draws under the old; by one whose ring holds forty older keys beside; with the old key out of the ring, another write', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    const { document } = world.material;
    const [old] = document.continuationKeys.keys as [SecretsDocument['continuationKeys']['keys'][number]];
    const [turnedKey] = manyKeys(1) as [SecretsDocument['continuationKeys']['keys'][number]];
    const [turned, turning, alone] = [await world.another(ringed(document, [turnedKey, old])), await world.another(ringed(document, [old, turnedKey])), await world.another(ringed(document, [turnedKey]))];
    // A ring that nobody has taken a key out of, each new one written after the last: the one before the current is beside it, past what an admission names.
    const crowded = await world.another(secretsText({ ...document, continuationKeys: { current: turnedKey.kid, keys: [...manyKeys(40), old, turnedKey] } }));
    for (const second of [100, 299, 599]) {
        stands(world, second);
        const { bearer } = await world.mcpToken();
        const [args, back] = [call(`the ring turned, ${second}`), call(`the ring to turn, ${second}`)];
        const [first, other] = [await written(world, bearer, args), await written(world, bearer, back, turned.edgePort)];
        const made = await stored(world);
        world.h.clock.advance(1_000);
        assert.deepEqual(await written(world, bearer, args, turned.edgePort), { ...first, repeated: true }, `${second}: drawn under the old key, found by the new's`);
        assert.deepEqual(await written(world, bearer, back, turning.edgePort), { ...other, repeated: true }, `${second}: drawn under the new key, found by the old's`);
        assert.deepEqual(await written(world, bearer, args, crowded.edgePort), { ...first, repeated: true }, `${second}: in a ring of forty-two`);
        assert.deepEqual(await stored(world), made, `${second}: nothing more`);
        assert.equal((await written(world, bearer, args, alone.edgePort)).repeated, false, `${second}: the old key out of the ring`);
    }
});

// @lesson -- red with an id drawn of the call with no key of the masker's, or under one the core could hold (services/masker/src/edge/mcp/sameCall.ts; custody.ts,
// callMacs): whoever reads a row tries a text against it. And with the key, which says more than its digest, on the channel.
test('@lesson what the core and the lines hold of a call: no text of it in clear, no digest of it or of its text, and not the key its ids name, whose digest alone is the job\'s; the memory\'s id in its rows and on no line; the ids the same for whoever holds the masker\'s ring, and others for a ring of another\'s', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    const { bearer } = await world.mcpToken();
    const args = call('held');
    const first = await written(world, bearer, args);
    world.h.clock.advance(1_000);
    assert.equal((await written(world, bearer, args)).jobId, first.jobId);
    const { content, replaces } = args as { content: string; replaces: { document: string; because: 'changed' } };
    const said = callOf(PROJECT, SPACE, { memoryId: '0'.repeat(32), content, speaker: 'agent', source: 'said', replaces });
    const caller = { subject: SUBJECT, host: TEST_CLIENT_ID, limits: null };
    const macs = world.masker.custody.callMacs(said);
    const drawn = drawnOf(macs, world.h.clock.now());
    const [[own], { key, memory }] = [calledBy(drawn), writtenAs(drawn)];
    const memoryId = memoryIdOf(memory, caller);
    const digest = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
    const [row] = await world.h.scratch.sql<Array<{ key: string; memory: string }>>`SELECT idempotency_key_digest AS key, memory_id AS memory FROM core.ingest_jobs WHERE kind = 'page'`;
    assert.deepEqual({ ...row }, { key: storedKey(own!, caller), memory: memoryId }, 'the control: the ids as the lesson draws them under the masker\'s ring, and makes them hers and her host\'s');
    for (const [what, needle] of [
        ['her name', CANARY], ['the text', content], ['its digest', digest(content)], ['the call\'s digest', digest(said)], ['the key', key], ['the call\'s MAC', Buffer.from(macs[0]!).toString('hex')],
    ] as const) assert.deepEqual(await world.holding(needle), [], what);
    // What is drawn for no caller, and would say that two callers made one call, is asked of the core and kept nowhere.
    for (const [what, needle] of [['the key\'s digest', own!.keyDigest], ['the memory\'s id as drawn', memory]] as const) assert.deepEqual(await world.holding(needle), ['the calls to the core'], what);
    const lines = (needle: string) => [JSON.stringify(world.h.lines), world.maskerLines.join('')].filter((text) => text.includes(needle)).length;
    assert.ok((await world.holding(memoryId)).includes('core.ingest_jobs'), 'the control: the memory\'s id, where it goes');
    assert.deepEqual([lines(memoryId), lines(storedKey(own!, caller)), lines('"masker_edge_answered"')], [0, 0, 1], 'the lines: neither id, on lines there are');
    const { custody } = await testCustody();
    const others = drawnOf(custody.callMacs(said), world.h.clock.now());
    assert.ok(writtenAs(others).key !== key && !drawn.some(({ memories }) => memories.includes(writtenAs(others).memory)), 'the same call under another ring');
});

// @lesson -- red with a call to the core more than these: whose the credential is asked first, or an admission for each key the same call may have been written
// under; with the write before the last of the same arguments, whose key a call still looks under, taken for its own, which then has no receipt's ticket to be
// written with; with a ticket taken for a call given an earlier one's job (services/core/src/repositories/edgeAdmission.ts, calledJob); or with an admission that
// names more keys than the core reads.
test('@lesson what a call costs: two calls to the core, its admission and its enqueue, wherever in the clock, with one key in the masker\'s ring, with three or with more than an admission names; made again, its admission alone; ten minutes on, two; each call one statement, and a receipt\'s ticket a write, none for a call made again', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    const [ADMITTED, SENT] = ['/v1/edge/admission', '/v1/ingest'];
    const { document } = world.material;
    const accepted = async (count: number) => (await world.another(ringed(document, [...document.continuationKeys.keys, ...manyKeys(count)]))).edgePort;
    const taken = async () => Number((await world.h.scratch.sql<Array<{ n: string }>>`SELECT (last_value - (NOT is_called)::int)::text AS n FROM core.receipt_tickets`)[0]!.n);
    for (const [ring, port] of [['one key', world.edgePort], ['three', await accepted(2)], ['forty-one', await accepted(40)]] as const) {
        for (const second of [0, 299, 300, 599]) {
            stands(world, second);
            const { bearer, family } = await world.mcpToken();
            for (const [after, expected, tickets] of [[0, [ADMITTED, SENT], 1], [1_000, [ADMITTED], 0], [CYCLE - 1_000, [ADMITTED, SENT], 1]] as const) {
                world.h.clock.advance(after);
                const by = after === 0 ? bearer : await renewed(world, family);
                const before = await taken();
                world.calls.length = 0;
                world.h.log.clear();
                const { repeated } = await written(world, by, call(`counted from ${second} by ${ring}`), port);
                const statements = world.statements().length;
                assert.deepEqual([world.calls.map(({ path }) => path), statements, await taken() - before, repeated], [expected, expected.length, tickets, tickets === 0], `${ring}, ${second}, ${after} ms on`);
            }
        }
    }
});

// @lesson -- red with the call admitted again for as long as the core says so (services/masker/src/edge/work.ts, edgeIngest), which holds it to its deadline, or not
// once; or with a refusal that names a key its host does not hold, or says of the write what nobody knows.
test('@lesson a call whose key the core says at the enqueue is another request\'s is admitted and sent once more, and no more: by a core that always says so, and by one that says so and that the Space\'s epoch moved, one after the other, each once; by one whose admission gives a job that is not the call\'s, not sent: this call wrote nothing, it may be made again, and so it says, its line naming why', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    const [ADMITTED, SENT] = ['/v1/edge/admission', '/v1/ingest'];
    const [reused, stale] = [{ ok: false, refusal: { status: 422, code: 'idempotency_key_reused' } }, { ok: false, refusal: { status: 409, code: 'stale_epoch' } }] as const;
    const line = () => JSON.parse(world.maskerLines.filter((text) => text.includes('"masker_edge_answered"')).at(-1)!) as { readonly refusal?: string; readonly coreCalls: number };
    for (const [what, says, rounds, refusal] of [
        ['always another\'s', [reused], 2, 'idempotency_key_reused'], ['another\'s, then the epoch moved, always', [reused, stale], 3, 'epoch_not_current'],
        ['the epoch moved, then another\'s, always', [stale, reused], 3, 'idempotency_key_reused'],
    ] as const) {
        let sent = 0;
        // The enqueue refused by the core for its ticket, which writes nothing, and its answer the one the case says.
        world.hooks.beforeEnqueue = (request) => ({ ...request, ticket: 'TEST' });
        world.hooks.afterEnqueue = () => says[Math.min(sent++, says.length - 1)]!;
        const { bearer } = await world.mcpToken();
        world.calls.length = 0;
        assert.equal(await refusedOf(world, bearer, call(what)), 'nothing', what);
        assert.deepEqual([world.calls.map(({ path }) => path), line().coreCalls, line().refusal], [Array.from({ length: rounds }, () => [ADMITTED, SENT]).flat(), 2 * rounds, refusal], what);
    }
    Object.assign(world.hooks, { beforeEnqueue: undefined, afterEnqueue: undefined });
    world.hooks.afterAdmit = (answer) => (answer.ok ? { ok: true, value: { ...answer.value, job: { jobId: `job_${'0'.repeat(32)}`, requestFingerprint: 'f'.repeat(64), state: 'succeeded' } } } : answer);
    const { bearer } = await world.mcpToken();
    world.calls.length = 0;
    const { result, text } = await called(world, bearer, call('a job that is not the call\'s'));
    const said = JSON.parse((result as unknown as { readonly content: ReadonlyArray<{ readonly text: string }> }).content[0]!.text) as Record<string, unknown>;
    assert.deepEqual([said.code, said.retryable, said.nextStep, world.calls.map(({ path }) => path), line().refusal],
        ['unavailable', true, 'Nothing was written by this call: call genesysbrain_ingest again in 5 seconds.', [ADMITTED], 'idempotency_key_reused'], text);
    world.hooks.afterAdmit = undefined;
    assert.deepEqual(await stored(world), { memories: 0, writes: 0 });
    assert.equal((await written(world, bearer, call('always another\'s'))).repeated, false, 'the control');
});

// @lesson -- red with a token of its rate taken at each admission of a call (services/masker/src/edge/work.ts, edgeIngest): a host refused, or a write left half way, for the
// Space's epoch having moved or for the core beside its masker.
test('@lesson a call takes one token of its host\'s rate however many times it is admitted: its Space\'s epoch moved between its calls, or its keys asked for one at a time; the next call is past it', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: { ...LIMITS, perSubject: { perMinute: 4, burst: 1 } } });
    const { bearer } = await world.mcpToken();
    for (const [what, hooks] of [
        ['the epoch moved', { beforeEnqueue: async (request) => { world.hooks.beforeEnqueue = undefined; await world.rotate(); return request; } }],
        ['a key at a time', { inPlaceOfAdmit: (request) => (request.sameCall === undefined ? null : { ok: false, refusal: { status: 400, code: 'invalid_request' } }) }],
    ] as ReadonlyArray<readonly [string, EdgeHooks]>) {
        Object.assign(world.hooks, hooks);
        world.calls.length = 0;
        assert.equal((await written(world, bearer, call(what))).repeated, false, what);
        assert.ok(world.calls.filter(({ path }) => path === '/v1/edge/admission').length > 1, `${what}: the control, admitted more than once`);
        const { result, text } = await called(world, bearer, call(`${what}, the next`));
        assert.ok(result?.isError === true && text.includes('rate_limited'), `${what}: ${text}`);
        world.h.clock.advance(15_000);
    }
});

/** What an admission holds as the release before reads it: its core refuses whole a body with any other member, before any statement. */
const RELEASED = new Set(['credentialDigest', 'audience', 'projectId', 'spaceId', 'operation', 'idempotencyKeyDigest', 'priorTicket', 'page', 'replaces', 'copies']);

// @lesson -- red with a masker that hears of such a core only that the request is wrong (services/masker/src/edge/work.ts, edgeIngest): every write of the minutes of an
// upgrade refused; or with one that then asks by a key that this release's core would not store (sameCall.ts, storedKey): the call made again past the upgrade
// written twice.
test('@lesson beside a core of the release before, which refuses the member that names a call\'s keys, or a body past its own bound, the same call is the same write still: refused whole, its masker asks whose the credential is, and is admitted by each key alone; made again there, or beside this release\'s core, whichever took the first, the first\'s job, within a step and across each turn; its Space\'s epoch moved between the calls, written once; a dead credential 401, and whose it is unanswered, nothing written', WAITS, async (t) => {
    const world = await edgeWorld(t, { double: DOUBLE, limits: LIMITS });
    let met = 0;
    const older = (refusal: CoreRefusal): NonNullable<EdgeHooks['inPlaceOfAdmit']> => (request) => {
        if (Object.keys(request).every((name) => RELEASED.has(name))) return null;
        met += 1;
        return { ok: false, refusal };
    };
    const [before, past] = [older({ status: 400, code: 'invalid_request' }), older({ status: 413, code: 'body_too_large' })];
    for (const second of [100, 299, 599]) {
        for (const [what, first, second_] of [['both there', before, before], ['then this release\'s', before, undefined], ['this release\'s first', undefined, before], ['past its bound', past, past]] as const) {
            stands(world, second);
            const { bearer, family } = await world.mcpToken();
            const args = call(`${what} at ${second}`);
            const held = await stored(world);
            world.hooks.inPlaceOfAdmit = first;
            const made = await written(world, bearer, args);
            world.h.clock.advance(1_000);
            world.hooks.inPlaceOfAdmit = second_;
            assert.deepEqual([made.repeated, await written(world, await renewed(world, family), args)], [false, { ...made, repeated: true }], `${what} at ${second}`);
            assert.deepEqual(await stored(world), more(held, 1), `${what} at ${second}: one write`);
        }
    }
    world.hooks.inPlaceOfAdmit = before;
    met = 0;
    const { bearer } = await world.mcpToken();
    let moves = 1;
    world.hooks.beforeEnqueue = async (request) => { if (moves > 0) { moves -= 1; await world.rotate(); } return request; };
    const held = await stored(world);
    assert.equal((await written(world, bearer, call('the epoch moved'))).repeated, false);
    world.hooks.beforeEnqueue = undefined;
    assert.deepEqual([met, await stored(world)], [1, more(held, 1)], 'told once, for both of its rounds, that it is such a core');
    // Another host at once, the same words: another memory, and no key's refusal.
    const other = (await world.mcpToken(SUBJECT, { clientId: 'https://another-host.suite.example/client.json' })).bearer;
    assert.equal((await written(world, other, call('the epoch moved'))).repeated, false, 'another host');
    const dead = await world.request('POST', '/mcp', {
        bearer: (await world.child()).bearer, headers: { 'mcp-protocol-version': '2025-11-25' }, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'genesysbrain_ingest', arguments: call('dead') } },
    });
    assert.deepEqual([dead.status, /invalid_token/.test(String(dead.headers['www-authenticate']))], [401, true], dead.text);
    world.hooks.afterCredential = () => { throw new CoreUnavailable(); };
    assert.equal(await refusedOf(world, bearer, call('whose it is unanswered')), 'nothing');
    Object.assign(world.hooks, { afterCredential: undefined, inPlaceOfAdmit: undefined });
});
