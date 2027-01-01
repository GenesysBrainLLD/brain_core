// A computation's call held to public counts on the real path (services/core/src/answer/private.ts, packages/masker-wire/src/
// computeBounds.ts): lots ingested through the sealed route and committed by the worker, each its page's write and its fee's tag; then two
// maps of the same tags, each lot's write sealed again in its shape with another fee -- within its family's cap in one map, of 1,000
// bytes and past it in the other --, in the same pieces of the same lengths. An opened `private` plan and the agent's own computation that
// name more writes than a computation reads, or rows past what one call carries beside writes counted as stored, get the same refusal
// in both maps, at the same cost; at the bound, the same answer. Every name and figure is invented. Needs a server.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { MAX_COMPUTE_WRITES, toolOperationId } from '../../packages/masker-wire/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { otherValues, useDictionaries, valueIn, type Dictionaries } from './testing/otherValues.ts';
import { documentOf } from './testing/toolRows.ts';
import { PROJECT, SEARCH_TARGET, SPACE, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';
import { answerWritten, callWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { TOOL_REFUSALS } from '../../packages/surface/src/problems.ts';

const WAITS = { timeout: 600_000 };
// Each lot names its fee as often as its number: no two lots score alike, so that a Space's K never chooses among ties.
const LOT = (n: number) => `Lot ${n} of Fennick Row was let at a fee of $${n}.00 for the year. ${'fees '.repeat(n)}`;
/** Lots past the bound: more writes than MAX_COMPUTE_WRITES, each its fee's. */
const PAST = 110;

type Session = { readonly bearer: string; readonly key: KeyHeld };
/** A request's outcome as its requester and the socket see it: each handle's namespace, the request's own, written out. */
type Seen = { readonly status: number; readonly code: string | null; readonly plaintext: string | null; readonly statements: number; readonly roundTrips: number; readonly maskerCalls: number };

const unnamed = (text: string): string => text.replace(/RESULT_[0-9a-f]{16}_/g, 'RESULT_');
/** The statements the server's log holds since its last clear, the driver's reads of the types aside. */
const statements = (world: SealedWorld) => world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));

/**
 * `lots` lots ingested and committed, each its page's write; their fees' tags in the lots' order; and the two maps of the same tags, each
 * lot's fee another value, within its family's cap in the first, of 1,000 bytes and past it in the second.
 */
