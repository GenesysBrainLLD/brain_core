// The core's limits per credential and per class (credentialLimits.ts), with no server: a bucket's burst and its refill on
// the caller's clock, the seconds a refusal asks to wait, a bucket a credential and a class each, the buckets one replica
// keeps, a bucket a replica has not seen since its start, and limits no bucket could hold refused at the start. Time is the
// suite's clock, never a sleep.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { APP_BURST_MOST, CREDENTIAL_LIMITS, LIMIT_CLASSES, appLimit, createCredentialLimiter, limitedAs } from './credentialLimits.ts';

/** A clock the suite owns. */
function clock(start = 1_000_000) {
    let ms = start;
    return { now: () => ms, advance: (by: number) => { ms += by; } };
}

/** A replica up an hour at the clock's instant, past every app's window: an app's bucket it has not seen is full. */
const upAnHour = (now: () => number) => ({ now, startedAt: now() - 3_600_000 });

const limits = {
    job_state: { burst: 3, perSecond: 2 }, credential: { burst: 1, perSecond: 0.5 }, project_creation: { burst: 1, perSecond: 0.5 }, space_creation: { burst: 1, perSecond: 0.5 },
    end_user_creation: { burst: 1, perSecond: 0.5 }, end_user_deletion: { burst: 1, perSecond: 0.5 }, conversation_creation: { burst: 1, perSecond: 0.5 }, person_request: { burst: 1, perSecond: 0.5 },
    conversation_deletion: { burst: 1, perSecond: 0.5 }, sealed_ingest: { burst: 1, perSecond: 0.5 }, search: { burst: 1, perSecond: 0.5 },
    answer: { burst: 1, perSecond: 0.5 }, feed: { burst: 1, perSecond: 0.5 },
} as const;

test('a credential takes its burst at once, the next is refused with the seconds until a token, and a token comes back on the clock', () => {
    const at = clock();
    const limiter = createCredentialLimiter({ ...upAnHour(at.now), limits });
    for (let i = 0; i < 3; i++) assert.deepEqual(limiter.take('a'.repeat(64), 'job_state'), { ok: true }, `request ${i + 1}`);
    assert.deepEqual(limiter.take('a'.repeat(64), 'job_state'), { ok: false, retryAfterSeconds: 1 });
    at.advance(499);
    assert.equal(limiter.take('a'.repeat(64), 'job_state').ok, false, 'half a token less a millisecond');
    at.advance(1);
    assert.deepEqual(limiter.take('a'.repeat(64), 'job_state'), { ok: true }, 'a token, at 2 a second, after 500 ms');
    // A slow class: one request, then two seconds to wait.
    assert.deepEqual(limiter.take('a'.repeat(64), 'credential'), { ok: true });
    assert.deepEqual(limiter.take('a'.repeat(64), 'credential'), { ok: false, retryAfterSeconds: 2 });
});

test('a bucket is a credential\'s and a class\'s: another credential, or another class, is not limited by it; a refusal spends nothing', () => {
    const at = clock();
    const limiter = createCredentialLimiter({ ...upAnHour(at.now), limits });
    for (let i = 0; i < 3; i++) limiter.take('a'.repeat(64), 'job_state');
    assert.equal(limiter.take('a'.repeat(64), 'job_state').ok, false);
    assert.equal(limiter.take('b'.repeat(64), 'job_state').ok, true, 'another credential');
    assert.equal(limiter.take('a'.repeat(64), 'credential').ok, true, 'another class');
    // Refused ten times, the bucket refills from where it was: a refusal takes no token.
    for (let i = 0; i < 10; i++) limiter.take('a'.repeat(64), 'job_state');
    at.advance(500);
    assert.equal(limiter.take('a'.repeat(64), 'job_state').ok, true);
});

test('the buckets one replica keeps are bounded: past the bound the one used least lately is forgotten, full again, never refusing more', () => {
    const at = clock();
    const limiter = createCredentialLimiter({ ...upAnHour(at.now), limits, bucketsMax: 2 });
    for (let i = 0; i < 3; i++) limiter.take('a'.repeat(64), 'job_state');
    assert.equal(limiter.take('a'.repeat(64), 'job_state').ok, false, 'a, spent');
    limiter.take('b'.repeat(64), 'job_state');
    limiter.take('c'.repeat(64), 'job_state');
    // a was used least lately, and is forgotten: a full bucket again.
    assert.equal(limiter.take('a'.repeat(64), 'job_state').ok, true);
});

