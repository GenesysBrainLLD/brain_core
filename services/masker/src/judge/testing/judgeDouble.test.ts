// The judge's double answers as the port does and refuses what the runtime refuses: a suite on a double that scored a text the runtime
// would refuse, or gave a score the adapter would not read, would prove nothing of the masker.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { JudgeRefused, JudgeTimedOut, JudgeUnavailable } from '../port.ts';
import { JUDGE_DOUBLE_IDENTITY, judgeDouble } from './judgeDouble.ts';
import { WINDOW_CODE_POINTS } from '../../identity/nodes.ts';
import { PROPOSAL_CODE_POINTS, PROPOSAL_QUESTION_UNITS } from '../../identity/proposals.ts';

const never = new AbortController().signal;
const manifest = JSON.parse(readFileSync(new URL('../../../judge-runtime/model.json', import.meta.url), 'utf8')) as {
    readonly model: string; readonly judge: { readonly instruction: string }; readonly proposer: { readonly instruction: string }; readonly limits: { readonly maxChars: number };
};

test('the double\'s identity: the runtime\'s threshold and instructions, the manifest\'s model, a fingerprint and a configuration of 64 hex, fixed and frozen', async () => {
    const double = judgeDouble();
    const identity = await double.identity(never);
    assert.equal(identity, JUDGE_DOUBLE_IDENTITY);
    assert.deepEqual([identity.threshold, identity.model], [0.5, manifest.model]);
    assert.deepEqual(identity.instructions, { judge: manifest.judge.instruction, propose: manifest.proposer.instruction });
    // The instructions byte for byte as the runtime's suite pins them (services/masker/judge-runtime/server_test.py).
    const sha = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
    assert.equal(sha(identity.instructions.judge), 'ed6dc99c983898716b8508074cdff779dc758151ade1792d61e237f2cd42ed23');
    assert.equal(sha(identity.instructions.propose), 'bf6c49effb3e481709a528eb7384d0ea24c0a930bfd6c3d3e3a34694f8ea4dd4');
    assert.match(identity.fingerprint, /^[0-9a-f]{64}$/);
    assert.match(identity.configuration, /^[0-9a-f]{64}$/);
    assert.notEqual(identity.fingerprint, identity.configuration);
    assert.ok(Object.isFrozen(identity) && Object.isFrozen(identity.machine) && Object.isFrozen(identity.instructions));
    assert.deepEqual(double.calls, [{ kind: 'identity' }]);
});

test('a score of the function given, the first answer\'s probability and its complement the second\'s, under the double\'s fingerprint; a reply of the function given; each call kept', async () => {
    const double = judgeDouble({ score: (text) => (text.includes('Walker') ? 0.875 : 0.125), reply: (text) => `{"groups": [[${text.length}]]}` });
    const { fingerprint } = JUDGE_DOUBLE_IDENTITY;
    assert.deepEqual(await double.score('Alice Walker and A. Walker', never), { fingerprint, score: 0.875, pa: 0.875, pb: 0.125, tokens: 26 });
    assert.deepEqual(await double.score('Bob', never), { fingerprint, score: 0.125, pa: 0.125, pb: 0.875, tokens: 3 });
    assert.deepEqual(await double.propose('Page.', never), { fingerprint, reply: '{"groups": [[5]]}', tokens: 5 });
    assert.deepEqual(double.calls, [{ kind: 'score', text: 'Alice Walker and A. Walker' }, { kind: 'score', text: 'Bob' }, { kind: 'propose', text: 'Page.' }]);
    // By default, two names apart and no group.
    assert.deepEqual([(await judgeDouble().score('x', never)).score, (await judgeDouble().propose('x', never)).reply], [0, '{"groups": []}']);
    // Deterministic: the same call, the same answer.
    assert.deepEqual(await double.score('Alice Walker', never), await double.score('Alice Walker', never));
});

test('a text past the runtime\'s limit or holding a lone surrogate is refused, as the runtime refuses it; a score the adapter would not read is unavailable', async () => {
    const most = manifest.limits.maxChars;
    const double = judgeDouble({ score: () => 0.5 });
    for (const call of [(t: string) => double.score(t, never), (t: string) => double.propose(t, never)]) {
        await assert.rejects(call('x'.repeat(most + 1)), JudgeRefused);
        await assert.rejects(call(`Alice ${String.fromCharCode(0xd800)}`), JudgeRefused);
        assert.equal((await call('x'.repeat(most))).tokens, most, 'at the limit, read');
        assert.equal((await call(String.fromCodePoint(0x1f600))).tokens, 2, 'a surrogate pair is no lone one');
    }
    for (const wrong of [1.5, -0.25, Number.NaN]) await assert.rejects(judgeDouble({ score: () => wrong }).score('x', never), JudgeUnavailable, String(wrong));
});

test('an aborted call is JudgeTimedOut, at the abort, also when the double hangs; unavailable rejects every call', async () => {
    for (const call of [judgeDouble().identity(AbortSignal.abort()), judgeDouble().score('x', AbortSignal.abort()), judgeDouble().propose('x', AbortSignal.abort())]) {
        await assert.rejects(call, JudgeTimedOut);
    }
    const stop = new AbortController();
    const hanging = judgeDouble({ fail: 'hang' }).score('x', stop.signal);
    let settled = false;
    hanging.catch(() => {}).finally(() => { settled = true; });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(settled, false, 'nothing before the abort');
    stop.abort();
    await assert.rejects(hanging, JudgeTimedOut);
    const down = judgeDouble({ fail: 'unavailable' });
    for (const call of [down.identity(never), down.score('x', never), down.propose('x', never)]) await assert.rejects(call, JudgeUnavailable);
});

test('the judge\'s runtime warms at the lengths the step sends it: two windows a name, both sides of each, the proposer\'s page and a question at the bound', () => {
    const { warm, maxChars } = (JSON.parse(readFileSync(new URL('../../../judge-runtime/model.json', import.meta.url), 'utf8')) as {
        readonly limits: { readonly warm: unknown; readonly maxChars: number } }).limits;
    assert.deepEqual([warm, maxChars], [{ windowCodePoints: 2 * WINDOW_CODE_POINTS, pageCodePoints: PROPOSAL_CODE_POINTS }, PROPOSAL_QUESTION_UNITS]);
});
