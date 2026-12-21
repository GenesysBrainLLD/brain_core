// The CPU time the core's cost tests read, and the proof that it moved: the core's twin of the masker's helper
// (services/masker/src/testing/cost.ts), which the boundaries keep the core from importing. The suites that bound a cost of
// the core -- the policy's patterns and the limiter's ratio -- read this one clock, and a bound read on a
// clock that does not move passes whatever the code does: so a reading of zero is red here, never green.

import assert from 'node:assert/strict';

/**
 * The CPU time this process has spent, user and system, in milliseconds: no other process's. Not the thread's own,
 * which Linux brings up to date only at the scheduler's events, so a short call can read 0 on the CI's runner
 * (services/masker/src/testing/cost.ts).
 */
export function processMs(): number {
    const { user, system } = process.cpuUsage();
    return (user + system) / 1000;
}

/** The process's CPU time since `started`, a reading of processMs(): red where it reads 0, a clock that did not move. */
export function spentSince(started: number): number {
    const spent = processMs() - started;
    assert.ok(spent > 0, `the process's clock read ${spent} ms over the work since ${started}: it does not move`);
    return spent;
}
