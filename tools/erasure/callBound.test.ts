// The bound the worker's erasures give each call of the masker (services/core/src/worker/erasureRunner.ts, ERASURE_CALL_MS; the deletions' runner's
// MASKER_MS is the same), held to what it is derived from: past the deadline the masker gives a call it reads (services/masker/src/server/server.ts,
// CALL_DEADLINE_MS), so that the masker's own answer to a call past its deadline comes before the core ends it, and within a third of the lease an
// erasure renews once a third of it has gone, so that no call outlasts the lease it runs under.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CALL_DEADLINE_MS } from '../../services/masker/src/server/server.ts';
import { ERASURE_CALL_MS, ERASURE_LEASE_MS } from '../../services/core/src/worker/erasureRunner.ts';

// @lesson -- red with ERASURE_CALL_MS at or under the masker's CALL_DEADLINE_MS, or past a third of ERASURE_LEASE_MS (erasureRunner.ts): every
// other lesson of the runner gives its own bound, so that none tells a default that holds a silent masker's call past the lease's renewal.
test('the bound of an erasure\'s call of the masker stands past the deadline the masker gives a call and within a third of the erasure\'s lease', () => {
    assert.ok(ERASURE_CALL_MS > CALL_DEADLINE_MS, `the bound, ${ERASURE_CALL_MS} ms, past the masker's deadline, ${CALL_DEADLINE_MS} ms`);
    assert.ok(ERASURE_CALL_MS <= ERASURE_LEASE_MS / 3, `the bound, ${ERASURE_CALL_MS} ms, within a third of the lease, ${ERASURE_LEASE_MS / 3} ms`);
});
