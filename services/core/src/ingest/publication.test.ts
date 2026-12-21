// The publication a write asks of its Space: spacePublicationFor, the kernel's shape with a digest of the source it names, stable for the
// write whatever its text, which the read rule reads as published to the Space's members; none for a namespace the read rule would parse
// no publication of; and a version that asks for one no reader could read, a defect thrown at its first stage, never a version written
// private in its place. What a document's records carry of it is the stages' (stageThree.ts).
//
// The last lesson runs a version's first stage on the stages' world (services/core/src/repositories/testing/stageWorld.ts), and needs a
// server, as the suites of the repositories (testing/scratchDatabase.ts); the others none.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { decideMemoryRead, delegatedNamespace } from '../../../../packages/kernel-authorization/src/index.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { WAITS, claimed, embedder, firstPorts, receive, stageJob, stageKey, stageWorld, type Received } from '../repositories/testing/stageWorld.ts';
import { spacePublicationFor } from './contract.ts';
import { runStageOne } from './document/stageOne.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const ID = '0123456789abcdef0123456789abcdef';
const APP = `app_${'5a'.repeat(12)}`;
const SCOPE = { projectId: 'prj_0123456789abcdef01234567', clusterId: 'space_0123456789abcdef01234567' };

test('spacePublicationFor: the kernel\'s shape, its source digest the SHA-256 of the source it names under a domain of ours -- the same for the write whatever its text, another for another owner, Space or write; an end user\'s, none', () => {
    const owner = { kind: 'app' as const, id: APP };
    const publication = spacePublicationFor(SCOPE, owner, ID);
    const digest = createHash('sha256').update(`gb/1/space-source\u0000${JSON.stringify([SCOPE.projectId, SCOPE.clusterId, 'app', APP, ID])}`, 'utf8').digest('hex');
    assert.deepEqual(publication, { version: 1, audience: 'space', projectId: SCOPE.projectId, clusterId: SCOPE.clusterId, ownerId: APP, memoryId: ID, sourceDigest: digest });
    assert.deepEqual(spacePublicationFor(SCOPE, owner, ID), publication, 'the same write, the same publication, whatever its text');
    for (const [what, other] of [
        ['another owner', spacePublicationFor(SCOPE, { kind: 'subject', id: APP }, ID)],
        ['another Space', spacePublicationFor({ ...SCOPE, clusterId: 'default' }, owner, ID)],
        ['another write', spacePublicationFor(SCOPE, owner, `1${ID.slice(1)}`)],
    ] as const) assert.notEqual(other?.sourceDigest, publication?.sourceDigest, what);
    assert.equal(spacePublicationFor(SCOPE, delegatedNamespace({ kind: 'app_end_user', id: `${APP}/eu_${'e1'.repeat(12)}` }).namespace, ID), null, 'an end user\'s namespace holds a \'/\'');
});

test('a row of a write that asked for its publication is read as published to the Space\'s members', () => {
    const publication = spacePublicationFor(SCOPE, { kind: 'app', id: APP }, ID);
    const stored = { projectId: SCOPE.projectId, clusterId: SCOPE.clusterId, memoryId: ID, ownerKind: 'app' as const, ownerId: APP,
        deleted: false, deletionClaimed: false, spacePublication: publication };
    assert.deepEqual(decideMemoryRead(stored, { kind: 'subject', subject: 'member' }, { projectId: SCOPE.projectId, clusterIds: [SCOPE.clusterId] }),
        { readable: true, as: 'space_published' });
});

/** The document's row as a version's first stage leaves it: its version, its publication, and the passages of the version. */
async function documentOf(written: Received) {
    const [row] = await s.sql<Array<{ version: number; space_publication: unknown; passages: number }>>`SELECT d.version, d.space_publication,
        (SELECT count(*)::int FROM core.passages p WHERE p.project_id = d.project_id AND p.document_id = d.document_id) AS passages
        FROM core.documents d WHERE d.document_id = ${written.documentId}`;
    return { version: row!.version, publication: row!.space_publication, passages: row!.passages };
}

// A version whose newest write asks for a publication no reader could read -- an app's end user's, whose namespace's id holds a '/'
// the read rule's ids refuse -- is a defect, thrown at its first stage's transition, never a version written private in its place.
// The door refuses such a write before its job (services/core/src/http/ingestWrite.ts, publication_unrepresentable); the write here
// comes through the route's statement as a door that let it through would hand it on. The control: unpublished, it commits private.
// @lesson -- red when the first stage drops the publication its newest write asked for and commits the version private.
test('a version that asks for a publication no reader could read is a defect, thrown at its first stage, never a version written private in its place; the control, unpublished, commits private', WAITS, async () => {
    const w = await stageWorld(s);
    const key = await stageKey(s, w);
    const endUser = delegatedNamespace({ kind: 'app_end_user', id: `${key.appId}/eu_${'e1'.repeat(12)}` }).namespace;
    assert.equal(spacePublicationFor({ projectId: w.projectId, clusterId: w.clusterId }, endUser, ID), null, 'the control: no publication of an end user\'s to build');
    const asked = await receive(s, w, { content: 'TEST The depot is let from the first of March.', key, owner: endUser, publish: true });
    const [first] = await claimed(s, [stageJob(asked, 1)]);
    await assert.rejects(runStageOne(firstPorts(w, s.db, embedder()), first!), TypeError);
    assert.deepEqual(await documentOf(asked), { version: 0, publication: null, passages: 0 }, 'nothing of the version written');
    const unpublished = await receive(s, w, { content: 'TEST The yard is let from the first of April.', key, owner: endUser });
    const [second] = await claimed(s, [stageJob(unpublished, 1)]);
    assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), second!), { kind: 'committed', written: 1 });
    assert.deepEqual(await documentOf(unpublished), { version: 1, publication: null, passages: 1 }, 'the end user\'s version unpublished, private');
});
