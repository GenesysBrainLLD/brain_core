// A change of publication refused (stageOne.ts, publicationChanged): a document's publication to its Space is its first version's; a later
// version whose writes ask another, or a version whose writes ask two, is refused whole at its first stage, before its vectors -- each page
// it would take refused, publication_changed, its writes retired, an older write it would supersede left held, the row as it was --,
// whoever wrote its pages: the publication is decided before its writers' credentials. On the stages' world (testing/stageWorld.ts),
// every value invented. Needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import type { StageJob } from './documentStages.ts';
import { apiKeyWorld } from './testing/apiKeyWorld.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import {
    AT, WAITS, claimed, embedder, firstPorts, keyRevoked, receive, stageJob, stageKey, stageWorld, type Received, type StageKey, type StageWorld,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number): string => randomBytes(bytes).toString('hex');
const CHANGED = { kind: 'refused', outcome: { reason: 'publication_changed' } };

/** The document's row: the version a reader sees and whether it is published to its Space. */
async function rowOf(written: Pick<Received, 'documentId'>) {
    const [row] = await s.sql<Array<{ version: number; published: boolean }>>`SELECT version, space_publication IS NOT NULL AS published
        FROM core.documents WHERE document_id = ${written.documentId}`;
    return { version: row!.version, published: row!.published };
}

/** A page's job: its state and its outcome, and whether its write's namespace is still reserved. */
async function jobOf(w: StageWorld, written: Pick<Received, 'jobId'>, ns: string) {
    const [job] = await s.sql<Array<{ state: string; outcome: unknown }>>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    const reserved = await s.sql`SELECT 1 FROM core.tier3_namespaces WHERE project_id = ${w.projectId} AND ns = ${ns}`;
    return { state: job!.state, outcome: job!.outcome, reserved: reserved.length === 1 };
}

/** The namespace a held page's write reserved, read before its stage ends it. */
async function nsOf(written: Pick<Received, 'jobId'>): Promise<string> {
    const [job] = await s.sql<Array<{ tier3_ns: string }>>`SELECT tier3_ns FROM core.ingest_jobs WHERE job_id = ${written.jobId}`;
    return job!.tier3_ns;
}

/** A first stage run to its end on the lesson's client. */
const first = (w: StageWorld, job: StageJob | undefined) => runStageOne(firstPorts(w, s.db, embedder()), job!);

/** A second key of the app `one` is of, its own lineage, held by the project's owner: another agent of one app. */
async function sameAppKey(w: StageWorld, one: StageKey): Promise<StageKey> {
    const key = await apiKeyWorld(s).key({ projectId: w.projectId, appId: one.appId, heldBy: w.owner, spaceIds: [w.clusterId], operations: ['ingest'], createdAt: new Date(AT.getTime() - 1_000) });
    return { keyId: key.keyId, appId: one.appId, proof: key.proof(AT.getTime()) };
}

// A memory committed private; versions 2, private, and 3, asking to publish, received; version 3's stage first: refused, its page refused
// and its write retired, the row as it was, version 2's page left held, whose stage then commits it. @lesson -- red with no check
// (stageOne.ts, publicationChanged answering false): version 3 committed, the document published.
test('a later version asking to publish a document committed private is refused whole at its first stage; an older write it would supersede stays held, and commits after', WAITS, async () => {
    const w = await stageWorld(s);
    const memoryId = inClientForm(hex(16));
    const v1 = await receive(s, w, { content: 'TEST The first minutes.', memoryId });
    const [one] = await claimed(s, [stageJob(v1, 1)]);
    assert.equal((await first(w, one)).kind, 'committed', 'the control: version 1, private');
    const v2 = await receive(s, w, { content: 'TEST The second minutes.', memoryId });
    const v3 = await receive(s, w, { content: 'TEST The third minutes.', memoryId, publish: true });
    const ns3 = await nsOf(v3);
    const [, two, three] = await claimed(s, [stageJob(v1, 2), stageJob(v2, 1), stageJob(v3, 1)]);
    assert.deepEqual(await first(w, three), CHANGED);
    assert.deepEqual(await jobOf(w, v3, ns3), { state: 'refused', outcome: { reason: 'publication_changed' }, reserved: false }, 'its page refused, its write retired');
    assert.deepEqual([await rowOf(v3), (await jobOf(w, v2, await nsOf(v2))).state], [{ version: 1, published: false }, 'held'], 'the row as it was, version 2\'s page held');
    assert.equal((await first(w, two)).kind, 'committed', 'version 2, private as its document, commits');
    assert.deepEqual(await rowOf(v2), { version: 2, published: false });
});

