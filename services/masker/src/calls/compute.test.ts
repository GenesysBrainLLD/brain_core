// The call compute on a sealed world, every value invented: each operation of the contract read where it can be, the sealed result opened
// with openComputationResult and rendered as text; the order of its checks, each refusal met before a value is read, a plan's form decided
// from its form alone, the namespaces the plan names opened and no other; and non-interference -- two maps of values under the same tags
// give the same answers but for the sealed bytes, of one length, the same refusals, and a requester steering by the answers' bytes makes
// the same plans on both --, with the positive controls that show the instrument sees a channel where there is one.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import { ANSWER_REQUEST_MS, MAX_COMPUTE_WRITES, RESULT_TAG, isComputeAnswer, type ComputeAnswer, type MaskerRefusal } from '../../../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { CodecRefused, FIXED_BYTES, openComputationResult, sealFamilyDictionary, shapeOf } from '../codec/gbc1.ts';
import type { ComputationResult } from '../codec/result.ts';
import { readAmount, sameAmount } from '../compute/amounts.ts';
import { renderResult } from '../compute/testing/render.ts';
import type { MintedWrap } from '../custody/types.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import { Prng } from '../testing/corpus/prng.ts';
import { compute, type ComputeCall } from './compute.ts';
import type { DerivedSourceWriteCall } from './derivedMask.ts';
import { questionMask } from './questionMask.ts';
import { MaskerRefused } from './refusal.ts';
import { SPACE, WORKSPACE, pastTheCounts, random, sealedWorld, told, type World } from './testing/world.ts';
import { createTurns } from './turns.ts';

const SPACE_TWO = spaceIdOf('two');
const FAMILY = 'fedcba9876543210fedcba9876543210';
const FAMILY_TWO = '1111222233334444aaaabbbbccccdddd';
const NS = '00000000000000a1';
const NS_TWO = '00000000000000b2';
/** The question's namespace and the request's results namespace, both drawn from a source fixed for the lessons: one tag, one handle on both maps. */
const FIXED = '42'.repeat(8);
const fixed = (n: number) => (n === 8 ? new Uint8Array(8).fill(0x42) : random(n));
const bytes = (text: string) => decodeBase64url(text) as Uint8Array;

/**
 * Two maps of values under the same tags, A and B, each counter of the first Space's write and of the second's, and the question's own: 100
 * against 900 and 900 against 100, 0 against a number, a surface with no digit against an amount, a negative in brackets against a percent.
 */
const FIRST: ReadonlyArray<readonly [string, string]> = [['$100.00', '$900.00'], ['$900.00', '$100.00'], ['$0.00', '$4,500.00'], ['n/a', '$250.00'],
    ['(1,234)', '12%'], ['£2.5 million', 'USD 3,000'], ['12.50 CR', '$0.50'], ['USD 3,000', 'TBD']];
const SECOND: ReadonlyArray<readonly [string, string]> = [['$75.00', '$12,000.00'], ['-$5.00', '$5.00']];
const ASKED: readonly [string, string] = ['$300', '$7.25'];
const t = (n: number) => `[AMOUNT_${NS}_${n}]`;
const t2 = (n: number) => `[AMOUNT_${NS_TWO}_${n}]`;
const q = `[AMOUNT_${FIXED}_1]`;
const listed = (...values: string[]) => ({ listed: values.map((value, i) => ({ id: `row-${i}`, label: `Row ${i}`, value })) });

type Ledger = { readonly results: ComputeAnswer[]; next: number };
const ledger = (): Ledger => ({ results: [], next: 1 });

async function computeWorld() {
    const world = await sealedWorld();
    const other = world.custody.mintSpaceEpochKey(WORKSPACE, SPACE_TWO);
    const sealWrite = (space: string, wrap: MintedWrap, family: string, namespace: string, values: readonly string[]): DerivedSourceWriteCall => {
        const key = world.custody.openEpochKey(WORKSPACE, space, wrap, 'encrypt');
        try {
            const tier3 = values.map((value, i) => ({ type: 'AMOUNT' as const, counter: i + 1, value }));
            const masked = tier3.map((v) => `[AMOUNT_${namespace}_${v.counter}]`).join(' ');
            const pieces = sealFamilyDictionary(key, wrap.counter, { workspace: WORKSPACE, space, family, namespace }, { tier3, forms: [] }, shapeOf([masked], namespace, true), random);
            return { memoryId: family, namespace, space, dictionary: pieces.map(encodeBase64url) };
        } finally {
            key.fill(0);
        }
    };
    /** A question the client signed over both Spaces, masked for an answer: its continuation, the context's epoch as given. */
    const ask = async (amount: string, want: 'answer' | 'rows' = 'answer', currentEpoch = world.epoch.counter) => {
        const call = world.questionCall({}, { payload: { question: `Which payments passed ${amount} last quarter?`, spaces: [SPACE, SPACE_TWO], want } });
        const deps = { custody: world.custody, clock: world.clock, ner: nerDouble({ names: [] }), random: fixed, turns: createTurns(1, 8) };
        return (await questionMask({ ...call, context: { ...call.context, currentEpoch } }, deps, new AbortController().signal)).answer;
    };
    const maps = await Promise.all(([0, 1] as const).map(async (m) => ({
        writes: [sealWrite(SPACE, world.epoch, FAMILY, NS, FIRST.map((pair) => pair[m])), sealWrite(SPACE_TWO, other, FAMILY_TWO, NS_TWO, SECOND.map((pair) => pair[m]))],
        continuation: (await ask(ASKED[m])).continuation,
    })));
    const deps = { custody: world.custody, clock: world.clock, random };
    const callOf = (map: 0 | 1, plan: unknown, l: Ledger, over: Partial<ComputeCall> = {}): ComputeCall => ({
        workspace: WORKSPACE, continuation: maps[map]!.continuation, currentEpoch: world.epoch.counter, epochKeys: [world.epoch], sourceKeys: [world.epoch, other],
        writes: maps[map]!.writes, results: l.results.map((r) => ({ handle: r.handle, kind: r.kind, of: r.of, families: r.families, sealed: bytes(r.sealed) })), counter: l.next, plan, ...over,
    });
    /** One computation on a map: its answer, kept in the ledger, or its refusal's code. */
    const run = (map: 0 | 1, plan: unknown, l: Ledger, over: Partial<ComputeCall> = {}): ComputeAnswer | MaskerRefusal => {
        try {
            const { answer } = compute(callOf(map, plan, l, over), deps);
            l.results.push(answer);
            l.next += 1;
            return answer;
        } catch (error) {
            if (error instanceof MaskerRefused) return error.code;
            throw error;
        }
    };
    /** A result opened as an authorized reader opens it, under the first Space's key. */
    const open = (answer: ComputeAnswer): ComputationResult => {
        const handle = RESULT_TAG.exec(answer.handle)!;
        const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
        try {
            return openComputationResult(key, { workspace: WORKSPACE, space: SPACE, namespace: handle[1]!, counter: Number(handle[2]), kind: answer.kind, of: answer.of, families: answer.families }, bytes(answer.sealed));
        } finally {
            key.fill(0);
        }
    };
    return { world, other, maps, ask, callOf, run, open, sealWrite };
}

