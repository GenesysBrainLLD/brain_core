// The memory id's two forms. A client that could name an id the core mints, which any client computes from an id it knows, would make a
// row hold one write's fact or another's by the order of the commits, or have the second writer to commit refused whole. The core mints its
// ids in the reserved form, which the route refuses as a client's: each such write is refused at the route, 400 memory_id_reserved,
// before any statement, nothing of it written in any table of the project. The ids the core mints are a version's -- its records'
// (stageThree.ts, recordMemoryId), its derived writes' (derivedWrite.ts, derivedFamily), its stages' family (contract.ts, stageJobOf)
// --, each of the reserved form. Every document's kind, by its own writer and by another member; beside it the permission, the same
// writes under ids of a client's form admitted. The route is the product's handler, called as the boundary calls it on the masker's
// channel. Needs a server, as the other suites here.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { ADMISSION_TICKET_HEADER, CLIENT_MEMORY_ID, SERVICE_IDENTITY, inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { createIngestRoute } from '../http/ingestRoute.ts';
import { testTicket, testTicketKey } from '../http/testing/admissionTicket.ts';
import { stageJobOf } from '../ingest/contract.ts';
import { derivedFamily } from '../ingest/document/derivedWrite.ts';
import { recordMemoryId } from '../ingest/document/stageThree.ts';
import { sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase } from './testing/scratchDatabase.ts';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let s: any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let route: any;
before(async () => {
    s = await createScratchDatabase({ client: 'product' });
    route = createIngestRoute({ database: { forRequest: () => s.db }, now: () => AT.getTime(), ticketKey: testTicketKey() });
});
after(async () => { await s?.drop(); });

const AT = new Date(Date.UTC(2026, 10, 5, 12, 0, 0));
const DOC = 'pdf_00000000000000f7';
/** A memory id of a client's form, as the clients of ours mint one. */
const clientId = (): string => inClientForm(randomBytes(16).toString('hex'));

type World = { projectId: string; clusterId: string; owner: string; member: string };
let worlds = 0;
async function world(): Promise<World> {
    const n = ++worlds;
    const projectId = `prj_frm${n}`;
    const owner = `TEST-owner-frm${n}`;
    const member = `TEST-member-frm${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${member})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`TEST forms ${n}`})`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, 'default', 'TEST default')`;
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${projectId}, 'default', ${member}, ${owner})`;
    return { projectId, clusterId: 'default', owner, member };
}

type Kind = 'memory' | 'page' | 'item';
type Writer = 'owner' | 'member';

/** A write through the route's handler, on the masker's channel, as the boundary hands it: its answer, and the job it named, if any. */
async function viaRoute(w: World, writer: Writer, kind: Kind, memoryId: string, name: string) {
    const metadata = kind === 'page' ? { sourceDoc: DOC, pageNumber: '1', docType: 'pdf' }
        : kind === 'item' ? { source: 'drive', externalId: `TEST-item-${name}` } : undefined;
    const idempotencyKey = randomUUID();
    const [{ incarnation_id: incarnationId }] = await s.sql`SELECT incarnation_id FROM core.projects WHERE project_id = ${w.projectId}`;
    // The edge's admission's ticket, as internalEdgeAdmit mints it for the writer: the subject and the scope the route enqueues under, and
    // the subject's logout epoch's row its statement writes where there is none, without which the enqueue refuses, begun_before_kill.
    const subject = writer === 'owner' ? w.owner : w.member;
    await s.sql`INSERT INTO core.logout_epochs (subject, epoch) VALUES (${subject}, 0) ON CONFLICT (subject) DO NOTHING`;
    const ticket = testTicket({ subject, projectId: w.projectId, spaceId: w.clusterId, idempotencyKey, incarnationId, nowMs: AT.getTime() });
    const answer = await route.handle({
        method: 'POST', target: '/v1/ingest', params: {}, query: {}, fields: null, peer: SERVICE_IDENTITY.masker,
        signal: new AbortController().signal, timeLeft: () => 30_000,
        headers: {
            [ADMISSION_TICKET_HEADER]: ticket, 'x-memory-project-id': w.projectId, 'x-memory-cluster-id': w.clusterId,
            'idempotency-key': idempotencyKey,
        },
        body: {
            source: { type: 'text', content: `TEST ${name}`, memoryId, entityAnchors: [], epoch: 0 }, ...(metadata === undefined ? {} : { metadata }),
            sealed: sealedFor([], { fingerprint: randomBytes(32).toString('hex') }),
        },
    });
    return answer as { status: number; body: { code?: string; action?: string; retryable?: boolean; jobId?: string } };
}

