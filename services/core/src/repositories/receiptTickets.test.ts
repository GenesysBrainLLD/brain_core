// The receipt's tickets (core.receipt_tickets): of their one form -- a bigint from 1 by one, never cycling, logged, CACHE 1 --, so that
// the tickets taken on any connections follow the order of the calls; and what they order at a version's first stage, the newest write
// of a page the one received later, whatever the order in which the two were admitted, and a page's write committed last -- empty,
// with text, or the page retired outside a newer version's list -- never replaced by an older one (core.received_pages). Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { receiptTicketOf } from './testing/maskedJob.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { WAITS, claimed, embedder, firstPorts, receive, stageJob, stageWorld, type Received } from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number) => randomBytes(bytes).toString('hex');

/** Each page's write a first stage committed last, as its row keeps it: [page, version, ticket], in the pages' order. */
async function committedOf(projectId: string): Promise<Array<[number, number, number]>> {
    const rows = await s.sql<Array<{ page_number: number; write_version: number; write_ticket: string }>>`SELECT page_number, write_version, write_ticket::text
        FROM core.received_pages WHERE project_id = ${projectId} AND write_version IS NOT NULL ORDER BY page_number`;
    return rows.map((r) => [r.page_number, r.write_version, Number(r.write_ticket)]);
}

/** The passages of a project's document, [page, text], in their order. */
async function pagesOf(projectId: string): Promise<Array<[number, string]>> {
    return (await s.sql<Array<{ page: number; text: string }>>`SELECT page, text FROM core.passages WHERE project_id = ${projectId} ORDER BY ordinal`).map((p) => [p.page, p.text]);
}

/** A page job's end, its state and its outcome. */
async function endOf(jobId: string): Promise<[string, unknown]> {
    const [job] = await s.sql<Array<{ state: string; outcome: unknown }>>`SELECT state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    return [job!.state, job!.outcome];
}

test('@lesson the receipt\'s tickets are of their one form, a bigint from 1 by one, never cycling, logged, CACHE 1: taken by turns on two connections, each one past the one before, in the order of the calls', WAITS, async () => {
    const [form] = await s.sql`SELECT q.seqtypid::regtype::text AS type, q.seqstart::text AS start, q.seqincrement::text AS increment, q.seqmin::text AS min,
            q.seqmax::text AS max, q.seqcache::text AS cache, q.seqcycle AS cycle, c.relpersistence AS persistence
        FROM pg_catalog.pg_sequence q JOIN pg_catalog.pg_class c ON c.oid = q.seqrelid WHERE q.seqrelid = 'core.receipt_tickets'::regclass`;
    assert.deepEqual({ ...form }, { type: 'bigint', start: '1', increment: '1', min: '1', max: '9007199254740991', cache: '1', cycle: false, persistence: 'p' });
    const [one, two] = [await s.sql.reserve(), await s.sql.reserve()];
    try {
        const taken: bigint[] = [];
        for (let turn = 0; turn < 4; turn++) {
            for (const connection of [one, two]) taken.push(BigInt((await connection`SELECT pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass)::text AS t`)[0]!.t as string));
        }
        assert.ok(taken.every((t, i) => i === 0 || t > taken[i - 1]!), `each ticket past the one taken before it, whichever connection took it: ${taken.join(', ')}`);
    } finally {
        one.release();
        two.release();
    }
});

test('@lesson of two writes of one page in one version, the version\'s first stage takes the one received later, of the higher ticket, in either order of their admission', WAITS, async () => {
    for (const higherFirst of [true, false]) {
        const w = await stageWorld(s);
        const sourceDoc = `pdf_${hex(8)}`;
        const version = hex(16);
        const [low, high] = [await receiptTicketOf(s.db), await receiptTicketOf(s.db)];
        const writes = [{ ticket: high, content: 'TEST the page as it was received later.' }, { ticket: low, content: 'TEST the page as it was received first.' }];
        const received: Received[] = [];
        for (const write of higherFirst ? writes : [...writes].reverse()) {
            received.push(await receive(s, w, { content: write.content, page: { sourceDoc, number: 1, version, pages: '1' }, ticket: write.ticket }));
        }
        assert.deepEqual(received.map((r) => r.version), [1, 1], 'both pages of the version received');
        const [first] = await claimed(s, [stageJob(received[0]!, 1)]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), first!), { kind: 'committed', written: 1 });
        const passages = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE project_id = ${w.projectId}`;
        assert.deepEqual(passages.map((p) => p.text), ['TEST the page as it was received later.'], higherFirst ? 'the higher ticket admitted first' : 'the higher ticket admitted last');
    }
});