test('@lesson every operation of the contract, read where it can be: each result opened and rendered, the question\'s own values among the operands', async () => {
    const w = await computeWorld();
    const l = ledger();
    const read = (plan: unknown, labels?: readonly string[]) => {
        const answer = w.run(0, plan, l);
        assert.ok(typeof answer !== 'string', `${JSON.stringify(plan)}: ${String(answer)}`);
        assert.ok(isComputeAnswer(answer), 'the channel\'s strict reader takes it');
        return { answer, text: renderResult(w.open(answer), labels) };
    };
    const filtered = read({ op: 'filter', rows: listed(t(1), t(2)), cmp: 'gte', threshold: '500' }, ['A', 'B']);
    assert.deepEqual([filtered.answer.handle, filtered.answer.kind, filtered.answer.of, filtered.text], [`[RESULT_${FIXED}_1]`, 'rows', 2, '[B] (unread 0 of 2)'], 'a filter gte 500 over A = 100, B = 900 gives B');
    assert.equal(read({ op: 'aggregate', fn: 'count', rows: { result: filtered.answer.handle } }).text, '1 (unread 0 of 2)', 'the count over the filter, resting on the rows it tested');
    const none = read({ op: 'filter', rows: listed(t(1), t(2)), cmp: 'gt', threshold: '10,000' });
    assert.equal(none.text, '[] (unread 0 of 2)');
    assert.equal(read({ op: 'aggregate', fn: 'mean', rows: { result: none.answer.handle } }).text, 'undefined (unread 0 of 2)', 'a mean of an empty selection');
    assert.equal(read({ op: 'ratio', values: [t(1), t(3)] }).text, 'undefined (unread 0 of 2)', 'a division by zero');
    assert.equal(read({ op: 'sum', values: [`-${t(1)}`, t(2)] }).text, '800 $ (unread 0 of 2)', 'a negative operand');
    assert.equal(read({ op: 'percent_change', values: [t(1), t(2)] }).text, '800 % (unread 0 of 2)', 'a percent change');
    assert.equal(read({ op: 'argmax', rows: listed(t(1), t(2), t(3)) }, ['A', 'B', 'C']).text, '[B] (unread 0 of 3)', 'argmax with its row');
    assert.equal(read({ op: 'sort', rows: listed(t(1), t(2), t(3)), order: 'desc' }, ['A', 'B', 'C']).text, '[B, A, C] (unread 0 of 3)', 'sort');
    const total = read({ op: 'sum', values: [t(1), t(2)] });
    const most = read({ op: 'max', values: [t(1), t(2)] });
    const less = read({ op: 'compare', a: t(1), cmp: 'lt', b: t(2) });
    assert.equal(less.text, 'yes (unread 0 of 2)');
    assert.equal(read({ op: 'choose', condition: less.answer.handle, whenTrue: total.answer.handle, whenFalse: most.answer.handle }).text, 'whenTrue: 1000 $ (unread 0 of 4)',
        'choose, resting on its condition and its branch, which it names');
    assert.equal(read({ op: 'match', left: listed(t(1), t(2), t(3)), right: listed(t(2)) }, ['A', 'B', 'C']).text, '[B] (unread 0 of 3)', 'match');
    // A chain over handles, across the two Spaces' writes: filter, then top of what it kept, then the sum of that.
    const labels = ['A', 'B', 'G', 'X'];
    const kept = read({ op: 'filter', rows: listed(t(1), t(2), t(7), t2(1)), cmp: 'gte', threshold: '50' }, labels);
    assert.equal(kept.text, '[A, B, X] (unread 0 of 4)');
    const two = read({ op: 'top', rows: { result: kept.answer.handle }, n: 2 }, labels);
    assert.deepEqual([two.answer.of, two.text], [4, '[B, A] (unread 0 of 4)'], 'its input\'s size passed on, and its counts');
    assert.equal(read({ op: 'aggregate', fn: 'sum', rows: { result: two.answer.handle } }).text, '1000 $ (unread 0 of 4)');
    assert.equal(read({ op: 'sum', values: [t(1), t(4)] }).text, '100 $ (unread 1 of 2)', 'an unread value left out and counted');
    assert.equal(read({ op: 'compare', a: q, cmp: 'gt', b: '200' }).text, 'yes (unread 0 of 2)', 'the question\'s value, from its continuation');
    assert.deepEqual(l.results.map((r) => RESULT_TAG.exec(r.handle)![2]), l.results.map((_, i) => String(i + 1)), 'each result its number in the request');
});

test('@lesson the operations\' edges: units that do not agree, a whole read as written, the arithmetic\'s counts, a choice laid over the larger input', async () => {
    const w = await computeWorld();
    const l = ledger();
    const text = (plan: unknown, labels?: readonly string[]) => {
        const answer = w.run(0, plan, l);
        assert.ok(typeof answer !== 'string', `${JSON.stringify(plan)}: ${String(answer)}`);
        return renderResult(w.open(answer), labels);
    };
    assert.equal(text({ op: 'sum', values: [t(1), t(6)] }), 'undefined (unread 0 of 2)', 'dollars and pounds: no sum');
    assert.equal(text({ op: 'sum', values: [t(6), '1,000'] }), '2501000 GBP (unread 0 of 2)', 'a magnitude, a plain number beside');
    assert.equal(text({ op: 'sum', values: [t(1), t(8)] }), '3100 USD (unread 0 of 2)', 'a code makes the dollar sign precise');
    assert.equal(text({ op: 'abs', values: [t(5)] }), '1234 (unread 0 of 1)', 'a negative in brackets');
    assert.equal(text({ op: 'difference', values: [t(2), t(1), t(4)] }), '800 $ (unread 1 of 3)', 'the first minus the rest read');
    assert.equal(text({ op: 'difference', values: [t(4), t(1)] }), 'undefined (unread 1 of 2)', 'no first, no difference');
    assert.equal(text({ op: 'ratio', values: [t(2), t(1)] }), '9 (unread 0 of 2)', 'a ratio of one unit is a number');
    assert.equal(text({ op: 'product', values: [t(1), '3'] }), '300 $ (unread 0 of 2)');
    assert.equal(text({ op: 'mean', values: [t(1), t(2), t(3)] }), `${1000 / 3} $ (unread 0 of 3)`);
    assert.equal(text({ op: 'min', values: [t2(2), t2(1)] }), '-5 $ (unread 0 of 2)', 'a minus before the sign');
    assert.equal(text({ op: 'bottom', rows: listed(t(1), t(2), t(3), t(4)), n: 2 }, ['A', 'B', 'C', 'D']), '[C, A] (unread 1 of 4)');
    assert.equal(text({ op: 'argmin', rows: listed(t(1), t(2), t(4)) }, ['A', 'B', 'D']), '[A] (unread 1 of 3)');
    assert.equal(text({ op: 'sort', rows: listed(t(1), t(6)), order: 'asc' }), '[] (unread 2 of 2)', 'no order across two currencies: no row read whole');
    assert.equal(text({ op: 'aggregate', fn: 'max', rows: listed(t(1), t(2), t(4)) }), '900 $ (unread 1 of 3)');
    assert.equal(text({ op: 'aggregate', fn: 'min', rows: listed(t(4)) }), 'undefined (unread 1 of 1)');
    assert.equal(text({ op: 'compare', a: t(4), cmp: 'eq', b: '0' }), 'undefined (unread 1 of 2)', 'a side unread');
    assert.equal(text({ op: 'compare', a: t(3), cmp: 'eq', b: '0' }), 'yes (unread 0 of 2)');
    assert.equal(text({ op: 'compare', a: t(1), cmp: 'ne', b: t(6) }), 'undefined (unread 0 of 2)', 'two currencies');
    // A choice of two rows results of different sizes: the one chosen, laid over the larger.
    const small = w.run(0, { op: 'sort', rows: listed(t(1), t(2)), order: 'asc' }, l) as ComputeAnswer;
    const large = w.run(0, { op: 'sort', rows: listed(t(1), t(2), t(3)), order: 'asc' }, l) as ComputeAnswer;
    const yes = w.run(0, { op: 'compare', a: t(2), cmp: 'gt', b: t(1) }, l) as ComputeAnswer;
    const chosen = w.run(0, { op: 'choose', condition: yes.handle, whenTrue: small.handle, whenFalse: large.handle }, l) as ComputeAnswer;
    assert.deepEqual([chosen.kind, chosen.of], ['rows', 3]);
    assert.equal(renderResult(w.open(chosen), ['A', 'B', 'C']), 'whenTrue: [A, B] (unread 0 of 2)');
    const undecided = w.run(0, { op: 'compare', a: t(4), cmp: 'gt', b: t(1) }, l) as ComputeAnswer;
    assert.equal(text({ op: 'choose', condition: undecided.handle, whenTrue: small.handle, whenFalse: large.handle }), '[] (unread 3 of 3)', 'a condition undefined: no row read whole');
});

