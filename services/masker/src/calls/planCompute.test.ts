// An opened `private` call in the masker: its opening (calls/toolMask.ts) masks the plan's clear texts and mints its continuation, op
// `private` and phase `compute`, binding the masked plan by its digest, its results namespace handed beside it; no other tool's call has
// one. Then plan.compute (calls/planCompute.ts) holds a computation to that continuation before any value is read: another plan, a step's
// computation of another operation, steps out of their order, a search's continuation, each refused; a write or a key of a Space the
// continuation does not bind, refused before a Space's key; and its writes past the counts the core holds a call to, refused before any
// key. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { MAX_COMPUTE_WRITES, OPENED_TOOL_NAMES, toolMasks, type OpenedToolName } from '../../../../packages/masker-wire/src/index.ts';
import { sealFamilyDictionary, shapeOf } from '../codec/gbc1.ts';
import { openContinuation, planDigest } from '../custody/gbcap.ts';
import { nameOf, nerDouble } from '../ner/testing/nerDouble.ts';
import { MaskerRefused } from './refusal.ts';
import { planCompute } from './planCompute.ts';
import { pastTheCounts, random, sealedWorld, SPACE, told, WORKSPACE, type World } from './testing/world.ts';
import { toolMask, type ToolMaskCall } from './toolMask.ts';
import { createTurns } from './turns.ts';

const NAME = 'Corvina Haldane';
const deps = (world: World) => ({ custody: world.custody, clock: world.clock, ner: nerDouble({ names: [nameOf(NAME, 'PERSON')] }), random, turns: createTurns(1, 8) });
const codeOf = (run: () => unknown) => { try { run(); return 'answered'; } catch (e) { return e instanceof MaskerRefused ? e.code : String(e); } };

function toolCall(world: World, tool: OpenedToolName, payload: unknown): ToolMaskCall {
    const call = world.questionCall({}, { header: { op: tool }, payload });
    return {
        ...call, context: { ...call.context, operation: tool }, vocabulary: toolMasks(tool) ? call.vocabulary : null, catalog: tool === 'records' ? new Map() : null,
    };
}

const STEPS = [
    { op: 'sum', rows: [{ id: 'a', label: `rent of ${NAME}`, value: `[AMOUNT_${'a'.repeat(16)}_1]` }] },
    { op: 'compare', a: { step: 1 }, cmp: 'gt', b: '10' },
];

/** The opening of a plan in this world: the masker's answer, and its continuation opened as plan.compute opens it. */
async function opened(world: World) {
    const { answer } = await toolMask(toolCall(world, 'private', { spaces: [SPACE], steps: STEPS }), deps(world), new AbortController().signal);
    return answer;
}

// @lesson -- red with the plan's continuation minted for a search, or bound to no plan (calls/toolMask.ts, planContinuation): it holds that a
// plan's continuation is for its computation alone and for the plan its opening masked, its results namespace the one handed beside it.
test('@lesson the opening of a plan masks its clear texts and mints its continuation, op private and phase compute, binding the masked plan\'s digest; no other tool\'s call has one', async () => {
    const world = await sealedWorld();
    const answer = await opened(world);
    const steps = answer.call.steps as Array<{ rows?: Array<{ label: string }> }>;
    assert.match(steps[0]!.rows![0]!.label, /^rent of \[PERSON_[0-9a-f]{16}\]$/);
    assert.ok(!JSON.stringify(answer).includes('Haldane'));
    const computation = answer.computation!;
    const capability = openContinuation(computation.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'private', ph: 'compute' });
    assert.ok(capability.ok, JSON.stringify(capability));
    assert.deepEqual([capability.body.rn, capability.body.qd, capability.body.ws, capability.body.sp, capability.body.consent],
        [computation.results, planDigest(answer.call.steps), WORKSPACE, [SPACE], { mode: 'masked' }]);
    assert.equal(openContinuation(computation.continuation, (kid) => world.custody.continuationKey(kid), world.clock(), { op: 'search', ph: 'answer' }).ok, false);
    for (const tool of OPENED_TOOL_NAMES.filter((name) => name !== 'private')) {
        const payload = tool === 'records' ? { type: 'table_line' } : tool === 'read' ? { doc: `doc_${'5'.repeat(32)}`, page: 1 } : tool === 'entity' ? { tag: 'x' }
            : tool === 'unit_history' ? { record: [SPACE, '5'.repeat(32)] } : { query: 'x' };
        const other = await toolMask(toolCall(world, tool, { spaces: [SPACE], ...payload }), deps(world), new AbortController().signal);
        assert.equal(other.answer.computation, undefined, tool);
    }
});

