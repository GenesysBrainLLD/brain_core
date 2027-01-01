// The order of admission at the route, as the ingest by document receives it: the route writes every write it admits as a page of a
// version of its document, held for its version's stages, or ended at once where its version is over, and decides its refusals from the
// receipts, and from the pages held for a version open, whatever any stage has committed. Each family below is an admission history through
// the product's route statement, in a world of its own (the harness below), held to what the receipt decides of it (received, below): each
// write admitted, its page held, or ended, or refused at the route -- of two writes of one slot under one memory id the second, and a page
// sent alone while a version is open. What the core then holds is its versions' stages', the stage protocol's lessons
// (services/core/src/repositories/documentStages.test.ts).
// Seven fixed histories, and every history of three admissions: orderOfAdmission.histories.test.ts, orderOfAdmission.coordinator.test.ts.
// Needs a server, as the other suites here.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { enqueueMaskedIngest, type MaskedEnqueued } from './maskedIngest.ts';
import { receiptTicketOf, sealedFor } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';

// ---------------------------------------------------------------- the harness

const AT = new Date(Date.UTC(2026, 10, 4, 12, 0, 0));
const DOC = 'pdf_00000000000000e9';

type World = { readonly projectId: string; readonly clusterId: string; readonly owner: string; readonly incarnation: string };

let worlds = 0;

/** A project of its own, its owner, a Space -- two when asked --; another member of the Space when asked. */
async function world(s: ScratchDatabase, opts: { readonly member?: string; readonly spaces?: readonly string[] } = {}): Promise<World> {
    const n = ++worlds;
    const projectId = `prj_ooa${n}`;
    const owner = `TEST-owner-ooa${n}`;
    await s.sql`INSERT INTO core.users (subject) VALUES (${owner})`;
    const [{ incarnation_id: incarnation }] = await s.sql<{ incarnation_id: string }[]>`
        INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${projectId}, ${owner}, ${`TEST order ${n}`}) RETURNING incarnation_id`;
    for (const space of opts.spaces ?? ['default']) {
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${projectId}, ${space}, ${`TEST ${space}`})`;
    }
    if (opts.member !== undefined) {
        await s.sql`INSERT INTO core.users (subject) VALUES (${opts.member}) ON CONFLICT DO NOTHING`;
        for (const space of opts.spaces ?? ['default']) {
            await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${projectId}, ${space}, ${opts.member}, ${owner})`;
        }
    }
    return { projectId, clusterId: 'default', owner, incarnation };
}

/**
 * A write of an admission history. Of a page: its number; of a version, its id's name and its list; sent alone, the version it closes
 * when it names one. Of a connector item: its external id, and a page it names beside it. Who: the world's owner unless `writer` names
 * another, in the world's Space unless `space` does; its memory id its own, or one it shares with the writes of the same `memory`.
 */
type Write = {
    readonly name: string;
    readonly page?: number;
    readonly version?: string;
    readonly pages?: string;
    readonly closes?: string;
    readonly item?: string;
    readonly writer?: string;
    readonly space?: string;
    readonly memory?: string;
};

/** A version's id, made of its name in the history: the same name, the same version, in every world. */
const versionId = (name: string) => createHash('sha256').update(`version ${name}`).digest('hex').slice(0, 32);
/** A write's memory id and key, made of its name and the world: one name, one write. */
const idOf = (w: World, name: string, what: string) => createHash('sha256').update(`${w.projectId} ${name} ${what}`).digest('hex');

type Admitted = { readonly write: Write; readonly jobId: string; readonly memoryId: string } | { readonly write: Write; readonly refused: MaskedEnqueued };

