// The core's cost tests' clock (cost.ts): a reading that does not move is red, never green.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { processMs, spentSince } from './cost.ts';

test('@lesson a reading of the process\'s clock that did not move forward is red; one over work, its time', () => {
    assert.throws(() => spentSince(processMs() + 1), /the process's clock read/);
    const started = processMs();
    let x = 0;
    for (let i = 0; i < 2_000_000; i++) x = (x * 31 + i) | 0;
    assert.ok(spentSince(started) > 0, String(x));
});