// @lesson -- a page's write older than the one its version committed, admitted after that commit, is superseded by the next version, the
// page as the newer write left it; one received later replaces it. Red where a first stage takes a page's newest held write whatever the
// write its page committed (compose, olderThanCommitted), and where a stage records no page's write (takePages).
test('@lesson a write of a page older than the write its page committed -- of that version and received before it, or of an older version whatever its ticket -- never replaces the page: the next version\'s first stage carries it and supersedes the write; one received later replaces it', WAITS, async () => {
    for (const late of ['received first', 'received last', 'of an older version'] as const) {
        const w = await stageWorld(s);
        const sourceDoc = `pdf_${hex(8)}`;
        const [one, two] = [hex(16), hex(16)];
        const [low, high, higher] = [await receiptTicketOf(s.db), await receiptTicketOf(s.db), await receiptTicketOf(s.db)];
        const page = (version: string) => ({ sourceDoc, number: 1, version, pages: '1' });
        // Version 1 of one page, its first stage committed; of an older version's case, a version 2 of it after it, committed too.
        const first = await receive(s, w, { content: 'TEST the page of version one.', page: page(one), ticket: late === 'of an older version' ? low : high });
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), (await claimed(s, [stageJob(first, 1)]))[0]!), { kind: 'committed', written: 1 });
        let leftQueued = stageJob(first, 2);
        let committed = { text: 'TEST the page of version one.', version: 1, ticket: high };
        if (late === 'of an older version') {
            const second = await receive(s, w, { content: 'TEST the page of version two.', page: page(two), ticket: high });
            const [stage] = await claimed(s, [stageJob(second, 1), leftQueued]);
            assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), stage!), { kind: 'committed', written: 1 });
            leftQueued = stageJob(second, 2);
            committed = { text: 'TEST the page of version two.', version: 2, ticket: high };
        }
        // Another write of the page of version 1, admitted only now: received before the write committed, or after it.
        const content = `TEST the page of version one, received ${late === 'received first' ? 'first' : 'last'}.`;
        const other = await receive(s, w, { content, page: page(one), ticket: late === 'received first' ? low : higher });
        // A page sent alone for page 2, received after all of them: the next version, complete at once.
        const last = await receiptTicketOf(s.db);
        const alone = await receive(s, w, { content: 'TEST page two, sent alone.', page: { sourceDoc, number: 2 }, ticket: last });
        const [next] = await claimed(s, [stageJob(alone, 1), leftQueued]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), next!), { kind: 'committed', written: 2 }, late);
        const kept = late === 'received last' ? { text: content, version: 1, ticket: higher } : committed;
        assert.deepEqual(await pagesOf(w.projectId), [[1, kept.text], [2, 'TEST page two, sent alone.']], `${late}: the pages`);
        assert.deepEqual(await committedOf(w.projectId), [[1, kept.version, kept.ticket], [2, alone.version, last]], `${late}: the write each page committed`);
        assert.deepEqual(await endOf(other.jobId), late === 'received last' ? ['succeeded', { written: 1 }] : ['succeeded', { written: 0, unchanged: 'older_version' }], late);
    }
});

// @lesson -- a page's newer write, empty, committed with its version: its older write, admitted after that commit, is superseded by the
// next version, the page left empty; the newer write with text, the same (the control). Red where a first stage compares a held write
// with the page's passages, which an empty page cuts into none of, rather than with the write the page committed.
test('@lesson a page whose newer write its version committed, empty or not, keeps it: the page\'s older write, admitted after the commit, never replaces it -- the next version supersedes the write and leaves the page as the newer write did', WAITS, async () => {
    for (const empty of [true, false]) {
        const w = await stageWorld(s);
        const sourceDoc = `pdf_${hex(8)}`;
        const version = hex(16);
        const [one, low, high] = [await receiptTicketOf(s.db), await receiptTicketOf(s.db), await receiptTicketOf(s.db)];
        const page = (number: number) => ({ sourceDoc, number, version, pages: '1-2' });
        // Version 1 of two pages, page 2's write of the higher ticket empty, or with text; its first stage committed.
        await receive(s, w, { content: 'TEST page one.', page: page(1), ticket: one });
        const newer = await receive(s, w, { content: empty ? '' : 'TEST page two as it was received later.', page: page(2), ticket: high });
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), (await claimed(s, [stageJob(newer, 1)]))[0]!), { kind: 'committed', written: empty ? 1 : 2 });
        // Page 2's write received before the newer one at the core, admitted only now: held for version 1.
        const older = await receive(s, w, { content: 'TEST page two as it was received first.', page: page(2), ticket: low });
        assert.deepEqual(await endOf(older.jobId), ['held', null]);
        // A page sent alone for page 3: version 2, its set version 1's and page 3.
        const last = await receiptTicketOf(s.db);
        const alone = await receive(s, w, { content: 'TEST page three, sent alone.', page: { sourceDoc, number: 3 }, ticket: last });
        const [next] = await claimed(s, [stageJob(alone, 1), stageJob(newer, 2)]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), next!), { kind: 'committed', written: empty ? 2 : 3 });
        const how = empty ? 'the newer write empty' : 'the newer write with text';
        assert.deepEqual(await pagesOf(w.projectId), [[1, 'TEST page one.'], ...(empty ? [] : [[2, 'TEST page two as it was received later.'] as [number, string]]),
            [3, 'TEST page three, sent alone.']], `${how}: page 2 as the newer write left it`);
        assert.deepEqual(await endOf(older.jobId), ['succeeded', { written: 0, unchanged: 'older_version' }], `${how}: the older write superseded`);
        assert.deepEqual(await committedOf(w.projectId), [[1, 1, one], [2, 1, high], [3, alone.version, last]], `${how}: the write each page committed`);
    }
});

