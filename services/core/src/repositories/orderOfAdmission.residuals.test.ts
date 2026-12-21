// Four families of writes, each admitted through the product's route statement: two writes of no source under one memory id, both
// admitted; two pages, and a page and a write of no source, under one memory id, the second refused at the route, 409 memory_id_taken;
// and the control, two pages sent alone on one page. The route writes every write it admits as a page of a version of its document, held
// for its version's stages, whose order is the stage protocol's (services/core/src/repositories/documentStages.test.ts): each family is
// held here to the receipt -- the route's refusals, each other write admitted, its page held. Needs a server, as the other suites here.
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

const AT = new Date(Date.UTC(2026, 10, 5, 12, 0, 0));
const DOC = 'pdf_00000000000000c5';
const hex = (bytes: number) => randomBytes(bytes).toString('hex');

type World = { projectId: string; clusterId: string; owner: string; incarnation: string };
let worlds = 0;
async function world(): Promise<World> {
    const n = ++worlds;
    const projectId = `prj_rsd${n}`;
    const owner = `TEST-owner-rsd${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnation }] = await s.sql`
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`TEST residuals ${n}`}) RETURNING incarnation_id`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'Default Space')`;
    return { projectId, clusterId: 'default', owner, incarnation };
}

/** A write: a page of DOC sent alone or of a version, or no source at all; its memory id given, or new. */
type Write = { name: string; page: number | null; version?: string; pages?: string; closes?: string; memoryId?: string };

async function admit(w: World, write: Write, key = hex(32)) {
    const memoryId = write.memoryId ?? hex(16);
    const page = write.page === null ? null : {
        sourceDoc: DOC, pageNumber: write.page,
        version: write.version === undefined ? null : { id: write.version, pages: write.pages! },
        ...(write.closes === undefined ? {} : { closes: write.closes }),
    };
    return enqueueMaskedIngest(s.db, {
        writing: { speaker: 'person', source: 'document', host: null }, jobId: `job_${hex(16)}`, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor: { kind: 'subject', subject: w.owner },
        idempotencyKeyDigest: key, projectIncarnationId: w.incarnation, request: { source: { type: 'text', content: `TEST ${write.name}`, memoryId } },
        sealed: sealedFor([]), at: AT, erasureMark: 0, registryGeneration: 0, receiptTicket: await receiptTicketOf(s.db), page, item: null,
    });
}

const X = hex(16);
/** Each family: its plan, and the route's refusals. */
const FAMILIES: Array<[string, Write[], Record<string, string>]> = [
    // A write of no source, the same memory id twice: both admitted, two versions of the memory's document.
    ['no source, one memory id, two writes', [{ name: 'W1', page: null, memoryId: X }, { name: 'W2', page: null, memoryId: X }], {}],
    // Two slots under one memory id: two pages sent alone, pages 1 and 2, one memory id. The second refused at the route.
    ['two pages, one memory id', [{ name: 'P1', page: 1, memoryId: X }, { name: 'P2', page: 2, memoryId: X }], { P2: 'memory_id_taken' }],
    // Two slots under one memory id: a page and a write of no source. The write of no source refused at the route.
    ['a page and no source, one memory id', [{ name: 'P1', page: 1, memoryId: X }, { name: 'W', page: null, memoryId: X }], { W: 'memory_id_taken' }],
    // The control: two pages sent alone on one page, each its own memory id: both admitted.
    ['control: two pages alone on one page', [{ name: 'P', page: 1 }, { name: 'Q', page: 1 }], {}],
];

for (const [label, plan, refused] of FAMILIES) {
    test(`residual family: ${label}: the route's refusals, each other write admitted, its page held`, { timeout: 120_000 }, async () => {
        const w = await world();
        const got: Record<string, string> = {};
        const held: string[] = [];
        for (const write of plan) {
            const answer = await admit(w, write);
            if (answer.ok) held.push(answer.named.jobId);
            else got[write.name] = answer.refusal;
        }
        assert.deepEqual(got, refused, `${label}: the route's refusals`);
        const rows = await s.sql`SELECT job_id, state FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND kind = 'page'`;
        assert.deepEqual(rows.map((r: { job_id: string; state: string }) => [r.job_id, r.state]).sort(), held.map((jobId) => [jobId, 'held']).sort(), `${label}: each admitted, its page held`);
    });
}

test('the route: a page sent alone while a version is open is refused with its id, and closes it when it names it', async () => {
    const w = await world();
    const V = hex(16);
    const opened = await admit(w, { name: 'V1', page: 1, version: V, pages: '1-2' });
    assert.ok(opened.ok, JSON.stringify(opened));
    const refused = await admit(w, { name: 'A', page: 2 });
    assert.deepEqual(refused, { ok: false, refusal: 'version_open', openVersion: V });
    const closing = await admit(w, { name: 'C', page: 2, closes: V });
    assert.ok(closing.ok, JSON.stringify(closing));
    const after = await admit(w, { name: 'D', page: 2 });
    assert.ok(after.ok, `after its close, a page sent alone is admitted: ${JSON.stringify(after)}`);
});
