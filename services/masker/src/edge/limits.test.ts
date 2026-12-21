// The edge's limits (limits.ts) on a clock of the suite's: each bucket's rate and its burst, an answer's apart from its requests', and the
// tables failing closed -- a key a full table has no room for refused, never let through -- beside the key it does take, and the room a
// quiet key gives back.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createEdgeLimits, EDGE_LIMITS, type EdgeLimitValues } from './limits.ts';

const values = (over: Partial<EdgeLimitValues> = {}): EdgeLimitValues => ({ ...EDGE_LIMITS, ...over });
/** The limits two MCP hosts' apps hold their subject to, at `perMinute`. */
const APP_A = (requestsPerMinute: number) => ({ appId: `app_${'a'.repeat(24)}`, requestsPerMinute });
const APP_B = (requestsPerMinute: number) => ({ appId: `app_${'b'.repeat(24)}`, requestsPerMinute });
/** Two MCP hosts of one subject: their families' client ids, as the core names them. */
const HOST_A = 'https://host-a.suite.example/client.json';
const HOST_B = 'https://host-b.suite.example/client.json';

test('an address past its burst is refused with the seconds until its next token; a second later it passes; another address has its own bucket', () => {
    let now = 1_800_000_000_000;
    const limits = createEdgeLimits(() => now, values({ perAddress: { perMinute: 60, burst: 2 } }));
    assert.deepEqual([limits.beforeAdmission('a').ok, limits.beforeAdmission('a').ok], [true, true]);
    assert.deepEqual(limits.beforeAdmission('a'), { ok: false, why: 'rate', retryAfterSeconds: 1 });
    assert.equal(limits.beforeAdmission('b').ok, true, 'another address');
    now += 1_000;
    assert.equal(limits.beforeAdmission('a').ok, true, 'a token back');
});

test('a full table of addresses refuses a new one, fail closed, while it takes its own; a key gone quiet gives its room back', () => {
    let now = 1_800_000_000_000;
    const limits = createEdgeLimits(() => now, values({ addresses: 1, perAddress: { perMinute: 60, burst: 1 } }));
    assert.equal(limits.beforeAdmission('a').ok, true);
    assert.deepEqual(limits.beforeAdmission('b'), { ok: false, why: 'full' }, 'no room: refused, never let through');
    now += 500;
    assert.deepEqual(limits.beforeAdmission('b'), { ok: false, why: 'full' }, 'a still refilling, its room still held');
    now += 1_000;
    assert.equal(limits.beforeAdmission('b').ok, true, 'a refilled whole is a key\'s first: its room given to b');
    assert.deepEqual(limits.beforeAdmission('a'), { ok: false, why: 'full' }, 'a, its room given away, refused in its turn: the table holds b alone');
});

test('the total bounds every address together; the subject\'s limit is the core\'s when it keeps one, the edge\'s otherwise', () => {
    let now = 1_800_000_000_000;
    const limits = createEdgeLimits(() => now, values({ total: { perMinute: 60, burst: 2 }, perSubject: { perMinute: 120, burst: 3 } }));
    assert.deepEqual(['a', 'b', 'c'].map((address) => limits.beforeAdmission(address).ok), [true, true, false]);
    assert.deepEqual([1, 2, 3, 4].map(() => limits.afterAdmission('subject', null, null).ok), [true, true, true, false], 'the edge\'s burst of 3');
    assert.deepEqual([1, 2].map(() => limits.afterAdmission('host-subject', APP_A(1), HOST_A).ok), [true, false], 'an app of 1 a minute: its burst 1');
    now += 60_000;
    assert.equal(limits.afterAdmission('host-subject', APP_A(1), HOST_A).ok, true);
});