// @lesson -- red with plan.compute reading a plan other than the one its continuation binds (calls/planCompute.ts): it holds that a
// continuation computes the plan its opening masked, step by step, and nothing else, every refusal before any value is read.
test('@lesson plan.compute holds a computation to the plan its continuation binds: another plan, another operation for a step, steps out of order and a search\'s continuation refused', async () => {
    const world = await sealedWorld();
    const answer = await opened(world);
    const { continuation, results } = answer.computation!;
    const plan = answer.call.steps as unknown[];
    const tag = `[AMOUNT_${'a'.repeat(16)}_1]`;
    const sum = { op: 'aggregate', fn: 'sum', rows: { listed: [{ id: 'a', label: 'x', value: tag }] } };
    const call = (over: Record<string, unknown>) => () => planCompute({
        workspace: WORKSPACE, continuation, currentEpoch: world.context().currentEpoch, sourceKeys: [], writes: [], plan,
        steps: [{ step: 1, plan: sum }, { step: 2, plan: { op: 'compare', a: `[RESULT_${results}_1]`, cmp: 'gt', b: '10' } }], ...over,
    } as never, { custody: world.custody, clock: world.clock, random });
    assert.equal(codeOf(call({ plan: [...plan, { op: 'sum', values: ['1', '2'] }] })), 'capability_scope_mismatch', 'another plan');
    assert.equal(codeOf(call({ steps: [{ step: 1, plan: { ...sum, fn: 'mean' } }] })), 'plan_malformed', 'another operation for a step');
    assert.equal(codeOf(call({ steps: [{ step: 2, plan: { op: 'compare', a: tag, cmp: 'gt', b: '10' } }, { step: 1, plan: sum }] })), 'plan_malformed', 'steps out of order');
    assert.equal(codeOf(call({ steps: [] })), 'plan_malformed', 'no step');
    assert.equal(codeOf(call({ workspace: 'prj_other' })), 'capability_scope_mismatch', 'another workspace');
    const search = (await import('./questionMask.ts')).questionMask;
    const asked = await search(world.questionCall({}, { payload: { question: 'What is owed?', spaces: [SPACE], want: 'answer' } }), deps(world), new AbortController().signal);
    assert.equal(codeOf(call({ continuation: asked.answer.continuation })), 'capability_phase_mismatch', 'a search\'s continuation');
    // The control: the plan its opening masked, its steps in order: past every check, to the dictionary of the write its tag names.
    const write = { memoryId: '7'.repeat(32), namespace: 'a'.repeat(16), space: SPACE, dictionary: ['TEST'] };
    assert.equal(codeOf(call({ writes: [write] })), 'material_unauthentic', 'the control: no form refused, the dictionary of no write\'s');
});