test('the provisional limits hold a request and refill, for every class; a limit no bucket could hold is refused at the start', () => {
    assert.deepEqual(Object.keys(CREDENTIAL_LIMITS).sort(), [...LIMIT_CLASSES].sort());
    for (const limitClass of LIMIT_CLASSES) {
        assert.ok(CREDENTIAL_LIMITS[limitClass].burst >= 1 && CREDENTIAL_LIMITS[limitClass].perSecond > 0, limitClass);
    }
    for (const broken of [{ burst: 0, perSecond: 1 }, { burst: 1, perSecond: 0 }, { burst: Number.NaN, perSecond: 1 }, { burst: 1, perSecond: Number.POSITIVE_INFINITY }]) {
        assert.throws(() => createCredentialLimiter({ now: Date.now, limits: { ...limits, job_state: broken } }), RangeError, JSON.stringify(broken));
    }
    assert.throws(() => createCredentialLimiter({ now: Date.now, bucketsMax: 0 }), RangeError);
    for (const startedAt of [Number.NaN, Number.NEGATIVE_INFINITY]) assert.throws(() => createCredentialLimiter({ now: Date.now, startedAt }), RangeError, String(startedAt));
});

// @lesson -- red with the feed's bucket bursting more or refilled faster (credentialLimits.ts, CREDENTIAL_LIMITS, feed): a follower past its burst
// is answered before its second has come.
test('the feed\'s own bucket as the core holds it: 60 polls at once, the next refused, and still at 999 ms; one more at 1,000, then none', () => {
    const at = clock();
    const limiter = createCredentialLimiter(upAnHour(at.now));
    const follower = 'f'.repeat(64);
    for (let i = 0; i < 60; i++) assert.deepEqual(limiter.take(follower, 'feed'), { ok: true }, `poll ${i + 1}`);
    assert.deepEqual(limiter.take(follower, 'feed'), { ok: false, retryAfterSeconds: 1 }, 'the 61st');
    at.advance(999);
    assert.equal(limiter.take(follower, 'feed').ok, false, 'a token less a millisecond');
    at.advance(1);
    assert.deepEqual(limiter.take(follower, 'feed'), { ok: true }, 'one a second');
    assert.equal(limiter.take(follower, 'feed').ok, false, 'and no more');
});

test('a request is limited as its bearer\'s digest, and a key\'s as that digest with the thumbprint its proof verified with: never the bearer', () => {
    const session = `gbs_${'A'.repeat(43)}`;
    const key = `gbk_${'A'.repeat(43)}`;
    assert.equal(limitedAs(session, null), bearerSecretHash(session));
    assert.equal(limitedAs(key, 'T'.repeat(43)), `${bearerSecretHash(key)}:${'T'.repeat(43)}`);
    // The same bearer with another client's key is another credential: a bucket of its own.
    assert.notEqual(limitedAs(key, 'T'.repeat(43)), limitedAs(key, 'U'.repeat(43)));
    for (const named of [limitedAs(session, null), limitedAs(key, 'T'.repeat(43))]) assert.ok(!named.includes('A'.repeat(43)), 'the secret');
});

// @lesson -- red with an app's burst past APP_BURST_MOST or below its rate, its refill not its requests a minute, its key shared with a class's,
// or a rate moved giving a burst anew (credentialLimits.ts, appLimit, takeApp).
test('an app\'s bucket: as many at once as its requests a minute, up to 30, refilled at that rate, apart from every class\'s; a rate moved refills at the new one with no burst anew; none set, never limited', () => {
    let now = 0;
    const limiter = createCredentialLimiter(upAnHour(() => now));
    assert.deepEqual([limiter.takeApp('app_a', 2).ok, limiter.takeApp('app_a', 2).ok, limiter.takeApp('app_a', 2)], [true, true, { ok: false, retryAfterSeconds: 30 }]);
    assert.equal(limiter.takeApp('app_b', 2).ok, true, 'another app\'s bucket');
    for (const limitClass of LIMIT_CLASSES) assert.equal(limiter.take('app_a', limitClass).ok, true, `${limitClass}: a class's bucket of the same text, apart`);
    now += 30_000;
    assert.deepEqual([limiter.takeApp('app_a', 2).ok, limiter.takeApp('app_a', 2).ok], [true, false], 'a token back after 30 s');
    for (let i = 0; i < APP_BURST_MOST; i += 1) assert.equal(limiter.takeApp('app_c', 6_000).ok, true, `the burst's ${i + 1}`);
    assert.deepEqual(limiter.takeApp('app_c', 6_000), { ok: false, retryAfterSeconds: 1 }, 'a burst of 30 at most');
    assert.deepEqual(appLimit(6_000), { burst: APP_BURST_MOST, perSecond: 100 });
    assert.deepEqual(appLimit(1), { burst: 1, perSecond: 1 / 60 });
    now += 10;
    assert.deepEqual(limiter.takeApp('app_c', 60), { ok: false, retryAfterSeconds: 1 }, 'moved lower: its tokens refilled at the new rate, no burst anew');
    now += 1_000;
    assert.equal(limiter.takeApp('app_c', 60).ok, true);
    for (let i = 0; i < 100; i += 1) assert.equal(limiter.takeApp('app_d', null).ok, true, 'none set: its keys\' own limits alone');
});