/** The route's second statement for a write, as the product runs it: its job, or its refusal. */
async function admit(s: ScratchDatabase, w: World, write: Write): Promise<Admitted> {
    const memoryId = idOf(w, write.memory ?? write.name, 'memory').slice(0, 32);
    const jobId = `job_${idOf(w, write.name, 'job').slice(0, 32)}`;
    const subject = write.writer ?? w.owner;
    const answer = await enqueueMaskedIngest(s.db, { writing: { speaker: 'person', source: 'document', host: null },
        jobId, projectId: w.projectId, clusterId: write.space ?? w.clusterId, memoryId, actor: { kind: 'subject', subject },
        idempotencyKeyDigest: idOf(w, write.name, 'key'), projectIncarnationId: w.incarnation,
        request: { source: { type: 'text', content: `TEST ${write.name}`, memoryId } }, sealed: sealedFor([]), at: AT, erasureMark: 0, registryGeneration: 0, receiptTicket: await receiptTicketOf(s.db),
        page: write.item !== undefined || write.page === undefined ? null : {
            sourceDoc: DOC, pageNumber: write.page, version: write.version === undefined ? null : { id: versionId(write.version), pages: write.pages! },
            closes: write.closes === undefined ? null : versionId(write.closes),
        },
        item: write.item === undefined ? null : { source: 'drive', externalId: write.item },
    });
    return answer.ok ? { write, jobId: answer.named.jobId, memoryId } : { write, refused: answer };
}

/** A world's options: another member and other Spaces; and the history's writes that are pages of a version over, short of its last page. */
type Options = { readonly member?: string; readonly spaces?: readonly string[]; readonly over?: readonly string[] };

/**
 * What the receipt alone decides of an admission history (the ingest by document): the route writes every write it admits as a page
 * of a version of its document, held for its stages, or ended at once where that version is over, and decides its refusals from the receipts
 * alone -- so, in a world of its own, each write admitted, its page held, or ended as `over` says, or refused as `refused` says. What the core
 * then holds is the stage protocol's (documentStages.test.ts).
 */
async function received(s: ScratchDatabase, history: readonly Write[], refused: Readonly<Record<string, string>> = {}, opts: Options = {}): Promise<void> {
    const w = await world(s, opts);
    const got: Record<string, string> = {};
    const admitted: Array<[string, string]> = [];
    for (const write of history) {
        const a = await admit(s, w, write);
        if ('jobId' in a) admitted.push([a.jobId, opts.over?.includes(write.name) === true ? 'succeeded' : 'held']);
        else if (!a.refused.ok && a.refused.refusal === 'version_open') {
            const open = a.refused.openVersion;
            got[write.name] = `version_open ${history.find((x) => x.version !== undefined && versionId(x.version) === open)?.version ?? '?'}`;
        } else got[write.name] = a.refused.ok ? '?' : a.refused.refusal;
    }
    assert.deepEqual(got, refused, 'the route\'s refusals');
    const held = await s.sql<Array<{ job_id: string; state: string }>>`SELECT job_id, state FROM core.ingest_jobs WHERE project_id = ${w.projectId} AND kind = 'page'`;
    assert.deepEqual(held.map((r) => [r.job_id, r.state]).sort(), admitted.sort(), 'each write admitted, its page held for its version\'s stages, or ended where its version is over');
}

// ---------------------------------------------------------------- the families

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const LONG = { timeout: 300_000 };

test('three versions, the second stopped and resumed after the third came: the route admits each page, and ends at once the second\'s, over, resumed after the third\'s first', LONG, async () => {
    await received(s, [
        { name: 'A1', page: 1, version: 'A', pages: '1-2' },
        { name: 'B1', page: 1, version: 'B', pages: '1-3' },
        { name: 'C1', page: 1, version: 'C', pages: '1-2' },
        { name: 'B2', page: 2, version: 'B', pages: '1-3' },
        { name: 'B3', page: 3, version: 'B', pages: '1-3' },
    ], {}, { over: ['B2', 'B3'] });
});