test('a subject\'s bucket for each app that holds it, and one at the edge\'s own: its app\'s host past its 1 a minute, another app of the same rate its own burst, the subject\'s other credential at the edge\'s; an app\'s rate changed moves its bucket, no burst anew', () => {
    let now = 1_800_000_000_000;
    const limits = createEdgeLimits(() => now, values({ perSubject: { perMinute: 120, burst: 3 } }));
    assert.deepEqual([1, 2].map(() => limits.afterAdmission('subject', APP_A(1), HOST_A).ok), [true, false], 'the app\'s host: its burst of 1, then refused (the control)');
    assert.deepEqual([1, 2].map(() => limits.afterAdmission('subject', APP_B(1), HOST_B).ok), [true, false], 'another app of the same rate: its own burst of 1');
    assert.deepEqual([1, 2, 3, 4].map(() => limits.afterAdmission('subject', null, null).ok), [true, true, true, false], 'the REST child: the edge\'s burst of 3, its own');
    now += 1_000;
    assert.equal(limits.afterAdmission('subject', APP_A(1), HOST_A).ok, false, 'the host a second later: still at its app\'s 1 a minute, not the child\'s 120');
    assert.equal(limits.afterAdmission('subject', null, null).ok, true, 'the child a second later: two tokens back at 120 a minute');
    // App B's limit raised to 3 a minute: the same bucket at the new rate, refilled from where it was, never whole again at once.
    assert.equal(limits.afterAdmission('subject', APP_B(3), HOST_B).ok, false, 'a second after its burst, at 3 a minute: no token yet');
    now += 20_000;
    assert.deepEqual([1, 2].map(() => limits.afterAdmission('subject', APP_B(3), HOST_B).ok), [true, false], 'twenty seconds on: one token at 3 a minute');
});

// @lesson -- red with a host whose app keeps no limit taking its subject's bucket at the edge, the one its REST child takes: a host
// spending its burst spends the child's, and the other way.
test('@lesson an MCP host with no app\'s limit has a bucket of its own, apart from its subject\'s REST child and from another host: the host\'s burst spent leaves the child\'s whole, and the other way; the host refused once its own burst is spent', () => {
    let now = 1_800_000_000_000;
    const limits = createEdgeLimits(() => now, values({ perSubject: { perMinute: 60, burst: 2 } }));
    assert.deepEqual([1, 2, 3].map(() => limits.afterAdmission('subject', null, HOST_A).ok), [true, true, false], 'the host: its burst of two, then refused (the control)');
    assert.deepEqual([1, 2, 3].map(() => limits.afterAdmission('subject', null, null).ok), [true, true, false], 'the REST child: its own burst, whole');
    assert.deepEqual([1, 2].map(() => limits.afterAdmission('subject', null, HOST_B).ok), [true, true], 'another host of the same subject: its own');
    now += 60_000;
    assert.deepEqual([1, 2, 3].map(() => limits.afterAdmission('subject', null, null).ok), [true, true, false], 'a minute on, the child spends its burst first');
    assert.deepEqual([1, 2].map(() => limits.afterAdmission('subject', null, HOST_A).ok), [true, true], 'the host\'s, whole');
    // A host whose app keeps a limit: the app's bucket, not the host's own.
    assert.deepEqual([1, 2].map(() => limits.afterAdmission('subject', APP_A(1), HOST_A).ok), [true, false], 'its app\'s 1 a minute');
});

test('a full table of subjects refuses a new one, as the addresses\' does', () => {
    const now = 1_800_000_000_000;
    const limits = createEdgeLimits(() => now, values({ subjects: 1 }));
    assert.equal(limits.afterAdmission('first', null, null).ok, true);
    assert.deepEqual(limits.afterAdmission('second', null, null), { ok: false, why: 'full' });
    assert.equal(limits.afterAdmission('first', null, null).ok, true, 'the one it holds still passes');
});

