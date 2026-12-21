// identity.runtime (identityRuntime.ts): the judge's fingerprint as its health gives it, and the judge down, the refusal the step's call
// gives; its body read as one of no member (server/readers.ts). No text, no key: the double's identity alone.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isIdentityRuntimeAnswer } from '../../../../packages/masker-wire/src/index.ts';
import { JUDGE_DOUBLE_IDENTITY, judgeDouble } from '../judge/testing/judgeDouble.ts';
import { readIdentityRuntime } from '../server/readers.ts';
import { identityRuntimeCall } from './identityRuntime.ts';
import { MalformedCall, MaskerRefused } from './refusal.ts';

const signal = () => new AbortController().signal;

test('the judge\'s fingerprint, its health\'s, of exactly the answer\'s one member', async () => {
    const judge = judgeDouble();
    const answer = await identityRuntimeCall(judge, signal());
    assert.deepEqual(answer, { fingerprint: JUDGE_DOUBLE_IDENTITY.fingerprint });
    assert.equal(isIdentityRuntimeAnswer(answer), true);
    assert.deepEqual(judge.calls.map((c) => c.kind), ['identity'], 'its health read, no pass of the model');
    assert.equal(isIdentityRuntimeAnswer({ ...answer, more: 1 }), false, 'the control: a member more is no answer');
});

test('the judge down is the refusal judge_unavailable, as a slice of the step answers it', async () => {
    await assert.rejects(identityRuntimeCall(judgeDouble({ fail: 'unavailable' }), signal()), (e: unknown) => e instanceof MaskerRefused && e.code === 'judge_unavailable');
});

test('its body is one of no member: any member is a malformed call', () => {
    assert.doesNotThrow(() => readIdentityRuntime({}));
    assert.throws(() => readIdentityRuntime({ workspace: 'prj_x' }), MalformedCall);
    assert.throws(() => readIdentityRuntime([]), MalformedCall);
});