test('a version of a longer list after a version written whole: the route admits each of its pages', LONG, async () => {
    await received(s, [
        { name: 'A1', page: 1, version: 'A', pages: '1-2' },
        { name: 'A2', page: 2, version: 'A', pages: '1-2' },
        { name: 'B1', page: 1, version: 'B', pages: '1-3' },
        { name: 'B2', page: 2, version: 'B', pages: '1-3' },
        { name: 'B3', page: 3, version: 'B', pages: '1-3' },
    ]);
});

test('a version of a shorter list after a version written whole: the route admits each of its pages', LONG, async () => {
    await received(s, [
        { name: 'A1', page: 1, version: 'A', pages: '1-3' },
        { name: 'A2', page: 2, version: 'A', pages: '1-3' },
        { name: 'A3', page: 3, version: 'A', pages: '1-3' },
        { name: 'B1', page: 1, version: 'B', pages: '1-2' },
        { name: 'B2', page: 2, version: 'B', pages: '1-2' },
    ]);
});

test('a page sent alone before a version, and one sent once the version is closed: the route admits both, the version closed by its last page', LONG, async () => {
    await received(s, [
        { name: 'P1', page: 1 },
        { name: 'A1', page: 1, version: 'A', pages: '1-2' },
        { name: 'A2', page: 2, version: 'A', pages: '1-2' },
        { name: 'Q2', page: 2 },
    ]);
});

test('a page sent alone while a version is open is refused at the route, 409 version_open, and nothing of it is written; one that names the version closes it, and is admitted', LONG, async () => {
    await received(s, [
        { name: 'R3', page: 3 },
        { name: 'B1', page: 1, version: 'B', pages: '1-2' },
        { name: 'S3', page: 3 },
        { name: 'T3', page: 3, closes: 'B' },
    ], { S3: 'version_open B' });
});

test('two versions of one page, and a page of an older version that comes late, its first page admitted before or after the newer\'s: the route admits each, the page that comes late ended at once', LONG, async () => {
    await received(s, [{ name: 'A1', page: 1, version: 'A', pages: '1' }, { name: 'B1', page: 1, version: 'B', pages: '1' }]);
    // A's first page admitted before B's makes A the older, its second sent late; and the other way: A's first page admitted after B's
    // makes A the newer, whatever its name -- the order is the core's, never the client's.
    await received(s, [
        { name: 'A1', page: 1, version: 'A', pages: '1-2' },
        { name: 'B1', page: 1, version: 'B', pages: '1-2' },
        { name: 'A2', page: 2, version: 'A', pages: '1-2' },
    ], {}, { over: ['A2'] });
    await received(s, [
        { name: 'B1', page: 1, version: 'B', pages: '1-2' },
        { name: 'A2', page: 2, version: 'A', pages: '1-2' },
        { name: 'A1', page: 1, version: 'A', pages: '1-2' },
    ]);
});

test('connector items: two revisions of one item, and an item beside a version of the page it names: the route admits each, the item\'s writes no page of the version', LONG, async () => {
    await received(s, [
        { name: 'I1', item: 'TEST-item', page: 1 },
        { name: 'I2', item: 'TEST-item', page: 1 },
        { name: 'V1', page: 1, version: 'V', pages: '1' },
    ]);
});

test('three pages sent alone of one page, three revisions of one item, two pages sent alone of one page: the route admits each', LONG, async () => {
    await received(s, [{ name: 'P', page: 1 }, { name: 'Q', page: 1 }, { name: 'R', page: 1 }]);
    await received(s, [{ name: 'I1', item: 'TEST-item', page: 1 }, { name: 'I2', item: 'TEST-item', page: 1 }, { name: 'I3', item: 'TEST-item', page: 1 }]);
    await received(s, [{ name: 'P1', page: 1 }, { name: 'Q1', page: 1 }]);
});

test('three writes of one page -- pages sent alone, versions of one page, one page of a version sent three times --, and of one item: the route admits each', LONG, async () => {
    const three = (extra: Partial<Write>): Write[] => [{ name: 'Pa', ...extra }, { name: 'Pb', ...extra }, { name: 'Pc', ...extra }];
    await received(s, three({ page: 1 }));
    await received(s, three({ page: 1 }).map((write, i) => ({ ...write, version: 'ABC'[i], pages: '1' })));
    await received(s, three({ page: 1, version: 'A', pages: '1-2' }));
    await received(s, three({ item: 'TEST-item' }));
});

