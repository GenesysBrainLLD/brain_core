// A world's worker (tools/sealed/testing/worker.ts) that meets a slice of an identity step that failed names it: the step's project, the
// failure as the queue keeps it (identityRunner.ts, failureOf) and how many in a row, so that a lesson red on a runner says why a slice
// failed, never only that one did.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MaskerUnavailable } from '../../services/core/src/masker/channel.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, sealedWorld } from './testing/world.ts';

// @lesson -- red with the worker's wait saying a slice failed and not which failure (worker.ts, settled): two lessons of
// identityErasureStages.test.ts fell on the runner so, "an identity step's slice failed", the step's kept failure unread.
test('a slice that fails is named by the world\'s worker: its step\'s project, its failure as the queue keeps it, and how many in a row', { timeout: 120_000 }, async (t) => {
    const w = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: 'Mara Quill', category: 'person' }] }) });
    const session = await w.signIn();
    const worker = await w.worker(t);
    w.hooks.beforeStage = async () => { throw new MaskerUnavailable(); };
    assert.equal((await w.ingest(session, 'TEST Mara Quill signed the lease.')).status, 202);
    await assert.rejects(worker.settled(), new RegExp(`^Error: an identity step's slice failed: ${PROJECT}, its failure masker_unavailable, 1 in a row$`));
});
