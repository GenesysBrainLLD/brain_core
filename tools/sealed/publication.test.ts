// A document's publication through the real boundary, the masker's server on mTLS and the worker, on the NER's double: a memory written
// private, then written again under its id asking to be published -- a later version of its document of one page --, ends its page's job
// refused, publication_changed, at its version's first stage, the document private as its first version chose it (services/core/src/
// ingest/document/stageOne.ts, publicationChanged). Every value invented. Needs a server, as the suites of services/core/src/repositories/.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECT, newMemoryId, sealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };

// @lesson -- red with no check of the publication (stageOne.ts, publicationChanged answering false): the second write committed, the
// document published. Its control: the same memory written again private commits.
test('@lesson a memory written private, then again under its id asking to be published: that write\'s job ends refused, publication_changed, and the document stays private', WAITS, async (t) => {
    const world = await sealedWorld(t, { double: { names: [] } });
    const session = await world.signIn();
    const worker = await world.worker(t, { concurrency: 1 });
    const memoryId = newMemoryId();
    const jobOf = async (jobId: string | undefined) => (await world.h.scratch.sql<Array<{ state: string; outcome: unknown }>>`
        SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId ?? ''}`)[0];
    const documentOf = async () => (await world.h.scratch.sql<Array<{ version: number; published: boolean }>>`
        SELECT version, space_publication IS NOT NULL AS published FROM core.documents WHERE project_id = ${PROJECT}`)[0];
    for (const content of ['TEST The minutes of the board.', 'TEST The minutes of the board, read again.']) {
        const sent = await world.ingest(session, content, { memoryId });
        assert.equal(sent.status, 202, JSON.stringify(sent.body));
        assert.ok((await worker.settled()).every((e) => e.state === 'succeeded'), 'the control: each private write committed');
    }
    assert.deepEqual(await documentOf(), { version: 2, published: false });
    const published = await world.ingest(session, 'TEST The minutes of the board, amended.', { memoryId, publishToSpace: true });
    assert.equal(published.status, 202, JSON.stringify(published.body));
    const endings = await worker.settled();
    assert.deepEqual(endings.filter((e) => e.state !== 'succeeded').map((e) => [e.state, e.outcome]), [['refused', { reason: 'publication_changed' }]], 'its first stage refused');
    assert.deepEqual(await jobOf(published.body.jobId), { state: 'refused', outcome: { reason: 'publication_changed' } }, 'its page\'s job, as its route reads it');
    assert.deepEqual(await documentOf(), { version: 2, published: false }, 'the document as its first version chose it');
});