// @lesson -- red with a choice of numbers or of yes and no sealed with no branch (compute/evaluate.ts, choose): its value could not be told
// of the condition's yes from its no, nor a result its branch left undefined from one whose condition was not defined.
test('@lesson a choice of numbers and one of yes and no name the branch they took, a result its branch left undefined names it too, one on a condition not defined none, each with what it read', async () => {
    const w = await computeWorld();
    const l = ledger();
    const run = (plan: unknown) => w.run(0, plan, l) as ComputeAnswer;
    const text = (plan: unknown) => renderResult(w.open(run(plan)));
    const [yes, no, undecided] = [run({ op: 'compare', a: t(2), cmp: 'gt', b: t(1) }), run({ op: 'compare', a: t(1), cmp: 'gt', b: t(2) }), run({ op: 'compare', a: t(4), cmp: 'gt', b: t(1) })];
    const total = run({ op: 'sum', values: [t(1), t(2)] });
    const none = run({ op: 'difference', values: [t(4), t(1)] });
    assert.equal(text({ op: 'choose', condition: yes.handle, whenTrue: total.handle, whenFalse: none.handle }), 'whenTrue: 1000 $ (unread 0 of 4)');
    assert.equal(text({ op: 'choose', condition: no.handle, whenTrue: total.handle, whenFalse: none.handle }), 'whenFalse: undefined (unread 1 of 4)', 'its branch left it undefined');
    assert.equal(text({ op: 'choose', condition: undecided.handle, whenTrue: total.handle, whenFalse: none.handle }), 'undefined (unread 1 of 2)', 'a condition not defined: no branch');
    assert.equal(text({ op: 'choose', condition: yes.handle, whenTrue: no.handle, whenFalse: yes.handle }), 'whenTrue: no (unread 0 of 4)');
    assert.equal(text({ op: 'choose', condition: no.handle, whenTrue: yes.handle, whenFalse: undecided.handle }), 'whenFalse: undefined (unread 1 of 4)');
    assert.equal(text({ op: 'sum', values: [run({ op: 'choose', condition: yes.handle, whenTrue: total.handle, whenFalse: total.handle }).handle, t(1)] }), '1100 $ (unread 0 of 2)',
        'an operation on a choice\'s result names none of its own');
});

// @lesson -- red with the plan's form read after the dictionaries were opened (calls/compute.ts): a malformed plan beside a source no key
// opens is refused material_unauthentic, an error a value's material decides.
test('@lesson the order of a computation\'s refusals, each before any value is read: the continuation, the workspace, the Spaces, the epoch, then the plan\'s form; a malformed plan beside an unopenable dictionary is plan_malformed', async () => {
    const w = await computeWorld();
    const good = { op: 'sum', values: [t(1), t2(1)] };
    const bad = { op: 'ratio', values: [t(1)] };
    const third = w.world.custody.mintSpaceEpochKey(WORKSPACE, 'space_three');
    const garbled = { ...w.maps[0].writes[0]!, dictionary: w.maps[0].writes[0]!.dictionary.map((piece) => { const b = bytes(piece); b[40] = (b[40] as number) ^ 0xff; return encodeBase64url(b); }) };
    const rows = await w.ask(ASKED[0], 'rows');
    const later = await w.ask(ASKED[0], 'answer', 3);
    const code = (plan: unknown, over: Partial<ComputeCall>) => { const out = w.run(0, plan, ledger(), over); return typeof out === 'string' ? out : 'answered'; };
    const cases: ReadonlyArray<readonly [string, Partial<ComputeCall>, MaskerRefusal | 'answered']> = [
        ['a search for rows\' continuation', { continuation: rows.continuation }, 'capability_phase_mismatch'],
        ['a continuation of no form', { continuation: 'x' }, 'capability_malformed'],
        ['another workspace', { workspace: 'prj_other' }, 'capability_scope_mismatch'],
        ['a write of a Space the continuation does not bind', { writes: [w.maps[0].writes[0]!, { ...w.maps[0].writes[1]!, space: 'space_three' }] }, 'material_scope_mismatch'],
        ['a source key of a Space it does not bind', { sourceKeys: [w.world.epoch, w.other, third] }, 'material_scope_mismatch'],
        ['a key to seal of its second Space', { epochKeys: [w.other] }, 'material_scope_mismatch'],
        ['no epoch', { currentEpoch: undefined }, 'epoch_context_missing'],
        ['an epoch older than the continuation\'s', { continuation: later.continuation, currentEpoch: 2 }, 'epoch_rollback'],
        ['the continuation\'s epoch, not the wraps\'', { continuation: later.continuation, currentEpoch: 3 }, 'epoch_not_current'],
    ];
    for (const [what, over, expected] of cases) {
        assert.equal(code(good, over), expected, what);
        // The same defect beside a malformed plan: the earlier check speaks, the plan's form never read before it.
        if (expected !== 'epoch_not_current') assert.equal(code(bad, over), expected, `${what}, the plan malformed too`);
    }
    assert.equal(code(bad, { continuation: later.continuation, currentEpoch: 3 }), 'plan_malformed', 'the plan\'s form before the key to seal');
    assert.equal(code(bad, { writes: [garbled, w.maps[0].writes[1]!] }), 'plan_malformed', 'a malformed plan beside a dictionary no key opens');
    assert.equal(code(good, { writes: [garbled, w.maps[0].writes[1]!] }), 'material_unauthentic', 'the control: the plan read, the dictionary opened, refused');
    assert.equal(code(good, {}), 'answered', 'the control: the honest call');
    const [h, n, c, tag] = w.maps[0].continuation.split('.') as [string, string, string, string];
    const flipped = bytes(c);
    flipped[0] = (flipped[0] as number) ^ 1;
    assert.equal(code(good, { continuation: `${h}.${n}.${encodeBase64url(flipped)}.${tag}` }), 'capability_unauthentic');
    w.world.clock.advance((ANSWER_REQUEST_MS / 1000 + 2) * 1000);
    assert.equal(code(good, {}), 'capability_expired', 'past the answer\'s deadline and its grace');
});

