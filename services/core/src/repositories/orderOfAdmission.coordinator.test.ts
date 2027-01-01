// The order of admission in every history below, on the route's statement over a real cluster. Needs a server, as the other
// suites here.
//
// 1. Every admission history. A version A of three pages written whole; then B, list 1-2, of two pages, and one page sent alone, P, on
//    page 1, 2 or 3, the three admissions in every order, on a world of its own: 6 histories, 18 runs. P admitted while B is open is
//    refused at the route, 409 version_open; every other write is admitted, its page held for its version's stages (the ingest by
//    document), whose stores are the stage protocol's lessons (services/core/src/repositories/documentStages.test.ts).
// 2. Another writer. A member's version of the same document beside the owner's: each writer's admissions, and so whether a version is
//    open, its own; a member's open version refuses no page the owner sends alone, nor takes the owner's orders.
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

type Page = { page: number; version?: string; pages?: string };
type Admitted = { name: string; page: Page; jobId: string; memoryId: string; subject: string };

/** The route's second statement for a page, as the product runs it: its job, or null when the route refuses it, 409 version_open. */
async function admitOrRefused(w: World, name: string, page: Page, subject = w.owner): Promise<Admitted | null> {
    const memoryId = hex(16);
    const jobId = `job_${hex(16)}`;
    const answer = await enqueueMaskedIngest(s.db, {
        writing: { speaker: 'person', source: 'document', host: null }, jobId, projectId: w.projectId, clusterId: w.clusterId, memoryId, actor: { kind: 'subject', subject },
        idempotencyKeyDigest: hex(32), projectIncarnationId: w.incarnation, request: { source: { type: 'text', content: 'x', memoryId } },
        sealed: sealedFor([]), at: AT, erasureMark: 0, registryGeneration: 0, receiptTicket: await receiptTicketOf(s.db), page: { sourceDoc: DOC, pageNumber: page.page, version: page.version === undefined ? null : { id: page.version, pages: page.pages! } },
    });
    if (!answer.ok && answer.refusal === 'version_open') return null;
    assert.ok(answer.ok, JSON.stringify(answer));
    return { name, page, jobId: answer.named.jobId, memoryId, subject };
}

/** The route's second statement for a page it must admit. */
async function admit(w: World, name: string, page: Page, subject = w.owner): Promise<Admitted> {
    const admitted = await admitOrRefused(w, name, page, subject);
    assert.ok(admitted !== null, `${name}: refused, version_open`);
    return admitted;
}

/** Every order of the items given. */
function permutations<T>(items: readonly T[]): T[][] {
    if (items.length <= 1) return [[...items]];
    return items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]));
}

// The ingest by document: the route writes every page it admits as a page of a version of its document, held for that version's
// stages, and decides from the receipts, and from the pages held, whether a version is open -- whatever any stage has committed --, so
// that an admission history, the order of the three admissions, decides the route's answers alone; what the core then holds is the
// version's stages', the stage protocol's lessons (services/core/src/repositories/documentStages.test.ts).
test('every admission history of a version of two pages and a page sent alone, on each of three pages, after a version written whole: the page alone refused at the route exactly while the version is open -- one of its pages admitted and the other not --, every other write admitted, its page held for its version\'s stages', { timeout: 900_000 }, async () => {
    const histories = permutations(['B1', 'B2', 'P'] as const);
    assert.equal(histories.length, 6, 'three admissions, in every order');
    const mismatches: unknown[] = [];
    let runs = 0;
    for (const p of [1, 2, 3]) {
        for (const history of histories) {
            const w = await world();
            const A = hex(16);
            const held: string[] = [];
            for (const page of [1, 2, 3]) held.push((await admit(w, `A${page}`, { page, version: A, pages: '1-3' })).jobId);
            const B = hex(16);
            let refused = false;
            const admittedB = new Set<string>();
            let open = false;
            for (const who of history) {
                if (who === 'P') {
                    open = admittedB.size === 1;
                    const x = await admitOrRefused(w, 'P', { page: p });
                    if (x === null) refused = true;
                    else held.push(x.jobId);
                } else {
                    held.push((await admit(w, who, { page: who === 'B1' ? 1 : 2, version: B, pages: '1-2' })).jobId);
                    admittedB.add(who);
                }
            }
            const pages = await s.sql`SELECT job_id, state FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND kind = 'page'`;
            const states = pages.map((r: { job_id: string; state: string }) => [r.job_id, r.state]).sort();
            runs += 1;
            if (refused !== open || JSON.stringify(states) !== JSON.stringify(held.map((jobId) => [jobId, 'held']).sort())) {
                mismatches.push({ p, history: history.join(' '), refused, open, states });
            }
        }
    }
    assert.deepEqual(mismatches, []);
    assert.equal(runs, 18, 'six admission histories on each of three pages');
});

test('another writer: a member\'s version of the same document, open, refuses no page the owner sends alone, nor takes the owner\'s orders: each writer\'s admissions, and its open version, its own', { timeout: 120_000 }, async () => {
    const member = 'TEST-member-vwc';
    // The member writes in the owner's Space, by its membership.
    const join = async (w: World) => {
        await s.sql`INSERT INTO core.users (subject) VALUES (${member}) ON CONFLICT DO NOTHING`;
        await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${w.projectId}, ${w.clusterId}, ${member}, ${w.owner})`;
    };
    // The writer's document's row as the receipt leaves it (core.documents, which holds the order of admission).
    const rowOf = async (w: World, owner: string) => (await s.sql`SELECT admitted_order, open_version, open_pages FROM core.documents WHERE project_id = ${w.projectId} AND owner_id = ${owner} AND source_doc = ${DOC}`)[0];
    {
        // The member's version open on the document, its first page admitted; the owner's page sent alone, admitted, the owner's first
        // order; the owner's version admitted after it.
        const w = await world();
        await join(w);
        const mv = hex(16);
        await admit(w, 'M1', { page: 1, version: mv, pages: '1-2' }, member);
        assert.deepEqual(await rowOf(w, member), { admitted_order: 1, open_version: mv, open_pages: 1 });
        const p = await admit(w, 'P', { page: 1 });
        const [{ version_order: carried, received: own }] = await s.sql`SELECT j.version_order, (SELECT count(*)::int FROM core.ingest_jobs o WHERE o.project_id = j.project_id
            AND o.document_id = j.document_id AND o.kind = 'page' AND o.receipt_ticket <= j.receipt_ticket) AS received FROM core.ingest_jobs j WHERE j.job_id = ${p.jobId}`;
        assert.deepEqual([carried, own], [1, 1], 'the owner\'s page alone takes the owner\'s first receipt, the member\'s version none of it');
        await admit(w, 'V1', { page: 1, version: hex(16), pages: '1' });
        assert.deepEqual(await rowOf(w, w.owner), { admitted_order: 2, open_version: null, open_pages: 0 }, 'the owner\'s version of one page, complete');
        assert.deepEqual(await rowOf(w, member), { admitted_order: 1, open_version: mv, open_pages: 1 }, 'the member\'s still open');
    }
    {
        // The owner's version A received whole; the member's version open; the owner's page sent alone: admitted.
        const w = await world();
        await join(w);
        await admit(w, 'A1', { page: 1, version: hex(16), pages: '1' });
        await admit(w, 'M1', { page: 1, version: hex(16), pages: '1-2' }, member);
        await admit(w, 'P', { page: 1 });
        assert.deepEqual(await rowOf(w, w.owner), { admitted_order: 2, open_version: null, open_pages: 0 }, 'a member\'s open version refuses no page of the owner\'s');
    }
});