// @lesson -- a newer version's list without a page retires it, and the retirement is a write of the page: an older version's write of it,
// admitted after, never brings it back, whether received before the page's commit or after it; a newer version's write does (the
// control). Red where a first stage records no retirement, the page then holding no passage and no write an older one is compared with.
test('@lesson a page a newer version\'s list leaves out is retired by its commit, a write of the page: an older version\'s write of it admitted after, of a lower ticket or a higher, never brings it back; a newer version\'s write of it does', WAITS, async () => {
    for (const late of ['received before the commit', 'received after it'] as const) {
        const w = await stageWorld(s);
        const sourceDoc = `pdf_${hex(8)}`;
        const [one, two, three] = [hex(16), hex(16), hex(16)];
        const ticket = () => receiptTicketOf(s.db);
        const early = await ticket();
        // Version 1, pages 1 and 2, committed; version 2, page 1 alone in its list, committed: page 2 retired.
        const v1 = await receive(s, w, { content: 'TEST page one, first.', page: { sourceDoc, number: 1, version: one, pages: '1-2' }, ticket: await ticket() });
        await receive(s, w, { content: 'TEST page two, first.', page: { sourceDoc, number: 2, version: one, pages: '1-2' }, ticket: await ticket() });
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), (await claimed(s, [stageJob(v1, 1)]))[0]!), { kind: 'committed', written: 2 });
        const narrowed = await ticket();
        const v2 = await receive(s, w, { content: 'TEST page one, second.', page: { sourceDoc, number: 1, version: two, pages: '1' }, ticket: narrowed });
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), (await claimed(s, [stageJob(v2, 1), stageJob(v1, 2)]))[0]!), { kind: 'committed', written: 1 });
        // Version 1's page 2 again, admitted only now: held for version 1.
        const older = await receive(s, w, { content: 'TEST page two, of version one again.', page: { sourceDoc, number: 2, version: one, pages: '1-2' },
            ticket: late === 'received before the commit' ? early : await ticket() });
        // Version 3 lists pages 1 and 2 and brings page 1; a page 3 sent alone closes it with what it has: version 4, of pages 1 to 3.
        const [third, closing] = [await ticket(), await ticket()];
        const v3 = await receive(s, w, { content: 'TEST page one, third.', page: { sourceDoc, number: 1, version: three, pages: '1-2' }, ticket: third });
        const alone = await receive(s, w, { content: 'TEST page three, sent alone.', page: { sourceDoc, number: 3, closes: three }, ticket: closing });
        assert.deepEqual([v3.version, alone.version], [3, 4]);
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), (await claimed(s, [stageJob(alone, 1), stageJob(v2, 2)]))[0]!), { kind: 'committed', written: 2 }, late);
        assert.deepEqual(await pagesOf(w.projectId), [[1, 'TEST page one, third.'], [3, 'TEST page three, sent alone.']], `${late}: page 2 stays retired`);
        assert.deepEqual(await endOf(older.jobId), ['succeeded', { written: 0, unchanged: 'older_version' }], `${late}: the older version's write superseded`);
        assert.deepEqual(await committedOf(w.projectId), [[1, 3, third], [2, 2, narrowed], [3, 4, closing]], `${late}: page 2's write, version 2's retirement`);
        // The control: a page 2 sent alone, a newer version's write of it, brings it back.
        const back = await receive(s, w, { content: 'TEST page two, sent alone.', page: { sourceDoc, number: 2 }, ticket: await ticket() });
        assert.deepEqual(await runStageOne(firstPorts(w, s.db, embedder()), (await claimed(s, [stageJob(back, 1), stageJob(alone, 2)]))[0]!), { kind: 'committed', written: 3 });
        assert.deepEqual(await pagesOf(w.projectId), [[1, 'TEST page one, third.'], [2, 'TEST page two, sent alone.'], [3, 'TEST page three, sent alone.']], `${late}: the control`);
    }
});