// @lesson -- red with the masker's guard on a computation's writes removed (calls/compute.ts, materialWithin): a call past the counts the
// core holds one to opened K_cont and read on, its keys and its work a function of the writes it was handed.
test('@lesson a computation past its writes\' counts -- MAX_COMPUTE_WRITES and one, or their dictionaries past their bytes at the most -- is refused source_too_large before any key is opened, a continuation of no form beside it', async () => {
    const w = await computeWorld();
    const opened: string[] = [];
    const deps = { custody: told(w.world.custody, opened), clock: w.world.clock, random };
    const code = (over: Partial<ComputeCall>) => { try { compute(w.callOf(0, { op: 'sum', values: [t(1)] }, ledger(), over), deps); return 'answered'; } catch (e) { return e instanceof MaskerRefused ? e.code : String(e); } };
    for (const [what, writes] of pastTheCounts(w.maps[0].writes[0]!)) {
        assert.equal(code({ writes, continuation: 'x' }), 'source_too_large', `${what}, beside a continuation of no form`);
        assert.equal(code({ writes }), 'source_too_large', what);
    }
    assert.equal(opened.length, 0, `no key opened: ${opened.join()}`);
    // The controls: at the counts, the continuation of no form refused; the honest call opens its keys and answers.
    const at = pastTheCounts(w.maps[0].writes[0]!)[0]![1].slice(0, MAX_COMPUTE_WRITES);
    assert.equal(code({ writes: at, continuation: 'x' }), 'capability_malformed');
    assert.equal(code({}), 'answered');
    assert.ok(opened.includes('continuation') && opened.includes('epoch'), opened.join());
});

test('@lesson a plan\'s form, read from the form alone: each member of its grammar, each handle an earlier result of the kind its place takes, the results of this request only, the counter past them, plain numbers alone none of the masker\'s', async () => {
    const w = await computeWorld();
    const l = ledger();
    const rowsResult = w.run(0, { op: 'sort', rows: listed(t(1), t(2)), order: 'asc' }, l) as ComputeAnswer;
    const numberResult = w.run(0, { op: 'sum', values: [t(1)] }, l) as ComputeAnswer;
    const booleanResult = w.run(0, { op: 'compare', a: t(1), cmp: 'gt', b: '1' }, l) as ComputeAnswer;
    assert.deepEqual([rowsResult.kind, numberResult.kind, booleanResult.kind], ['rows', 'number', 'boolean']);
    const code = (plan: unknown, over: Partial<ComputeCall> = {}) => { const out = w.run(0, plan, { results: [...l.results], next: l.next }, over); return typeof out === 'string' ? out : 'answered'; };
    const row = (value: string, id = 'r', label = 'L') => ({ id, label, value });
    const malformed: ReadonlyArray<readonly [string, unknown]> = [
        ['an operation of no name', { op: 'median', values: [t(1)] }], ['a member more', { op: 'sum', values: [t(1)], note: 'x' }], ['no values', { op: 'sum', values: [] }],
        ['a ratio of three', { op: 'ratio', values: [t(1), t(2), t(3)] }], ['a percent change of one', { op: 'percent_change', values: [t(1)] }],
        ['an abs of two', { op: 'abs', values: [t(1), t(2)] }], ['past 2,000 operands', { op: 'sum', values: Array.from({ length: 2001 }, () => t(1)) }],
        ['an amount of no tag', { op: 'sum', values: ['$100.00'] }], ['a tag of no amount', { op: 'sum', values: [`[ADDRESS_${NS}_1]`] }],
        ['a tag of no namespace given', { op: 'sum', values: ['[AMOUNT_00000000000000ff_1]'] }], ['two signs', { op: 'sum', values: [`--${t(1)}`] }],
        ['a sign before a handle', { op: 'sum', values: [`-${numberResult.handle}`] }], ['a handle of no result', { op: 'sum', values: [`[RESULT_${FIXED}_9]`] }],
        ['rows where a number goes', { op: 'sum', values: [rowsResult.handle] }], ['a number where rows go', { op: 'aggregate', fn: 'sum', rows: { result: numberResult.handle } }],
        ['a condition of no boolean', { op: 'choose', condition: numberResult.handle, whenTrue: numberResult.handle, whenFalse: numberResult.handle }],
        ['a choice of two kinds', { op: 'choose', condition: booleanResult.handle, whenTrue: numberResult.handle, whenFalse: rowsResult.handle }],
        ['a comparator of no name', { op: 'filter', rows: listed(t(1)), cmp: 'over', threshold: '1' }], ['an order of no name', { op: 'sort', rows: listed(t(1)), order: 'up' }],
        ['an aggregate of no name', { op: 'aggregate', fn: 'median', rows: listed(t(1)) }], ['n of 0', { op: 'top', rows: listed(t(1)), n: 0 }],
        ['n past 2,000', { op: 'top', rows: listed(t(1)), n: 2001 }], ['n not whole', { op: 'bottom', rows: listed(t(1)), n: 1.5 }],
        ['no rows listed', { op: 'argmax', rows: { listed: [] } }], ['an id twice', { op: 'argmax', rows: { listed: [row(t(1), 'a'), row(t(2), 'a')] } }],
        ['an empty id', { op: 'argmax', rows: { listed: [row(t(1), '')] } }], ['an id of 121 units', { op: 'argmax', rows: { listed: [row(t(1), 'i'.repeat(121))] } }],
        ['a label of 401 units', { op: 'argmax', rows: { listed: [row(t(1), 'r', 'l'.repeat(401))] } }], ['a row member more', { op: 'argmax', rows: { listed: [{ ...row(t(1)), note: 1 }] } }],
        ['rows both listed and a result', { op: 'argmax', rows: { listed: [row(t(1))], result: rowsResult.handle } }],
        ['plain numbers alone', { op: 'sum', values: ['100', '900'] }], ['a filter of plain rows and threshold', { op: 'filter', rows: listed('1', '2'), cmp: 'gt', threshold: '1' }],
        ['a comparison of plain numbers', { op: 'compare', a: '1', cmp: 'lt', b: '2' }], ['a match of plain rows', { op: 'match', left: listed('1'), right: listed('1') }],
        ['a count of plain rows', { op: 'aggregate', fn: 'count', rows: listed('1', '2') }], ['no plan', 7],
    ];
    for (const [what, plan] of malformed) assert.equal(code(plan), 'plan_malformed', what);
    // A member no operation reads, beside each operation's own and beside `listed`: the masker's own reading refuses it, each plan answered
    // without it. End to end the core's key check stands first and would hide this one's loss.
    const more = (form: Readonly<Record<string, unknown>>) => ({ ...form, distinct: 'Lot' });
    const forms: ReadonlyArray<readonly [string, Readonly<Record<string, unknown>>]> = [
        ['filter', { op: 'filter', rows: listed(t(1)), cmp: 'gt', threshold: '1' }], ['top', { op: 'top', rows: listed(t(1)), n: 1 }],
        ['bottom', { op: 'bottom', rows: listed(t(1)), n: 1 }], ['argmax', { op: 'argmax', rows: listed(t(1)) }], ['argmin', { op: 'argmin', rows: listed(t(1)) }],
        ['sort', { op: 'sort', rows: listed(t(1)), order: 'asc' }], ['aggregate', { op: 'aggregate', fn: 'sum', rows: listed(t(1)) }],
        ['compare', { op: 'compare', a: t(1), cmp: 'gt', b: '1' }],
        ['choose', { op: 'choose', condition: booleanResult.handle, whenTrue: numberResult.handle, whenFalse: numberResult.handle }],
        ['match', { op: 'match', left: listed(t(1)), right: listed(t(2)) }], ['arithmetic', { op: 'difference', values: [t(1), t(2)] }],
    ];
    const extra = [...forms.map(([what, form]) => [what, form, more(form)] as const),
        ['beside listed', { op: 'argmax', rows: listed(t(1)) }, { op: 'argmax', rows: more(listed(t(1))) }] as const];
    assert.deepEqual(extra.map(([what, form]) => [what, code(form)]), extra.map(([what]) => [what, 'answered']), 'each plan as its grammar writes it');
    assert.deepEqual(extra.map(([what, , form]) => [what, code(form)]), extra.map(([what]) => [what, 'plan_malformed']), 'each with a member no operation reads');
    assert.equal(code({ op: 'sum', values: [t(1)] }, { counter: 3 }), 'plan_malformed', 'a counter not past the results');
    assert.equal(code({ op: 'sum', values: [t(1)] }, { counter: 1_000_000 }), 'plan_malformed', 'a counter past the handle\'s grammar');
    const strangers = [...l.results, { ...numberResult, handle: '[RESULT_00000000000000cc_1]' }].map((r) => ({ handle: r.handle, kind: r.kind, of: r.of, families: r.families, sealed: bytes(r.sealed) }));
    assert.equal(code({ op: 'sum', values: [t(1)] }, { results: strangers }), 'capability_scope_mismatch', 'a result of another request');
    assert.equal(code({ op: 'sum', values: [t(1)] }, { writes: [w.maps[0].writes[0]!, { ...w.maps[0].writes[1]!, namespace: NS }] }), 'plan_malformed', 'two writes of one namespace');
    assert.equal(code({ op: 'sum', values: [t(1)] }, { writes: [w.maps[0].writes[0]!, { ...w.maps[0].writes[1]!, namespace: FIXED }] }), 'plan_malformed', 'a write of the question\'s namespace');
    // The controls: each form's edge, read.
    for (const plan of [{ op: 'sum', values: Array.from({ length: 2000 }, () => t(1)) }, { op: 'top', rows: listed(t(1)), n: 2000 }, { op: 'sum', values: [t(1), '1,000', numberResult.handle] },
        { op: 'argmax', rows: { listed: [row(t(1), 'i'.repeat(120), 'l'.repeat(400))] } }, { op: 'aggregate', fn: 'count', rows: { result: rowsResult.handle } },
        { op: 'choose', condition: booleanResult.handle, whenTrue: rowsResult.handle, whenFalse: rowsResult.handle }]) {
        assert.equal(code(plan), 'answered', JSON.stringify(plan).slice(0, 80));
    }
});