test('two revisions of one item under two memory ids are admitted each; under one id the second is refused at the route, memory_id_taken, nothing of it written; the two older under one id and the newest under its own, the second refused', LONG, async () => {
    await received(s, [{ name: 'I1', item: 'TEST-item' }, { name: 'I2', item: 'TEST-item' }]);
    await received(s, [{ name: 'I1', item: 'TEST-item', memory: 'M' }, { name: 'I2', item: 'TEST-item', memory: 'M' }], { I2: 'memory_id_taken' });
    await received(s, [{ name: 'I1', item: 'TEST-item', memory: 'A' }, { name: 'I2', item: 'TEST-item', memory: 'A' }, { name: 'I3', item: 'TEST-item', memory: 'B' }],
        { I2: 'memory_id_taken' });
});

test('two writes of one slot under one memory id: the second refused at the route, memory_id_taken, nothing of it written; a memory written again under its id by its writer, two writes and three: each admitted', LONG, async () => {
    // Of a slot -- an item, a page sent alone, a page of a version -- the second write under the first's memory id never comes in: the two
    // families never share ids.
    for (const history of [
        [{ name: 'I1', item: 'TEST-item', memory: 'M' }, { name: 'I2', item: 'TEST-item', memory: 'M' }],
        [{ name: 'P1', page: 1, memory: 'M' }, { name: 'P2', page: 1, memory: 'M' }],
        [{ name: 'A1', page: 1, version: 'A', pages: '1', memory: 'M' }, { name: 'B1', page: 1, version: 'B', pages: '1', memory: 'M' }],
    ] as const satisfies ReadonlyArray<readonly Write[]>) {
        await received(s, history, { [history[1].name]: 'memory_id_taken' });
    }
    // A memory written again under its id, a write of no source: a version of its document each.
    await received(s, [{ name: 'W1', memory: 'M' }, { name: 'W2', memory: 'M' }]);
    await received(s, [{ name: 'W0', memory: 'M' }, { name: 'W1', memory: 'M' }, { name: 'W2', memory: 'M' }]);
});

test('one memory id across slots, writers and Spaces: a page\'s id taken by no write of no source, no item, no other writer -- each refused at the route, 409 memory_id_taken --, and a memory\'s by no page; the same id in another Space its own', LONG, async () => {
    const member = 'TEST-member-ooa-id';
    await received(s, [
        { name: 'P1', page: 1, memory: 'M' }, { name: 'W', memory: 'M' }, { name: 'I', item: 'TEST-item', memory: 'M' }, { name: 'Q', page: 2, memory: 'M' },
        { name: 'O', page: 1, writer: member, memory: 'M' }, { name: 'S', memory: 'M', space: 'second' }, { name: 'S2', page: 3, memory: 'M', space: 'second' },
        { name: 'N', memory: 'N' }, { name: 'NP', page: 4, memory: 'N' },
    ], { W: 'memory_id_taken', I: 'memory_id_taken', Q: 'memory_id_taken', O: 'memory_id_taken', S2: 'memory_id_taken', NP: 'memory_id_taken' },
    { member, spaces: ['default', 'second'] });
});

test('another writer and another Space: each document\'s admissions its own -- a member\'s page sent alone is no page of the owner\'s open version, nor is the owner\'s page in another Space --, each admitted', LONG, async () => {
    const member = 'TEST-member-ooa';
    await received(s, [
        { name: 'A1', page: 1, version: 'A', pages: '1-2' },
        { name: 'P1', page: 1, writer: member },
        { name: 'Q1', page: 1, space: 'second' },
        { name: 'R2', page: 2 },
    ], { R2: 'version_open A' }, { member, spaces: ['default', 'second'] });
});