// @lesson -- red with the masker's guard on a plan's writes removed (calls/planCompute.ts, materialWithin): a call past the counts the core
// holds one to opened K_cont and read on, its keys and its work a function of the writes it was handed.
test('@lesson plan.compute past its writes\' counts -- MAX_COMPUTE_WRITES and one, or their dictionaries past their bytes at the most -- is refused source_too_large before any key is opened, a continuation of no form beside it', async () => {
    const world = await sealedWorld();
    const answer = await opened(world);
    const { continuation, results } = answer.computation!;
    const keys: string[] = [];
    const tag = `[AMOUNT_${'a'.repeat(16)}_1]`;
    const write = { memoryId: '7'.repeat(32), namespace: 'a'.repeat(16), space: SPACE, dictionary: ['TEST'] };
    const call = (over: Record<string, unknown>) => () => planCompute({
        workspace: WORKSPACE, continuation, currentEpoch: world.context().currentEpoch, sourceKeys: [], writes: [write], plan: answer.call.steps as unknown[],
        steps: [{ step: 1, plan: { op: 'aggregate', fn: 'sum', rows: { listed: [{ id: 'a', label: 'x', value: tag }] } } },
            { step: 2, plan: { op: 'compare', a: `[RESULT_${results}_1]`, cmp: 'gt', b: '10' } }], ...over,
    } as never, { custody: told(world.custody, keys), clock: world.clock, random });
    for (const [what, writes] of pastTheCounts(write)) {
        assert.equal(codeOf(call({ writes, continuation: 'x' })), 'source_too_large', `${what}, beside a continuation of no form`);
        assert.equal(codeOf(call({ writes })), 'source_too_large', what);
    }
    assert.equal(keys.length, 0, `no key opened: ${keys.join()}`);
    // The controls: at the counts, the continuation of no form refused; the plan's own call past the guard, its continuation opened.
    assert.equal(codeOf(call({ writes: pastTheCounts(write)[0]![1].slice(0, MAX_COMPUTE_WRITES), continuation: 'x' })), 'capability_malformed');
    assert.equal(codeOf(call({})), 'material_unauthentic', 'the control: every form read, to the dictionary of the write its tag names');
    assert.ok(keys.includes('continuation'), keys.join());
});

// @lesson -- red with plan.compute's check of the writes' and keys' Spaces removed (calls/planCompute.ts): a write of a Space the call's
// continuation does not bind is opened under its own Space's key and its value computed, a Space the client never signed read.
test('@lesson plan.compute reads no material of a Space its continuation does not bind: a write, or a source key, of another Space refused material_scope_mismatch before any Space\'s key is opened', async () => {
    const world = await sealedWorld();
    const answer = await opened(world);
    const { continuation, results } = answer.computation!;
    const keys: string[] = [];
    const ns = 'a'.repeat(16);
    const other = world.custody.mintSpaceEpochKey(WORKSPACE, 'space_other');
    // A write sealed under its Space's own key, the tag the plan names its first value: authentic, so that the Space's check alone stands.
    const write = (space: string, wrap: typeof other) => {
        const key = world.custody.openEpochKey(WORKSPACE, space, wrap, 'encrypt');
        try {
            const pieces = sealFamilyDictionary(key, wrap.counter, { workspace: WORKSPACE, space, family: '7'.repeat(32), namespace: ns },
                { tier3: [{ type: 'AMOUNT', counter: 1, value: '$5.00' }], forms: [] }, shapeOf([`[AMOUNT_${ns}_1]`], ns, true), random);
            return { memoryId: '7'.repeat(32), namespace: ns, space, dictionary: pieces.map(encodeBase64url) };
        } finally {
            key.fill(0);
        }
    };
    const call = (over: Record<string, unknown>) => () => planCompute({
        workspace: WORKSPACE, continuation, currentEpoch: world.context().currentEpoch, sourceKeys: [world.epoch], writes: [write(SPACE, world.epoch)],
        plan: answer.call.steps as unknown[], steps: [{ step: 1, plan: { op: 'aggregate', fn: 'sum', rows: { listed: [{ id: 'a', label: 'x', value: `[AMOUNT_${ns}_1]` }] } } },
            { step: 2, plan: { op: 'compare', a: `[RESULT_${results}_1]`, cmp: 'gt', b: '10' } }], ...over,
    } as never, { custody: told(world.custody, keys), clock: world.clock, random });
    assert.equal(codeOf(call({ writes: [write('space_other', other)], sourceKeys: [other] })), 'material_scope_mismatch', 'a write of another Space, its key beside it');
    // Each half alone: the write's Space with the bound Space's key alone, and a key of another Space beside the bound write.
    assert.equal(codeOf(call({ writes: [write('space_other', other)] })), 'material_scope_mismatch', 'a write of another Space');
    assert.equal(codeOf(call({ sourceKeys: [world.epoch, other] })), 'material_scope_mismatch', 'a source key of another Space');
    assert.deepEqual(keys.filter((k) => k !== 'continuation'), [], 'no key of a Space opened');
    // The control: the write of the Space the continuation binds, under its key, computed.
    assert.equal(codeOf(call({})), 'answered');
    assert.ok(keys.includes('epoch'), keys.join());
});