test('@lesson only what the plan names is opened: a write it does not name is never opened, whatever its dictionary; an earlier result handed back under another kind, size or families, or touched, fails its tag', async () => {
    const w = await computeWorld();
    const l = ledger();
    const junk = { ...w.maps[0].writes[0]!, dictionary: ['A'.repeat(88)] };
    const answered = w.run(0, { op: 'sum', values: [t2(1), t2(2)] }, l, { writes: [junk, w.maps[0].writes[1]!] });
    assert.ok(typeof answered !== 'string', `the first Space's write never opened: ${String(answered)}`);
    assert.equal(renderResult(w.open(answered)), '70 $ (unread 0 of 2)');
    assert.equal(w.run(0, { op: 'sum', values: [t(1)] }, l, { writes: [junk, w.maps[0].writes[1]!] }), 'material_unauthentic', 'the control: named, opened, refused');
    const sorted = w.run(0, { op: 'sort', rows: listed(t(1), t(2)), order: 'asc' }, l) as ComputeAnswer;
    const handedBack = (over: Partial<ComputeAnswer>) => l.results.map((r) => (r.handle === sorted.handle ? { ...r, ...over } : r))
        .map((r) => ({ handle: r.handle, kind: r.kind, of: r.of, families: r.families, sealed: bytes(r.sealed) }));
    const plan = { op: 'aggregate', fn: 'sum', rows: { result: sorted.handle } };
    assert.equal(w.run(0, plan, { results: [...l.results], next: l.next }, { results: handedBack({ of: 3 }) }), 'material_unauthentic', 'another size');
    assert.equal(w.run(0, plan, { results: [...l.results], next: l.next }, { results: handedBack({ families: [] }) }), 'material_unauthentic', 'other families: none read');
    const flipped = bytes(sorted.sealed);
    flipped[40] = (flipped[40] as number) ^ 1;
    assert.equal(w.run(0, plan, { results: [...l.results], next: l.next }, { results: handedBack({ sealed: encodeBase64url(flipped) }) }), 'material_unauthentic', 'touched');
    const sum = w.run(0, plan, { results: [...l.results], next: l.next });
    assert.ok(typeof sum !== 'string' && renderResult(w.open(sum)) === '1000 $ (unread 0 of 2)', 'the control: as answered');
});

// @lesson -- red with a result's families left out of its sealed context, or with those of the results it reads left out
// (calls/compute.ts): a maximum over an amounts' filter rendered where the amounts may not leave.
test('@lesson a result names the families its plan read, bound in its sealed context: an amount where an operand is a tag, and every family of the results it reads -- a maximum over the rows of an amounts\' filter an amount too --; opened under none, it fails its tag', async () => {
    const w = await computeWorld();
    const l = ledger();
    const filtered = w.run(0, { op: 'filter', rows: listed(t(1), t(2)), cmp: 'gt', threshold: '10' }, l) as ComputeAnswer;
    const most = w.run(0, { op: 'aggregate', fn: 'max', rows: { result: filtered.handle } }, l) as ComputeAnswer;
    const summed = w.run(0, { op: 'sum', values: [t(1), '1,000'] }, l) as ComputeAnswer;
    assert.deepEqual([filtered.families, most.families, summed.families], [['AMOUNT'], ['AMOUNT'], ['AMOUNT']]);
    assert.equal(renderResult(w.open(most)), renderResult(w.open(most)), 'the control: opened under its own families');
    const key = w.world.custody.openEpochKey(WORKSPACE, SPACE, w.world.epoch, 'decrypt');
    try {
        const handle = RESULT_TAG.exec(most.handle)!;
        assert.throws(() => openComputationResult(key, { workspace: WORKSPACE, space: SPACE, namespace: handle[1]!, counter: Number(handle[2]), kind: most.kind, of: most.of, families: [] },
            bytes(most.sealed)), (error: unknown) => error instanceof CodecRefused, 'under no family');
    } finally {
        key.fill(0);
    }
});

