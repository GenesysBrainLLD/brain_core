// An administrator's veto at the edge (services/masker/src/edge/work.ts, the admission's vetoes; services/core/src/repositories/
// edgeAdmission.ts): a write a client sends through the edge is masked with the vetoes its admission read, so that a surname keeps the
// identity vetoed against its page's full name, which it takes with no veto. Every name is invented; needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { PROJECT, SPACE, edgeWorld, newMemoryId, type EdgeWorld } from './testing/world.ts';
import type { WorldWorker } from '../sealed/testing/worker.ts';

const NAMES = { names: ['Alice Merton', 'Merton'].map((surface) => ({ surface, category: 'person' as const })) };
const TARGET = `/v1/projects/${PROJECT}/spaces/${SPACE}/memories`;
const MET = 'Alice Merton met Merton, the carpenter, who is another person.';

/** A write sent through the edge and stored: the ids of the person tags its passages hold, in their order, each once. */
async function written(world: EdgeWorld, worker: WorldWorker, bearer: string, content: string): Promise<string[]> {
    const memoryId = newMemoryId();
    const reply = await world.request('POST', TARGET, { bearer, headers: { 'idempotency-key': randomUUID() }, body: { memoryId, content }, operationId: 'edgeIngestMemory' });
    assert.equal(reply.status, 202, reply.text);
    await worker.settled();
    const rows = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.family_tier3_dictionaries f
        ON f.project_id = p.project_id AND f.ns = p.tier3_ns WHERE f.memory_id = ${memoryId} ORDER BY p.ordinal`;
    return [...new Set(rows.flatMap((r) => [...r.text.matchAll(/\[PERSON_([0-9a-f]{16})\]/gu)].map((m) => m[1]!)))];
}

// @lesson -- red with the edge's write masked with no vetoes (services/masker/src/edge/work.ts, the masking's vetoes): the carpenter's
// surname written under her identity after the administrator vetoed it.
test('@lesson a write through the edge after a veto keeps the surname the identity vetoed against the full name, which it takes with no veto', { timeout: 120_000 }, async (t) => {
    const world = await edgeWorld(t, { double: NAMES });
    const { bearer } = await world.child();
    const worker = await world.worker(t);
    const [alice] = await written(world, worker, bearer, 'Alice Merton audited the accounts.');
    const [merton] = await written(world, worker, bearer, 'Merton is a carpenter, another person.');
    assert.deepEqual(await written(world, worker, bearer, MET), [alice], 'the control: with no veto, one identity on the page');
    const [x, y] = [alice!, merton!].sort();
    await world.h.scratch.sql.begin(async (tx) => {
        const [row] = await tx<Array<{ g: number }>>`SELECT (COALESCE(pg_catalog.max(generation), 0) + 1)::pg_catalog.int4 AS g FROM core.identity_generations WHERE project_id = ${PROJECT}`;
        await tx`INSERT INTO core.identity_generations (project_id, generation, published_at, erasure_mark) VALUES (${PROJECT}, ${row!.g}, now(), 0)`;
        await tx`INSERT INTO core.identity_vetoes (project_id, entity_id, other_id, vetoed_by, vetoed_at, input_version) VALUES (${PROJECT}, ${x}, ${y}, 'TEST-admin', now(), ${row!.g})`;
    });
    assert.deepEqual(await written(world, worker, bearer, MET), [alice, merton], 'after the veto, the carpenter his own');
});
