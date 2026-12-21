// A Space's deletion through its route against a key's write into it and a key's read of it, on the real core, masker and tables of the
// sealed path (testing/world.ts): a write that holds the Space's row when the mark comes commits first, the mark waiting for it, and its key
// is revoked in the deletion's transaction after it; a write asked after the deletion is refused before anything is written, its key
// revoked; a key that reads the Space through its read cone alone stays live: a search of it whose facts found it live before the mark
// answers as it found it, its partitions kept, and the next reads it as none, refused by its place. Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey } from '../../packages/client/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { held, heldAt } from '../../services/core/src/repositories/testing/held.ts';
import { lockWaits } from '../../services/core/src/repositories/testing/stageWorld.ts';
import { lexiconOfSpace, spaceKeyOf } from '../../services/core/src/search/lexical.ts';
import { PROJECT, SEARCH_TARGET, sealedWorld, SPACE, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 60_000 };
const DOUBLE = { names: [{ surface: 'Zorabel Nuvvik', category: 'person' as const }], types: { 'zorabel nuvvik': 'PERSON' as const } };

/** A search through `reader` of `spaces`, sealed for the route as a client seals one: its answer's status, code and refused places. */
async function searchedThrough(world: SealedWorld, reader: Awaited<ReturnType<SealedWorld['issueKey']>>, spaces: readonly string[]) {
    const envelope = await world.seal(reader.bearer, { question: 'the lease of the office', spaces }, {
        operation: 'search', idempotencyKey: undefined, replyKey: (await generateReplyKey()).publicJwk, consent: { mode: 'masked' },
    });
    const proof = await envelopeProof(reader.key, envelope, { origin: ORIGIN, target: SEARCH_TARGET });
    const answer = await world.post({ bearer: reader.bearer, envelope, proof, target: SEARCH_TARGET, idempotencyKey: null });
    return [answer.status, answer.body.code, (answer.body as { spacePositions?: number[] }).spacePositions];
}

test('a key\'s write holding the Space when its deletion comes commits first, the mark waiting for it, and the key is revoked after it; a write after the deletion is refused, 401, nothing written; a key reading the Space alone stays live and reads it as none', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const admin = await world.h.signIn('owner', { use: 'admin' });
    const writer = await world.issueKey();
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, 'elsewhere', 'Elsewhere')`;
    const reader = await world.issueKey({ spaceIds: ['elsewhere'], readSpaceIds: [SPACE] });
    const jobs = async () => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs WHERE project_id = ${PROJECT}`)[0]!.n;
    const start = await jobs();
    const letGo = await heldAt(t, world.h.scratch.sql, 'ingest_jobs', 'INSERT');
    const write = world.ingest(writer, 'Met Zorabel Nuvvik at the office.');
    let deleting;
    try {
        await lockWaits(t, world.h.scratch, 1, 'the write, held at its job\'s insert', write);
        deleting = world.h.request('DELETE', `/v1/projects/${PROJECT}/spaces/${SPACE}`, { headers: { authorization: `Bearer ${admin.bearer}` } });
        await lockWaits(t, world.h.scratch, 2, 'the Space\'s mark, on the write\'s hold of its row', deleting);
    } finally {
        // Let go before the world's end, whatever the lesson came to: its hold would keep the database from being dropped.
        await letGo();
    }
    const [written, deleted] = [await write, await deleting];
    assert.equal(written.status, 202, JSON.stringify(written.body));
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    const revoked = async (keyId: string) => (await world.h.scratch.sql<Array<{ revoked: boolean }>>`SELECT revoked_at IS NOT NULL AS revoked FROM core.api_keys
        WHERE key_id = ${keyId}`)[0]!.revoked;
    assert.deepEqual([await revoked(writer.written.keyId), await revoked(reader.written.keyId)], [true, false], 'the writer\'s key revoked after its write, the reader\'s kept');
    const before = await jobs();
    assert.ok(before > start, 'the control: the write that held the Space committed its jobs before the mark');
    const after = await world.ingest(writer, 'Met Zorabel Nuvvik at the yard.');
    assert.deepEqual([after.status, (after.body as { code?: string }).code], [401, 'unauthorized'], JSON.stringify(after.body));
    assert.equal((after.outcome as { reason?: string } | undefined)?.reason, 'no_live_key', 'its key revoked');
    assert.equal(await jobs(), before, 'nothing written');
    // The key that only reads the Space, live: the Space read as none, refused by its place where named.
    assert.deepEqual(await searchedThrough(world, reader, [SPACE]), [404, 'space_not_found', [0]], 'the deleted Space named, refused by its place');
});

// The read across the mark, through a key's read cone: a search whose facts found the Space live before the mark reads its partitions after
// it, kept until the worker's step, and answers as it found it; the next reads the Space as none.
test('a key\'s search through its read cone that found the Space live before its deletion answers as it found it; the next reads it as none', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: DOUBLE });
    const admin = await world.h.signIn('owner', { use: 'admin' });
    await world.h.scratch.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, 'elsewhere', 'Elsewhere')`;
    const reader = await world.issueKey({ spaceIds: ['elsewhere'], readSpaceIds: [SPACE] });
    // The search held at the Space's words, its facts read: the lesson holds their partition, which a read of it waits for.
    const letGo = await held(t, world.h.scratch.sql, (q) => q.unsafe(`LOCK TABLE core."${lexiconOfSpace(spaceKeyOf(PROJECT, SPACE)).partition}" IN ACCESS EXCLUSIVE MODE`));
    const searching = searchedThrough(world, reader, [SPACE]);
    await lockWaits(t, world.h.scratch, 1, 'the search, its facts read, at the Space\'s words', searching);
    const deleted = await world.h.request('DELETE', `/v1/projects/${PROJECT}/spaces/${SPACE}`, { headers: { authorization: `Bearer ${admin.bearer}` } });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
    await letGo();
    assert.equal((await searching)[0], 200, 'the search in flight answered as it found the Space');
    assert.deepEqual(await searchedThrough(world, reader, [SPACE]), [404, 'space_not_found', [0]], 'the next reads it as none, refused by its place');
});