// @lesson -- red with an app's bucket a replica has not seen full at its start, or empty, or none taken at the replica's making
// (credentialLimits.ts, unseenTokens, startedAt): a replica started again, or one a project moved to as it started, handed an app a burst
// anew on top of what it had just spent; or refused an app's first request.
test('a replica\'s start: an app\'s bucket it has not seen holds what refilled since, one request at least, whole one window after; an app spent at the replica before takes its first request, then its rate; a credential\'s classes full, per replica', () => {
    const at = clock();
    const before = createCredentialLimiter(upAnHour(at.now));
    for (let i = 0; i < 30; i++) assert.equal(before.takeApp('app_a', 30).ok, true, `the burst's ${i + 1}, at the replica before`);
    for (let i = 0; i < 30; i++) assert.equal(before.take('k'.repeat(64), 'search').ok, true, `a key's search ${i + 1}, at the replica before`);
    assert.deepEqual([before.takeApp('app_a', 30).ok, before.take('k'.repeat(64), 'search').ok], [false, false], 'the control: both spent');
    const started = createCredentialLimiter({ now: at.now });
    assert.deepEqual([started.takeApp('app_a', 30), started.takeApp('app_a', 30)], [{ ok: true }, { ok: false, retryAfterSeconds: 2 }], 'its first request, then 30 a minute');
    const classes = Array.from({ length: 31 }, () => started.take('k'.repeat(64), 'search').ok);
    assert.deepEqual([classes.filter(Boolean).length, classes[30]], [30, false], 'a credential\'s class, per replica: full at its start');
    at.advance(2_000);
    assert.deepEqual([started.takeApp('app_a', 30).ok, started.takeApp('app_a', 30).ok], [true, false], 'one more after 2 s');
    at.advance(28_000);
    const half = Array.from({ length: 16 }, () => started.takeApp('app_b', 30).ok);
    assert.deepEqual([half.filter(Boolean).length, half[15]], [15, false], 'an app it has not seen, 30 s after the start: what refilled, 15');
    at.advance(30_000);
    const whole = Array.from({ length: 31 }, () => started.takeApp('app_c', 30).ok);
    assert.deepEqual([whole.filter(Boolean).length, whole[30]], [30, false], 'one window after the start: its whole burst, as at any replica');
    assert.equal(createCredentialLimiter({ now: at.now }).takeApp('app_d', 1).ok, true, 'an app\'s first request at a replica just started, at one a minute');
});

// @lesson -- red with an app's fill counted from the limiter's making (credentialLimits.ts, `since`): a replica up some seconds before the
// front sent it a project handed an app that had spent its burst elsewhere what refilled meanwhile, a whole burst past 90 a minute.
test('a replica counts an app\'s fill from its first request, which the front sends once it is up: what refilled before it is not given', () => {
    const at = clock();
    const started = createCredentialLimiter({ now: at.now });
    at.advance(20_000);
    const first = Array.from({ length: 31 }, () => started.takeApp('app_fast', 600).ok);
    assert.equal(first.filter(Boolean).length, 1, 'its first request alone, at 600 a minute, not the 30 that 20 s would refill');
    at.advance(1_000);
    const next = Array.from({ length: 31 }, () => started.takeApp('app_fast', 600).ok);
    assert.equal(next.filter(Boolean).length, 10, 'then its rate: 10 a second');
    const given = createCredentialLimiter({ now: at.now, startedAt: at.now() - 20_000 });
    assert.equal(Array.from({ length: 31 }, () => given.takeApp('app_fast', 600).ok).filter(Boolean).length, 30, 'the control: a start given 20 s before, its fill');
});

// @lesson -- red with a replica's count started by an app's request alone (credentialLimits.ts, `taken`): a replica the front had sent a
// key's requests for a while handed an app it had not seen its first request alone, as at a start.
test('a replica\'s first request of any class starts its count: an app it has not seen, 20 s after a key\'s first request there, holds what refilled since', () => {
    const at = clock();
    const started = createCredentialLimiter({ now: at.now });
    assert.equal(started.take('bearer_q', 'search').ok, true, 'a key\'s first request, of a class');
    at.advance(20_000);
    const taken = Array.from({ length: 31 }, () => started.takeApp('app_q', 30).ok);
    assert.equal(taken.filter(Boolean).length, 10, '20 s at 30 a minute: 10, not its first request alone');
});