// @lesson -- a computation that opened a write's forms read a page's surfaces and its registry, which no operation needs.
test('@lesson a computation opens no form: a write whose forms hold a page\'s registry, a forms piece past the first garbled, gives the same amounts', async () => {
    const w = await computeWorld();
    const key = w.world.custody.openEpochKey(WORKSPACE, SPACE, w.world.epoch, 'encrypt');
    const id = 'c3178abc5bb4c827';
    const forms = Array.from({ length: 30 }, (_, k) => ({ id, form: `Ilsabet Corrow of the ward ${k}` }));
    const page = { tier3: FIRST.map((pair, i) => ({ type: 'AMOUNT' as const, counter: i + 1, value: pair[0] })), forms,
        occurrences: forms.map((_, k) => ({ id, place: k, linked: k > 0, detected: 'PERSON' as const })), urlWritings: [{ writing: id, inPlaceOf: '2bb06623dc5f1347' }] };
    const masked = [...forms.map(() => `[PERSON_${id}]`), ...page.tier3.map((v) => t(v.counter))].join(' ');
    const pieces = sealFamilyDictionary(key, w.world.epoch.counter, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: NS }, page, shapeOf([masked], NS, true), random, FIXED_BYTES + 512);
    key.fill(0);
    assert.ok(pieces.length >= 3, `two pieces of forms at least, then the values: ${pieces.length}`);
    const garbled = pieces.map((p, i) => { if (i !== 1) return p; const c = Uint8Array.from(p); c[FIXED_BYTES] = (c[FIXED_BYTES] as number) ^ 0xff; return c; });
    const write = { ...w.maps[0].writes[0]!, dictionary: garbled.map(encodeBase64url) };
    const answer = w.run(0, { op: 'sum', values: [t(1), t(2)] }, ledger(), { writes: [write, w.maps[0].writes[1]!] });
    assert.ok(typeof answer !== 'string', `the values read, no form opened: ${String(answer)}`);
    assert.equal(renderResult(w.open(answer)), '1000 $ (unread 0 of 2)');
    // The control: its first piece, which says where the forms end, garbled, the write is refused.
    const first = { ...write, dictionary: [encodeBase64url(garbled[1]!), ...write.dictionary.slice(1)] };
    assert.equal(w.run(0, { op: 'sum', values: [t(1), t(2)] }, ledger(), { writes: [first, w.maps[0].writes[1]!] }), 'material_unauthentic');
});

/** What non-interference compares: a refusal's code, or the whole answer, every member as answered but the sealed bytes, by their length. */
const publicOf = (out: ComputeAnswer | MaskerRefusal) => (typeof out === 'string' ? { refusal: out } : { ...out, sealed: out.sealed.length });

/** Every operation, each comparator and function, over both maps' pairs of values, and chains of them over the handles before. */
function plansOver(handles: (kind: 'number' | 'boolean' | 'rows') => readonly string[]): unknown[] {
    const pairs = [[t(1), t(2)], [t(3), t(1)], [t(4), t(1)], [t(5), t(1)], [t(6), t(8)], [q, t(1)], [t2(1), t2(2)], [t(7), q]];
    const plans: unknown[] = [];
    for (const [a, b] of pairs) {
        for (const op of ['sum', 'mean', 'min', 'max', 'difference', 'ratio', 'product', 'percent_change']) plans.push({ op, values: [a, b] });
        plans.push({ op: 'abs', values: [a] }, { op: 'sum', values: [`-${a}`, b] });
        for (const cmp of ['gt', 'gte', 'lt', 'lte', 'eq', 'ne']) plans.push({ op: 'compare', a, cmp, b });
    }
    const every = [t(1), t(2), t(3), t(4), t(5), t(6), t(7), t(8), t2(1), t2(2), q];
    for (const cmp of ['gt', 'gte', 'lt', 'lte', 'eq', 'ne']) for (const threshold of ['500', t(3), q]) plans.push({ op: 'filter', rows: listed(...every), cmp, threshold });
    plans.push({ op: 'top', rows: listed(...every), n: 3 }, { op: 'bottom', rows: listed(...every), n: 2 }, { op: 'argmax', rows: listed(...every) }, { op: 'argmin', rows: listed(...every) },
        { op: 'sort', rows: listed(...every), order: 'asc' }, { op: 'sort', rows: listed(t(1), t(2), t(3), t2(1)), order: 'desc' }, { op: 'match', left: listed(...every), right: listed(t(2), t2(1)) });
    for (const fn of ['count', 'sum', 'mean', 'min', 'max']) plans.push({ op: 'aggregate', fn, rows: listed(...every) }, { op: 'aggregate', fn, rows: listed(t(1), t(2), t(3)) });
    for (const result of handles('rows')) {
        plans.push({ op: 'top', rows: { result }, n: 1 }, { op: 'filter', rows: { result }, cmp: 'lt', threshold: t(2) }, { op: 'aggregate', fn: 'sum', rows: { result } },
            { op: 'match', left: { result }, right: listed(t(1)) });
    }
    for (const value of handles('number')) plans.push({ op: 'sum', values: [value, t(1)] }, { op: 'compare', a: value, cmp: 'gt', b: '0' });
    const [yes, no] = handles('boolean');
    const numbers = handles('number');
    const rows = handles('rows');
    if (yes !== undefined && no !== undefined && numbers.length > 1 && rows.length > 1) {
        plans.push({ op: 'choose', condition: yes, whenTrue: numbers[0], whenFalse: numbers[1] }, { op: 'choose', condition: no, whenTrue: rows[0], whenFalse: rows[1] });
    }
    // Plans of no form, refused on either map alike; and a tag no value stands behind, unread on either.
    plans.push({ op: 'ratio', values: [t(1)] }, { op: 'sum', values: ['1', '2'] }, { op: 'top', rows: listed(t(1)), n: 0 }, { op: 'sum', values: [t(9)] });
    return plans;
}

// @lesson -- red with the answer carrying a function of a value (calls/compute.ts): a rows result answered the selection's size as its
// `of`, and the two maps' answers differed -- what the model reads of a result told it how many rows a value let through.
test('@lesson non-interference: two maps of values under the same tags give every operation and every chain the same answer but for the sealed bytes, of one length, and the same refusals', async () => {
    const w = await computeWorld();
    const [la, lb] = [ledger(), ledger()];
    const handlesOf = (l: Ledger) => (kind: 'number' | 'boolean' | 'rows') => l.results.filter((r) => r.kind === kind).map((r) => r.handle).slice(-3);
    let differing = 0;
    for (const round of [0, 1, 2]) {
        for (const plan of plansOver(handlesOf(la))) {
            const [a, b] = [w.run(0, plan, la), w.run(1, plan, lb)];
            assert.deepEqual(publicOf(a), publicOf(b), `round ${round}: ${JSON.stringify(plan).slice(0, 160)}`);
            if (typeof a !== 'string' && typeof b !== 'string' && renderResult(w.open(a)) !== renderResult(w.open(b))) differing += 1;
        }
    }
    assert.ok(la.results.length > 300, `the plans answered: ${la.results.length}`);
    assert.ok(differing > 100, `the maps' results differ behind the same answers: ${differing}`);
    assert.deepEqual(la.results.map((r) => r.handle), lb.results.map((r) => r.handle));
    // A choice the two maps decide apart, 100 < 900 against 900 < 100, between rows inputs of two sizes: one answer, the branch private.
    const branches: string[] = [];
    for (const plan of [{ op: 'sort', rows: listed(t(1), t(2)), order: 'asc' }, { op: 'filter', rows: listed(t(3), t(2), t2(1)), cmp: 'gte', threshold: '50' },
        { op: 'compare', a: t(1), cmp: 'lt', b: t(2) }]) assert.deepEqual(publicOf(w.run(0, plan, la)), publicOf(w.run(1, plan, lb)));
    const [two, three, decides] = la.results.slice(-3).map((r) => r.handle);
    const choice = { op: 'choose', condition: decides, whenTrue: two, whenFalse: three };
    const [a, b] = [w.run(0, choice, la), w.run(1, choice, lb)];
    assert.deepEqual(publicOf(a), publicOf(b), 'the choice\'s answer, one on both maps');
    assert.deepEqual([(a as ComputeAnswer).kind, (a as ComputeAnswer).of], ['rows', 3], 'its size the larger input\'s');
    for (const answer of [a, b]) branches.push(String((w.open(answer as ComputeAnswer) as Extract<ComputationResult, { kind: 'rows' }>).branch));
    assert.deepEqual(branches, ['whenTrue', 'whenFalse'], 'the branches the maps took, apart behind it');
});