async function withTheLots(t: TestContext, lots: number) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [] }) });
    const session = await world.signIn();
    for (let n = 1; n <= lots; n++) assert.equal((await world.ingest(session, LOT(n))).status, 202);
    const worker = await world.worker(t);
    await worker.ended(lots * 3);
    assert.ok(worker.endings.every((e) => e.state === 'succeeded'), JSON.stringify(worker.endings.filter((e) => e.state !== 'succeeded').slice(0, 3)));
    const passages = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages ORDER BY document_id, ordinal`;
    const fees = passages.flatMap((p) => p.text.match(/\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/gu) ?? []);
    assert.equal(new Set(fees.map((fee) => fee.slice(8, 24))).size, lots, 'each lot its fee, of its own write');
    const maps: Dictionaries[] = [];
    for (const value of [(k: number) => `$${(k + 1) * 1_000}.00`, (k: number) => `$${k + 1}.00 `.padEnd(1_000, '0')]) {
        maps.push(await otherValues(world, Array.from({ length: lots }, (_, k) => value(k))));
    }
    // The control: the maps differ where the masker reads them, each fee a value in the first and too_long in the second -- unread by a
    // computation --, their pieces the stored ones' lengths in both (otherValues).
    for (const fee of fees) assert.deepEqual([typeof await valueIn(world, maps[0]!, fee), await valueIn(world, maps[1]!, fee)], ['string', null], `the control: ${fee}`);
    // A public plan first, which reads the view's summary the requests after it keep: each map's requests then cost alike.
    assert.equal((await planned(world, session, [{ op: 'sum', values: ['1', '2'] }])).status, 200);
    return { world, session, fees, maps };
}

/** A plan sealed for the masker with a new reply key, posted on its route: what the requester reads, and its costs on the socket. */
async function planned(world: SealedWorld, session: Session, steps: readonly unknown[]): Promise<Seen> {
    const relay = world.h.relay!;
    const before = { roundTrips: relay.counts().roundTrips, maskerCalls: world.calls.tool + world.calls.plan };
    world.h.log.clear();
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, { spaces: [SPACE], steps }, { operation: 'private' as never, idempotencyKey: undefined, replyKey: replyKey.publicJwk as never });
    const target = toolTarget('private');
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target, idempotencyKey: null });
    let plaintext: string | null = null;
    if (answer.status === 200) {
        const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId('private'), proof });
        assert.ok(opened.ok, JSON.stringify(opened));
        plaintext = unnamed(new TextDecoder().decode(opened.plaintext));
    }
    return {
        status: answer.status, code: (answer.body.code as string | undefined) ?? null, plaintext, statements: statements(world).length,
        roundTrips: relay.counts().roundTrips - before.roundTrips, maskerCalls: world.calls.tool + world.calls.plan - before.maskerCalls,
    };
}

/**
 * A search for a reason whose agent's first step sums `values` with its own computation, then answers citing the handle where there is one:
 * what the requester reads, every prompt the chat model receives, and the computations and reads of writes it cost.
 */
async function summedByTheAgent(world: SealedWorld, session: Session, values: readonly string[]) {
    let handle: string | null = null;
    world.hooks.onComputed = (_request, answer) => { handle = answer.handle; };
    let step = 0;
    world.model.script = (attempt) => {
        if (attempt.purpose === 'answer') return undefined;
        step += 1;
        return { text: JSON.stringify(step === 1 ? callWritten('private', { op: 'sum', values: values })
            : answerWritten(handle === null ? 'The fees were not computed.' : `The fees come to ${handle}.`, [1])) };
    };
    const from = { chats: world.model.attempts.length, computations: world.calls.compute };
    world.h.log.clear();
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, { question: 'What do the fees of the lots of Fennick Row come to?', spaces: [SPACE], want: 'reason' }, {
        operation: 'search', idempotencyKey: undefined, replyKey: replyKey.publicJwk as never,
    });
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    let plaintext: string | null = null;
    if (answer.status === 200) {
        const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: 'search', proof });
        assert.ok(opened.ok, JSON.stringify(opened));
        plaintext = unnamed(new TextDecoder().decode(opened.plaintext));
    }
    return {
        status: answer.status, code: (answer.body.code as string | undefined) ?? null, plaintext,
        prompts: world.model.attempts.slice(from.chats).map((attempt) => unnamed(attempt.prompt)),
        computations: world.calls.compute - from.computations,
        writesRead: statements(world).filter((text) => /family_tier3_dictionaries/.test(text)).length,
    };
}

/** What an opened plan naming `n` writes past the bound is told, at the step that passes it. */
const planPast = (n: number) => `step 1: the values the steps name are of ${n} writes (a tag's 16 hex digits after its type name its write), past the `
    + `${MAX_COMPUTE_WRITES} one plan reads: narrow the steps' values or rows`;
/** A plan refused, as its opened door says it. */
const refusal = (error: string) => ({ error, code: 'invalid_request', nextStep: TOOL_REFUSALS.invalid_request });

// @lesson -- red with the writes a plan names read and sent whole (services/core/src/answer/private.ts, writesWithin): the lots' writes
// read and handed to the masker, its own bound's 413 in place of the plan's reply.
test('@lesson an opened plan names at most MAX_COMPUTE_WRITES writes: past them the same refusal in two maps whose fees differ, within their family\'s cap and past it, at the same cost, no write read; at the bound the same answer', WAITS, async (t) => {
    const { world, session, fees, maps } = await withTheLots(t, PAST);
    const runs: Array<Record<string, Seen>> = [];
    for (const map of maps) {
        await useDictionaries(world, map);
        runs.push({
            past: await planned(world, session, [{ op: 'sum', values: fees }]),
            one: await planned(world, session, [{ op: 'sum', values: fees.slice(0, MAX_COMPUTE_WRITES + 1) }]),
            // Two steps of 40 writes each: the plan's writes are its steps' together, the second step past them.
            two: await planned(world, session, [{ op: 'sum', values: fees.slice(0, 40) }, { op: 'sum', values: fees.slice(40, 80) }]),
            at: await planned(world, session, [{ op: 'sum', values: fees.slice(0, MAX_COMPUTE_WRITES) }]),
        });
    }
    assert.deepEqual(runs[1], runs[0], 'the same bytes and the same costs in both maps');
    const [run] = runs;
    assert.deepEqual(JSON.parse(run!.two!.plaintext!).data, refusal(planPast(80).replace('step 1', 'step 2')));
    for (const [what, n] of [['past', PAST], ['one', MAX_COMPUTE_WRITES + 1]] as const) {
        assert.deepEqual(JSON.parse(run![what]!.plaintext!).data, refusal(planPast(n)), what);
        // Counted on the socket: the route's first statement and the plan's opening, no read of a write and no computation.
        assert.deepEqual([run![what]!.statements, run![what]!.roundTrips, run![what]!.maskerCalls], [1, 2, 1], what);
    }
    assert.deepEqual(JSON.parse(run!.at.plaintext!).data.steps, [{ step: 1, result: '[RESULT_1]', kind: 'number', of: MAX_COMPUTE_WRITES }]);
    assert.deepEqual([run!.at.statements, run!.at.roundTrips, run!.at.maskerCalls], [2, 4, 2], 'at the bound: the writes read once, and the computation');
});

// @lesson -- red with the agent's computation reading and sending every write its tags name (private.ts, writesWithin): the lots' writes
// read and handed to the masker, the core's refusal never written to the model.
test('@lesson the agent\'s computation names at most MAX_COMPUTE_WRITES writes: past them the model reads the same refusal in two maps, the same chat calls and reply, no write read for it; at the bound the same answer', WAITS, async (t) => {
    const { world, session, fees, maps } = await withTheLots(t, PAST);
    const runs: Array<Record<string, Awaited<ReturnType<typeof summedByTheAgent>>>> = [];
    for (const map of maps) {
        await useDictionaries(world, map);
        runs.push({
            past: await summedByTheAgent(world, session, fees),
            one: await summedByTheAgent(world, session, fees.slice(0, MAX_COMPUTE_WRITES + 1)),
            at: await summedByTheAgent(world, session, fees.slice(0, MAX_COMPUTE_WRITES)),
        });
    }
    assert.deepEqual(runs[1], runs[0], 'the same bytes to the model and to the requester, in both maps');
    const [run] = runs;
    // Two statements read writes in every request, the answer's own: the search's, its rows' writes with them, and the first step's source,
    // the writes of the first context's briefs. Past the bound the computation reads none more; at it, its own once.
    for (const [what, n] of [['past', PAST], ['one', MAX_COMPUTE_WRITES + 1]] as const) {
        assert.equal(run![what]!.status, 200, what);
        assert.ok(run![what]!.prompts[1]!.includes(`the values it names are of ${n} writes`), `${what}: the model read the refusal`);
        assert.deepEqual([run![what]!.computations, run![what]!.writesRead], [0, 2], `${what}: no computation, no write read for it`);
    }
    assert.match(JSON.parse(run!.at.plaintext!).answer.text, /^The fees come to \[RESULT_1\]\.$/);
    assert.deepEqual([run!.at.computations, run!.at.writesRead], [1, 3]);
});

/** A note of a register's line, its number then a rule UTF-8 writes in three bytes a character: it makes a step's rows long, never a value. */
const NOTE = (n: number) => `Line ${n}: ${'\u2500'.repeat(380)}`.slice(0, 380);

// @lesson -- red with the plan's call sent as it stands (private.ts, planTool), or counted short of its rows or its writes as stored
// (computeCallCount): sixteen steps over 2,000 lines of long notes reach the masker past its body.
test('@lesson an opened plan\'s call counted before the masker, each write as stored: sixteen steps over 2,000 lines of long notes beside MAX_COMPUTE_WRITES writes, past what one call carries, the same refusal in both maps', WAITS, async (t) => {
    const { world, session, fees, maps } = await withTheLots(t, MAX_COMPUTE_WRITES);
    // Fifty registers of forty lines, each line a lot's fee and a long note, the 2,000 lines a computation reads at the most.
    for (let d = 0; d < 50; d++) {
        const lines = Array.from({ length: 40 }, (_, i) => [String(d * 40 + i + 1), NOTE(d * 40 + i + 1), fees[(d * 40 + i) % MAX_COMPUTE_WRITES]!]);
        await documentOf(world, PROJECT, { id: `doc_${(0x300 + d).toString(16).padStart(32, '0')}`, space: SPACE, owner: 'owner', records: [], passages: [{ page: 1, table: [['Line', 'Note', 'Value'], ...lines] }] });
    }
    const steps = Array.from({ length: 16 }, () => ({ op: 'sum', rows: { value: 'Value', label: 'Note' } }));
    const runs: Seen[] = [];
    for (const map of maps) {
        await useDictionaries(world, map);
        runs.push(await planned(world, session, steps));
    }
    assert.deepEqual(runs[1], runs[0], 'the same bytes and the same costs in both maps');
    assert.deepEqual(JSON.parse(runs[0]!.plaintext!).data, refusal(`the steps that depend on a value, and the ${MAX_COMPUTE_WRITES} writes they name each counted as stored, `
        + 'are past what one call of the computation carries: narrow their rows'));
    assert.equal(runs[0]!.maskerCalls, 1, 'the opening alone: no computation');
    // The control: the same lines in six steps, within the body, computed.
    await useDictionaries(world, maps[1]!);
    const six = await planned(world, session, steps.slice(0, 6));
    assert.deepEqual([six.status, six.maskerCalls, JSON.parse(six.plaintext!).data.steps.length], [200, 2, 6]);
});