/** Every row of the project in every table of core that names a project: a count and a digest per table. */
async function inventory(projectId: string): Promise<Record<string, string>> {
    const tables = await s.sql`SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
        WHERE c.table_schema = 'core' AND c.column_name = 'project_id' ORDER BY c.table_name`;
    const out: Record<string, string> = {};
    for (const { table_name: table } of tables) {
        const [r] = await s.sql.unsafe(`SELECT count(*)::int AS n, md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) AS d
            FROM "core"."${table}" t WHERE t.project_id = $1`, [projectId]);
        out[table] = `${r.n}:${r.d}`;
    }
    return out;
}

/** A refusal of the route for the memory id's form: 400 memory_id_reserved, its action and that a retry would not pass. */
function assertReserved(answer: Awaited<ReturnType<typeof viaRoute>>, what: string): void {
    assert.deepEqual([answer.status, answer.body.code, answer.body.action, answer.body.retryable], [400, 'memory_id_reserved', 'use_new_memory_id', false], `${what}: ${JSON.stringify(answer.body)}`);
}

/** The ids the core mints for a document's first version, each of the reserved form: a record's, a derived write's, its stages' family. */
const mintedFor = (documentId: string): ReadonlyArray<readonly [string, string]> => [
    ['a record\'s', recordMemoryId(documentId, 1, 0)], ['a derived write\'s', derivedFamily(documentId, 1, 'brief')], ['its stages\' family', stageJobOf(documentId, 1, 1).memoryId],
];

for (const kind of ['memory', 'page', 'item'] as const) {
    test(`${kind === 'item' ? 'a connector item\'s' : `a ${kind}'s`} document: a write under an id the core mints for its version, by its writer and by another, is refused at the route, 400 memory_id_reserved, nothing of it written`, async () => {
        const w = await world();
        const a = await viaRoute(w, 'owner', kind, clientId(), 'A');
        assert.equal(a.status, 202, JSON.stringify(a.body));
        const [{ document_id: documentId }] = await s.sql`SELECT document_id FROM core.documents WHERE project_id = ${w.projectId}`;
        for (const [what, id] of mintedFor(documentId)) {
            for (const writer of ['owner', 'member'] as const) {
                const before = await inventory(w.projectId);
                assertReserved(await viaRoute(w, writer, kind, id, 'B'), `${kind}, B under ${what} id by the ${writer}`);
                assert.deepEqual(await inventory(w.projectId), before, `${kind}, B under ${what} id by the ${writer}: nothing of the refused write written`);
            }
        }
    });
}

test('the permission beside it: the same writes under ids of a client\'s form are admitted, a page\'s, a memory\'s and an item\'s, by either writer; the minted ids are none of them', async () => {
    const w = await world();
    for (const kind of ['memory', 'page', 'item'] as const) {
        for (const writer of ['owner', 'member'] as const) {
            const id = clientId();
            assert.match(id, CLIENT_MEMORY_ID);
            const answer = await viaRoute(w, writer, kind, id, `${kind}-${writer}`);
            assert.equal(answer.status, 202, `${kind} by the ${writer}: ${JSON.stringify(answer.body)}`);
        }
    }
    const documents = await s.sql`SELECT document_id FROM core.documents WHERE project_id = ${w.projectId}`;
    for (const { document_id: documentId } of documents) {
        for (const [what, id] of mintedFor(documentId)) assert.doesNotMatch(id, CLIENT_MEMORY_ID, `${what} id is of the reserved form`);
    }
    // The positive control of the refusal's reason: the reserved form's first id of each digit, the client's last.
    for (const digit of '01234567') assert.equal((await viaRoute(w, 'member', 'memory', digit + 'f'.repeat(31), `edge ${digit}`)).status, 202, `first digit ${digit}`);
    for (const digit of '89abcdef') assertReserved(await viaRoute(w, 'member', 'memory', digit + '0'.repeat(31), `edge ${digit}`), `first digit ${digit}`);
});