test('an answer\'s bucket is its subject\'s and its host\'s at the edge\'s answer rate, ten at once and one every five seconds, apart from their requests\' buckets both ways; its key, as theirs, refused by a full table', () => {
    let now = 1_800_000_000_000;
    const limits = createEdgeLimits(() => now);
    const answers = (subject: string, host: string | null, n: number) => Array.from({ length: n }, () => limits.answering(subject, host).ok);
    const requests = (subject: string, n: number) => Array.from({ length: n }, () => limits.afterAdmission(subject, null, null).ok);
    assert.deepEqual(answers('subject', null, 10), Array(10).fill(true), 'a burst of ten');
    assert.deepEqual(limits.answering('subject', null), { ok: false, why: 'rate', retryAfterSeconds: 5 }, 'the eleventh: a token in five seconds');
    assert.deepEqual([...answers('subject', HOST_A, 1), ...answers('subject', HOST_B, 1), ...answers('other', null, 1)], [true, true, true], 'each host, another subject');
    assert.deepEqual(requests('subject', 30), Array(30).fill(true), 'its answers spent, the subject\'s requests: their own burst, whole');
    assert.deepEqual(requests('third', 31), [...Array(30).fill(true), false], 'a subject\'s requests spent');
    assert.deepEqual(answers('third', null, 10), Array(10).fill(true), 'its answers: their own burst, whole');
    // An MCP host's the same both ways: its requests spent, its answers whole; its answers spent, its requests whole.
    const hosted = (subject: string, n: number) => Array.from({ length: n }, () => limits.afterAdmission(subject, null, HOST_A).ok);
    assert.deepEqual(hosted('fourth', 31), [...Array(30).fill(true), false], 'a host\'s requests spent');
    assert.deepEqual(answers('fourth', HOST_A, 10), Array(10).fill(true), 'the host\'s answers: their own burst, whole');
    assert.deepEqual(answers('fifth', HOST_A, 11), [...Array(10).fill(true), false], 'a host\'s answers spent');
    assert.deepEqual(hosted('fifth', 30), Array(30).fill(true), 'the host\'s requests: their own burst, whole');
    now += 5_000;
    assert.deepEqual(answers('subject', null, 2), [true, false], 'one token back');
    const full = createEdgeLimits(() => now, values({ subjects: 1 }));
    assert.equal(full.afterAdmission('subject', null, null).ok, true);
    assert.deepEqual(full.answering('subject', null), { ok: false, why: 'full' }, 'no room for the answer\'s key: refused, never let through');
});

// @lesson -- red with an app's bucket of an edge started again full, or filled from its making or from a probe's request, which names no
// caller (limits.ts, afterAdmission's fill): a masker started again handed an app's subject a burst anew on top of what it had spent at the
// one before, the kubelet's probe at its start reaching it seconds before the front's first request.
test('an edge started again and probed: an app\'s bucket it has not seen holds what refilled since the first request it admitted, one at least, whole one window after', () => {
    let now = 1_000_000;
    const app = (appId: string) => ({ appId, requestsPerMinute: 30 });
    const before = createEdgeLimits(() => now);
    assert.equal(before.beforeAdmission('a').ok, true);
    assert.equal(before.afterAdmission('s0', null, null).ok, true, 'its first request admitted');
    now += 60_000;
    for (let i = 0; i < 30; i++) assert.equal(before.afterAdmission('s', app('app_x'), null).ok, true, `the burst's ${i + 1}`);
    assert.equal(before.afterAdmission('s', app('app_x'), null).ok, false, 'the control: spent at an edge up a minute');
    const again = createEdgeLimits(() => now);
    assert.equal(again.beforeAdmission('kubelet').ok, true, 'a probe\'s request at its start, which names no caller');
    now += 20_000;
    assert.equal(again.beforeAdmission('a').ok, true);
    assert.deepEqual([again.afterAdmission('s', app('app_x'), null).ok, again.afterAdmission('s', app('app_x'), null).ok], [true, false], 'its first request admitted, 20 s after its making and its probe, then its rate');
    now += 60_000;
    const fresh = Array.from({ length: 31 }, () => again.afterAdmission('t', app('app_y'), null).ok);
    assert.equal(fresh.filter(Boolean).length, 30, 'one window after the first request it admitted, an app it has not seen whole');
});
