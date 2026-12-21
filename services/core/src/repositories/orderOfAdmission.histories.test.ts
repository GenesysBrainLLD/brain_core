// @lesson -- seven fixed admission histories, each write admitted and its page held whatever its order (six
// orders for three jobs): the six kinds planOf writes, and two writes of one connector item. The ingest by document: the
// route writes every write it admits as a page of a version of its document, held for its version's
// stages, whose order is the stage protocol's (services/core/src/repositories/documentStages.test.ts):
// each history's writes are held here to the receipt -- each admitted, its page held. Needs a server,
// as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

import { enqueueMaskedIngest } from './maskedIngest.ts';
import { receiptTicketOf, sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase } from './testing/scratchDatabase.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let s: any;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const AT = new Date(Date.UTC(2026, 10, 4, 12, 0, 0));
const DOC = 'pdf_00000000000000e7';
const hex = (bytes: number) => randomBytes(bytes).toString('hex');

type World = { projectId: string; clusterId: string; owner: string; incarnation: string };
let worlds = 0;
async function world(): Promise<World> {
    const n = ++worlds;
    const projectId = `prj_vwc${n}`;
    const owner = `TEST-owner-vwc${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnation }] = await s.sql`
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`TEST versions ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'Default Space')`;
    return { projectId, clusterId: 'default', owner, incarnation };
}

type Page = { page: number; version?: string; pages?: string; connector?: string };
type Admitted = { name: string; page: Page; jobId: string; memoryId: string; subject: string };

/** The route's second statement for a page, as the product runs it. */
async function admit(w: World, name: string, page: Page, subject = w.owner): Promise<Admitted> {
    const memoryId = hex(16);
    const jobId = `job_${hex(16)}`;
    const answer = await enqueueMaskedIngest(s.db, { writing: { speaker: 'person', source: 'document', host: null },
        jobId, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor: { kind: 'subject', subject },
        idempotencyKeyDigest: hex(32), projectIncarnationId: w.incarnation, request: { source: { type: 'text', content: `TEST ${name}`, memoryId } },
        sealed: sealedFor([]), at: AT, erasureMark: 0, registryGeneration: 0, receiptTicket: await receiptTicketOf(s.db), page: page.connector ? null : { sourceDoc: DOC, pageNumber: page.page, version: page.version === undefined ? null : { id: page.version, pages: page.pages! } },
        item: page.connector ? { source: 'drive', externalId: page.connector } : null,
    });
    assert.ok(answer.ok, JSON.stringify(answer));
    return { name, page, jobId: answer.named.jobId, memoryId, subject };
}

/** The writes of a history, by its kind: a page sent alone, a version's page, an item's. */
function planOf(kind: string): Record<string, Page> {
 const V = hex(16), A = hex(16), B = hex(16);
 return kind === 'alone' ? { P: { page: 1 }, Q: { page: 1 } }
  : kind === 'same-version-page' ? { P: { page: 1, version: V, pages: '1' }, Q: { page: 1, version: V, pages: '1' } }
  : kind === 'old-partial' ? { A2: { page: 2, version: A, pages: '1-2' }, B1: { page: 1, version: B, pages: '1-2' } }
  : kind === 'old-unconfirmed' ? { A2: { page: 2, version: A, pages: '1-2' }, B1: { page: 1, version: B, pages: '1-2' }, B2: { page: 2, version: B, pages: '1-2' } }
  : kind === 'connector' ? { C: { page: 2, connector: 'TEST-item' }, B1: { page: 1, version: B, pages: '1' } }
  : { P: { page: 2 }, B1: { page: 1, version: B, pages: '1-2' } };
}

// The ingest by document: each write of the six histories is admitted whatever its order, its page held for its version's
// stages.
for (const kind of ['alone', 'same-version-page', 'old-partial', 'old-unconfirmed', 'connector', 'known-alone-partial'] as const) {
 test(`receipt: ${kind}: each write admitted, its page held`, { timeout: 120000 }, async () => {
  const w = await world();
  const held: string[] = [];
  for (const [name, page] of Object.entries(planOf(kind))) held.push((await admit(w, name, page)).jobId);
  const rows = await s.sql`SELECT job_id, state FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND kind = 'page'`;
  assert.deepEqual(rows.map((r: { job_id: string; state: string }) => [r.job_id, r.state]).sort(), held.map((jobId) => [jobId, 'held']).sort());
 });
}

// Two writes of one connector item are two versions of its document, each received by the route, its page held for its version's stages.
test('receipt: connector-same-item: two writes of one item admitted, each a version of the item\'s document, its page held', { timeout: 120000 }, async () => {
 const w = await world();
 const first = await admit(w, 'P', { page: 2, connector: 'TEST-item' });
 const second = await admit(w, 'Q', { page: 2, connector: 'TEST-item' });
 const rows = await s.sql`SELECT job_id, state, document_id, document_version FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND kind = 'page' ORDER BY document_version`;
 assert.deepEqual(rows.map((r: { job_id: string; state: string; document_version: number }) => [r.job_id, r.state, r.document_version]), [[first.jobId, 'held', 1], [second.jobId, 'held', 2]]);
 assert.equal(new Set(rows.map((r: { document_id: string }) => r.document_id)).size, 1, 'one document, the item\'s');
});
