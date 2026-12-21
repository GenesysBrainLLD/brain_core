// The authorization endpoint's limit per address (addressLimits.ts): a token bucket an address, on the caller's clock; and its table
// failing closed -- full, it lets a new address take the place of one whose bucket is full again, never of one still limited, and
// refuses it otherwise -- beside the address that passes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAddressLimiter } from './addressLimits.ts';

test('an address has its burst, then waits for its refill: the seconds until one more, on the clock the limiter is given', () => {
    let now = 0;
    const limiter = createAddressLimiter({ now: () => now, limit: { burst: 2, perSecond: 1 / 10 } });
    assert.deepEqual([limiter.take('192.0.2.1'), limiter.take('192.0.2.1')], [{ ok: true }, { ok: true }]);
    assert.deepEqual(limiter.take('192.0.2.1'), { ok: false, retryAfterSeconds: 10 });
    assert.deepEqual(limiter.take('192.0.2.2'), { ok: true }, 'another address, its own bucket');
    now += 10_000;
    assert.deepEqual(limiter.take('192.0.2.1'), { ok: true }, 'refilled by one');
});

test('a full table fails closed: a new address takes the place of one whose bucket is full again, and is refused while every one kept is still limited', () => {
    let now = 0;
    const limiter = createAddressLimiter({ now: () => now, limit: { burst: 2, perSecond: 1 / 10 }, addressesMax: 2 });
    assert.equal(limiter.take('a').ok, true);
    assert.equal(limiter.take('b').ok, true);
    const refused = limiter.take('c');
    assert.equal(refused.ok, false, 'the table full of buckets still spent: the new address refused, never let through by forgetting one');
    assert.equal(limiter.take('a').ok, true, 'an address kept is still served');
    now += 20_000;
    assert.equal(limiter.take('c').ok, true, 'the control: once the least used bucket is full again, a new address takes its place');
    assert.equal(limiter.take('c').ok, true);
    assert.equal(limiter.take('c').ok, false, 'and is limited as any other');
});