test('@lesson the positive controls: an answer that carries a selection\'s size, or the rows it chose, differs between the two maps -- the instrument sees a channel where there is one', async () => {
    const w = await computeWorld();
    const [la, lb] = [ledger(), ledger()];
    const leaky = (answer: ComputeAnswer | MaskerRefusal, opened: (a: ComputeAnswer) => ComputationResult) => {
        if (typeof answer === 'string' || answer.kind !== 'rows') return publicOf(answer);
        const result = opened(answer) as Extract<ComputationResult, { kind: 'rows' }>;
        return { ...publicOf(answer), of: result.rows.filter((r) => r.selected).length, chosen: result.rows.flatMap((r, i) => (r.selected ? [i] : [])).join() };
    };
    const plan = { op: 'filter', rows: listed(t(1), t(2), t(3), t(4)), cmp: 'gte', threshold: '200' };
    const [a, b] = [w.run(0, plan, la), w.run(1, plan, lb)];
    assert.deepEqual(publicOf(a), publicOf(b), 'the answers themselves alike');
    assert.notDeepEqual(leaky(a, w.open), leaky(b, w.open), 'their selection\'s size and rows told apart');
});

/** A requester: each next plan chosen by a seeded source and by the last answer's bytes -- its kind, its size, its sealed length, its refusal. */
function requester(w: Awaited<ReturnType<typeof computeWorld>>, map: 0 | 1, seed: string, steps: number, sees: (out: ComputeAnswer | MaskerRefusal) => unknown): string[] {
    const prng = new Prng(seed);
    const l = ledger();
    const plans: string[] = [];
    const every = [t(1), t(2), t(3), t(4), t(5), t(6), t(7), t(8), t2(1), t2(2), q, '500', '-12.5', '0'];
    const pick = <T>(list: readonly T[]): T => list[prng.int(list.length)] as T;
    const ofKind = (kind: string) => l.results.filter((r) => r.kind === kind).map((r) => r.handle);
    let last: unknown = null;
    for (let step = 0; step < steps; step++) {
        const steer = [...JSON.stringify(last)].reduce((h, ch) => (h * 31 + (ch.codePointAt(0) as number)) >>> 0, 7);
        const choice = (prng.int(1000) + steer) % 9;
        const numbers = ofKind('number');
        const rows = ofKind('rows');
        const booleans = ofKind('boolean');
        const operand = () => (numbers.length > 0 && prng.chance(0.2) ? pick(numbers) : pick(every));
        const input = () => (rows.length > 0 && prng.chance(0.4) ? { result: pick(rows) } : listed(...Array.from({ length: 1 + prng.int(5) }, () => pick(every.slice(0, 11)))));
        const plans9: Array<() => unknown> = [
            () => ({ op: pick(['sum', 'mean', 'min', 'max', 'difference', 'product']), values: Array.from({ length: 1 + prng.int(4) }, operand) }),
            () => ({ op: pick(['ratio', 'percent_change']), values: [operand(), operand()] }),
            () => ({ op: 'filter', rows: input(), cmp: pick(['gt', 'gte', 'lt', 'lte', 'eq', 'ne']), threshold: operand() }),
            () => ({ op: pick(['top', 'bottom']), rows: input(), n: 1 + prng.int(4) }),
            () => ({ op: pick(['argmax', 'argmin', 'sort']), rows: input(), ...(prng.chance(0.5) ? { order: 'asc' } : {}) }),
            () => ({ op: 'aggregate', fn: pick(['count', 'sum', 'mean', 'min', 'max']), rows: input() }),
            () => ({ op: 'compare', a: operand(), cmp: pick(['gt', 'lt', 'eq']), b: operand() }),
            () => (booleans.length > 0 && numbers.length > 1 ? { op: 'choose', condition: pick(booleans), whenTrue: pick(numbers), whenFalse: pick(numbers) } : { op: 'abs', values: [operand()] }),
            () => ({ op: 'ratio', values: [operand()] }),
        ];
        const plan = (plans9[choice] as () => unknown)();
        plans.push(JSON.stringify(plan));
        last = sees(w.run(map, plan, l));
    }
    return plans;
}

// @lesson -- red with a refusal that depends on a value (calls/compute.ts): a plan naming a surface the reader cannot read is refused
// plan_malformed on one map and answered on the other, and a requester steering by the refusal parts the two.
test('@lesson a requester that chooses each next plan from the last answer\'s bytes -- its kind, size, sealed length, refusal -- makes the same plans on both maps over 200 steps; one that sees a selection\'s size does not', async () => {
    const w = await computeWorld();
    const [a, b] = [requester(w, 0, 'compute-requester', 200, publicOf), requester(w, 1, 'compute-requester', 200, publicOf)];
    assert.equal(a.length, 200);
    assert.deepEqual(a, b, 'the same plans');
    assert.ok(new Set(a).size > 100, `the plans vary: ${new Set(a).size}`);
    // The positive control: a requester that also sees each selection's size parts the maps.
    const sees = (out: ComputeAnswer | MaskerRefusal) => (typeof out === 'string' || out.kind !== 'rows' ? publicOf(out)
        : { ...publicOf(out), selected: (w.open(out) as Extract<ComputationResult, { kind: 'rows' }>).rows.filter((r) => r.selected).length });
    assert.notDeepEqual(requester(w, 0, 'compute-requester', 200, sees), requester(w, 1, 'compute-requester', 200, sees), 'a channel, seen');
});

// @lesson -- red with a rows choice that names no branch (codec/result.ts, compute/evaluate.ts): its places are its chosen input's, and a
// renderer of two branches listing different rows cannot tell which listing they are places of.
test('@lesson a rows choice records the branch it took, private in its sealed result: a renderer maps the chosen branch\'s places to that branch\'s own listing when the two list different rows; its size the larger input\'s either way', async () => {
    const w = await computeWorld();
    const l = ledger();
    const labels = { whenTrue: ['A', 'B'], whenFalse: ['X', 'Y', 'Z'] };
    const short = w.run(0, { op: 'sort', rows: listed(t(1), t(2)), order: 'desc' }, l) as ComputeAnswer;
    const long = w.run(0, { op: 'filter', rows: listed(t(3), t(2), t2(1)), cmp: 'gte', threshold: '50' }, l) as ComputeAnswer;
    assert.deepEqual([short.of, long.of], [2, 3], 'two listings of different rows');
    for (const [a, b, expected] of [[t(1), t(2), 'whenTrue: [B, A] (unread 0 of 2)'], [t(2), t(1), 'whenFalse: [Y, Z] (unread 0 of 3)']] as const) {
        const condition = w.run(0, { op: 'compare', a, cmp: 'lt', b }, l) as ComputeAnswer;
        const chosen = w.run(0, { op: 'choose', condition: condition.handle, whenTrue: short.handle, whenFalse: long.handle }, l) as ComputeAnswer;
        assert.deepEqual([chosen.kind, chosen.of], ['rows', 3], 'its size the larger input\'s');
        assert.equal(renderResult(w.open(chosen), labels), expected);
    }
    // A choice whose condition is undefined takes no branch, and selects nothing.
    const undecided = w.run(0, { op: 'compare', a: t(4), cmp: 'lt', b: t(1) }, l) as ComputeAnswer;
    const none = w.run(0, { op: 'choose', condition: undecided.handle, whenTrue: short.handle, whenFalse: long.handle }, l) as ComputeAnswer;
    assert.equal(renderResult(w.open(none), labels), '[] (unread 3 of 3)', 'no row read whole');
});