// The reverse: a memory whose first version published commits published, and a later version private is refused. @lesson -- red with
// no check: version 2 committed, the document unpublished; red with every version refused: the first one's control.
test('a first version that publishes commits published; a later one asking not to is refused, the document published as it was', WAITS, async () => {
    const w = await stageWorld(s);
    const memoryId = inClientForm(hex(16));
    const v1 = await receive(s, w, { content: 'TEST The first minutes.', memoryId, publish: true });
    const [one] = await claimed(s, [stageJob(v1, 1)]);
    assert.equal((await first(w, one)).kind, 'committed', 'the control: a first version chooses its publication');
    assert.deepEqual(await rowOf(v1), { version: 1, published: true });
    const v2 = await receive(s, w, { content: 'TEST The second minutes.', memoryId });
    const [, two] = await claimed(s, [stageJob(v1, 2), stageJob(v2, 1)]);
    assert.deepEqual(await first(w, two), CHANGED);
    assert.deepEqual(await rowOf(v2), { version: 1, published: true });
});

// The control: a later version asking the publication its document has commits, published as it was. @lesson -- red with every version
// that asks a publication refused (publicationChanged answering true): version 2 refused.
test('a later version asking the publication its document has commits', WAITS, async () => {
    const w = await stageWorld(s);
    const memoryId = inClientForm(hex(16));
    const v1 = await receive(s, w, { content: 'TEST The first minutes.', memoryId, publish: true });
    const [one] = await claimed(s, [stageJob(v1, 1)]);
    assert.equal((await first(w, one)).kind, 'committed');
    const v2 = await receive(s, w, { content: 'TEST The second minutes.', memoryId, publish: true });
    const [, two] = await claimed(s, [stageJob(v1, 2), stageJob(v2, 1)]);
    assert.equal((await first(w, two)).kind, 'committed');
    assert.deepEqual(await rowOf(v2), { version: 2, published: true });
});

// A first version of two pages, one asking to publish and one not: refused whole, both pages refused and their writes retired, no version
// committed. @lesson -- red with no check: the version committed, published as its newest write asked.
test('a version whose pages ask two publications is refused whole, its first version too', WAITS, async () => {
    const w = await stageWorld(s);
    const [sourceDoc, version] = [`pdf_${hex(8)}`, hex(16)];
    const p1 = await receive(s, w, { content: 'TEST Page one.', page: { sourceDoc, number: 1, version, pages: '1-2' }, publish: true });
    const p2 = await receive(s, w, { content: 'TEST Page two.', page: { sourceDoc, number: 2, version, pages: '1-2' } });
    const [ns1, ns2] = [await nsOf(p1), await nsOf(p2)];
    const [job] = await claimed(s, [stageJob(p2, 1)]);
    assert.deepEqual(await first(w, job), CHANGED);
    const refused = { state: 'refused', outcome: { reason: 'publication_changed' }, reserved: false };
    assert.deepEqual([await jobOf(w, p1, ns1), await jobOf(w, p2, ns2), await rowOf(p2)], [refused, refused, { version: 0, published: false }]);
});

// Two agents of one app write a version's two pages, the first asking to publish and the second not; the first's key is revoked. The
// publication is decided first: the version refused whole, publication_changed, the revoked writer's page among them. The control, the
// first's page not asking to publish: its page refused for its key, the second's committed. @lesson -- red with no check: the control's.
test('a version refused for its publication is refused whole, whoever wrote its pages: the publication is decided before the writers\' credentials', WAITS, async () => {
    for (const publish of [true, false]) {
        const w = await stageWorld(s);
        const k1 = await stageKey(s, w);
        const k2 = await sameAppKey(w, k1);
        const [sourceDoc, version] = [`pdf_${hex(8)}`, hex(16)];
        const p1 = await receive(s, w, { content: 'TEST Page one.', page: { sourceDoc, number: 1, version, pages: '1-2' }, key: k1, publish });
        const p2 = await receive(s, w, { content: 'TEST Page two.', page: { sourceDoc, number: 2, version, pages: '1-2' }, key: k2 });
        await keyRevoked(s, k1);
        const [job] = await claimed(s, [stageJob(p2, 1)]);
        const outcome = await first(w, job);
        const states = async () => (await s.sql<Array<{ outcome: unknown }>>`SELECT outcome FROM core.ingest_jobs WHERE job_id IN ${s.sql([p1.jobId, p2.jobId])}
            ORDER BY page_number`).map((row) => row.outcome);
        if (publish) {
            assert.deepEqual([outcome, await states()], [CHANGED, [{ reason: 'publication_changed' }, { reason: 'publication_changed' }]], 'refused whole, the revoked writer\'s page too');
        } else {
            const revoked = { reason: 'credential_revoked' };
            assert.deepEqual([outcome, await states()], [{ kind: 'refused', outcome: revoked }, [revoked, revoked]], 'the control: the revoked writer\'s page refused for its key, and its edition with it');
        }
    }
});