// @lesson -- red with a count over a listing computed (compute/plan.ts, isPublic): the masker answered a listing's length, which is public
// and the core's to answer in clear.
test('@lesson a count over listed rows is the listing\'s length, public: refused plan_malformed whatever its values, as every plain-only plan; a count over a rows result stays the masker\'s', async () => {
    const w = await computeWorld();
    const l = ledger();
    for (const rows of [listed(t(1), t(2), t(4)), listed(t(1)), listed('1', t(2)), listed(q)]) {
        assert.equal(w.run(0, { op: 'aggregate', fn: 'count', rows }, l), 'plan_malformed', JSON.stringify(rows).slice(0, 80));
    }
    for (const fn of ['sum', 'mean', 'min', 'max']) assert.ok(typeof w.run(0, { op: 'aggregate', fn, rows: listed(t(1), t(2)) }, l) !== 'string', `${fn} over a listing of amounts`);
    const kept = w.run(0, { op: 'filter', rows: listed(t(1), t(2), t(4)), cmp: 'gte', threshold: '500' }, l) as ComputeAnswer;
    const count = w.run(0, { op: 'aggregate', fn: 'count', rows: { result: kept.handle } }, l);
    assert.ok(typeof count !== 'string', `a count over a result: ${String(count)}`);
    assert.equal(renderResult(w.open(count)), '1 (unread 1 of 3)', 'resting on the filter\'s rows, one not read');
});

// @lesson -- red with an earlier result read as whole (compute/evaluate.ts, restsOn and inputOf): a sum over a partial sum, or over the rows a
// filter kept that could not read one, showed whole.
test('@lesson a result read again passes on what it did not read: a sum, an absolute value and a ratio over a partial sum, a sum over the rows a filter kept that could not read one, a filter whose threshold is not read whole or whose units leave a row undecided -- none shows whole; a long chain\'s counts bounded by its operands', async () => {
    const w = await computeWorld();
    const l = ledger();
    const read = (plan: unknown, labels?: readonly string[]) => {
        const answer = w.run(0, plan, l);
        assert.ok(typeof answer !== 'string', `${JSON.stringify(plan)}: ${String(answer)}`);
        return { answer, text: renderResult(w.open(answer), labels) };
    };
    const partial = read({ op: 'sum', values: [t(1), t(4)] });
    assert.equal(partial.text, '100 $ (unread 1 of 2)', 'the partial sum');
    assert.equal(read({ op: 'sum', values: [partial.answer.handle, '0'] }).text, '100 $ (unread 1 of 2)', 'a sum over it, the partial sum one operand not read whole');
    assert.equal(read({ op: 'abs', values: [partial.answer.handle] }).text, '100 $ (unread 1 of 1)', 'its absolute value');
    assert.equal(read({ op: 'ratio', values: [partial.answer.handle, '1'] }).text, '100 $ (unread 1 of 2)', 'a ratio with it');
    const kept = read({ op: 'filter', rows: listed(t(1), t(4), t(2)), cmp: 'gt', threshold: '50' }, ['A', 'B', 'C']);
    assert.equal(kept.text, '[A, C] (unread 1 of 3)', 'a filter that could not read B');
    assert.equal(read({ op: 'aggregate', fn: 'sum', rows: { result: kept.answer.handle } }).text, '1000 $ (unread 1 of 3)', 'the sum of what it kept');
    assert.equal(read({ op: 'filter', rows: listed(t(1), t(2)), cmp: 'gt', threshold: t(4) }, ['A', 'B']).text, '[] (unread 2 of 2)', 'a threshold not read');
    assert.equal(read({ op: 'filter', rows: listed(t(1), t(2)), cmp: 'gt', threshold: partial.answer.handle }, ['A', 'B']).text, '[B] (unread 2 of 2)', 'a threshold not read whole');
    assert.equal(read({ op: 'filter', rows: listed(t(2), t(6)), cmp: 'gt', threshold: t(1) }, ['B', 'P']).text, '[B] (unread 1 of 2)', 'a row its units leave undecided');
    let chained = partial;
    for (let i = 0; i < 12; i++) chained = read({ op: 'sum', values: Array.from({ length: 12 }, () => chained.answer.handle) });
    assert.equal(chained.text, `${100 * 12 ** 12} $ (unread 12 of 12)`, 'a chain of sums over one partial sum, its counts bounded by its operands');
    assert.equal(read({ op: 'sum', values: [t(1), t(2)] }).text, '1000 $ (unread 0 of 2)', 'the control: a sum read whole');
});

// @lesson -- red with an amount held too_long taken for an operand (calls/compute.ts, amountsOf): a slot's null read as an amount.
test('@lesson an amount past its family\'s cap, held too_long, is unread, as one the write holds not: its write as long as one whose amount is read, the answer one but for its sealed bytes', async () => {
    const w = await computeWorld();
    const long = `$${'9'.repeat(70)}.00`;
    const [held, past] = [['$100.00', '$900.00'], ['$100.00', long]].map((values) => w.sealWrite(SPACE, w.world.epoch, FAMILY, NS, values));
    assert.deepEqual(past!.dictionary.map((piece) => piece.length), held!.dictionary.map((piece) => piece.length), 'the core sees one length');
    const sum = (write: DerivedSourceWriteCall) => w.run(0, { op: 'sum', values: [t(1), t(2)] }, ledger(), { writes: [write, w.maps[0].writes[1]!] }) as ComputeAnswer;
    const [read, unread] = [sum(held!), sum(past!)];
    assert.deepEqual(publicOf(unread), publicOf(read), 'one answer on both');
    assert.deepEqual([renderResult(w.open(read)), renderResult(w.open(unread))], ['1000 $ (unread 0 of 2)', '100 $ (unread 1 of 2)'], 'the masker reads the long one as unread');
});

// @lesson -- red with a scale applied by a product of doubles (compute/amounts.ts, readAmount), or the comparison of a question's amounts
// holding two numbers equal to fifteen digits (sameAmount): "£8.2m" and "£8,200,000" apart to a computation's eq, or two values apart past
// the fifteenth digit one to the comparison, the two equalities apart.
test('@lesson a computation\'s eq and the comparison of a question\'s amounts read one equality: two writings of one decimal equal to both, whatever scale or penny moves its point; two decimals apart past the fifteenth digit apart to both', async () => {
    const w = await computeWorld();
    const eq = (values: readonly [string, string]) => {
        const write = w.sealWrite(SPACE, w.world.epoch, FAMILY, NS, values);
        return renderResult(w.open(w.run(0, { op: 'compare', a: t(1), cmp: 'eq', b: t(2) }, ledger(), { writes: [write, w.maps[0].writes[1]!] }) as ComputeAnswer));
    };
    for (const [values, equal] of [[['£8.2m', '£8,200,000'], true], [['57p', '£0.57'], true], [['£12,345,678,901,234.56', '£12,345,678,901,234.57'], false]] as const) {
        assert.equal(eq(values), `${equal ? 'yes' : 'no'} (unread 0 of 2)`, `eq: ${values.join(' and ')}`);
        assert.equal(sameAmount(readAmount(values[0]), readAmount(values[1])), equal, `the comparison: ${values.join(' and ')}`);
    }
});
