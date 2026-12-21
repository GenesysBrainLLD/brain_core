// The erasure mark a page names, at the edge's door (the ingest by document's receipt): the edge's admission, the one statement before
// the masking, reads the project's erasure mark beside the credential (repositories/edgeAdmission.ts), its ticket carries it
// (admissionTicket.ts, `em`), and the enqueue on that ticket writes it on the page's held job (repositories/maskedIngest.ts), whatever an
// erasure moved since. On the core's internal listener as the masker calls it, its service identity on the channel, each step of the
// sequence its own request on its own connection: the admission, an erasure's move of the mark committed, the enqueue. The control: no
// erasure between, the same mark. And the cost: the admission one statement and two round trips, the mark a column of it; the enqueue one
// statement and two round trips, reading the project's mark only to compare the page's with it (page_mark), never to name the page's.
//
// The sealed door's sequence is tools/sealed/erasureMark.test.ts's. Needs a server, as the other suites here.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { ADMISSION_TICKET_HEADER, SERVICE_IDENTITY, inClientForm } from '../../../../packages/masker-wire/src/index.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { insertEdgeChild } from '../repositories/testing/edgeCredentials.ts';
import { sealedFor } from '../repositories/testing/maskedJob.ts';
import { verifyTicket } from './admissionTicket.ts';
import { rows, startHarness, type Harness } from './testing/harness.ts';

const WAITS = { timeout: 60_000 };
const digest = (text: string): string => createHash('sha256').update(text).digest('hex');

/** A member of the project's Space, signed in, and a child of its session for the REST edge: what the edge admits an ingest with. */
async function memberWithChild(h: Harness, project: string, subject: string): Promise<string> {
    const w = rows(h);
    await w.project(project, 'TEST-owner');
    await w.space(project, 'default');
    await w.member(project, 'default', subject);
    const { bearer: mother } = await h.signIn(subject);
    const [row] = await h.scratch.sql`SELECT session_id FROM core.authentication_sessions WHERE token_hash = ${bearerSecretHash(mother)}`;
    const child = `gbe_TEST${randomBytes(30).toString('base64url').slice(0, 39)}`;
    await insertEdgeChild(h.database.db, row.session_id, {
        tokenHash: bearerSecretHash(child), subject, createdAt: new Date(h.clock.now()), expiresAt: new Date(h.clock.now() + 900_000),
    });
    return child;
}

/** The edge's admission of an ingest under `key`, as the masker asks it. */
const admit = (h: Harness, project: string, child: string, key: string) => h.request('POST', '/v1/edge/admission', {
    service: SERVICE_IDENTITY.masker,
    body: { credentialDigest: digest(child), audience: 'edge-rest', projectId: project, spaceId: 'default', operation: 'ingest', idempotencyKeyDigest: digest(key) },
});

/** The enqueue on the admission's ticket, as the masker sends it once it has masked: a page of a version sent whole. */
const enqueue = (h: Harness, project: string, ticket: string) => h.request('POST', '/v1/ingest', {
    service: SERVICE_IDENTITY.masker,
    headers: { [ADMISSION_TICKET_HEADER]: ticket, 'x-memory-project-id': project, 'x-memory-cluster-id': 'default' },
    body: {
        source: { type: 'text', content: 'TEST content', memoryId: inClientForm(randomBytes(16).toString('hex')), entityAnchors: [], epoch: 0 },
        metadata: { sourceDoc: 'pdf_00000000000000e1', pageNumber: '1', docType: 'pdf', pages: '1-2', version: 'e'.repeat(32) },
        sealed: sealedFor([]),
    },
});

/** The statements the server logged, the driver's own read of the array types aside. */
const statements = (h: Harness) => h.log.statements().map((text) => text.trim()).filter((text) => !/pg_catalog\.pg_type/.test(text));

/** The admission, then the erasure's move of the mark if `erased`, then the enqueue: what the page's job names and its state, and the project's mark at the end. */
async function sequence(t: TestContext, h: Harness, label: string, erased: boolean): Promise<{ readonly ticketMark: number; readonly pageMark: string; readonly projectMark: number; readonly state: string }> {
    const project = `TEST-mark-${label}`;
    const child = await memberWithChild(h, project, `TEST-member-${label}`);
    await h.scratch.sql`UPDATE core.erasure_marks SET mark = 7 WHERE project_id = ${project}`;
    const key = `TEST-mark-key-${label}-${randomBytes(4).toString('hex')}`;
    const admitted = await admit(h, project, child, key);
    assert.equal(admitted.status, 200, JSON.stringify(admitted.body));
    const ticket = (admitted.body as { ticket: string }).ticket;
    const verified = verifyTicket(h.ticketKey, ticket, h.clock.now());
    assert.ok(verified.ok);
    // An erasure of a person in the project, between the admission and the enqueue: its first statement moves the mark, committed.
    if (erased) await h.scratch.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${project}`;
    const enqueued = await enqueue(h, project, ticket);
    assert.equal(enqueued.status, 202, JSON.stringify(enqueued.body));
    const [job] = await h.scratch.sql<Array<{ state: string; erasure_mark: string }>>`SELECT state, erasure_mark::text FROM core.ingest_jobs
        WHERE job_id = ${(enqueued.body as { jobId: string }).jobId}`;
    assert.ok(job !== undefined, t.name);
    const [{ mark }] = await h.scratch.sql<Array<{ mark: string }>>`SELECT mark::text FROM core.erasure_marks WHERE project_id = ${project}`;
    return { ticketMark: verified.ticket.em, pageMark: job.erasure_mark, projectMark: Number(mark), state: job.state };
}

// @lesson -- for the receipt at the edge's door, the mark is read before the masking, in the admission, and carried; an enqueue that
// read the project's mark itself, after the masking, would name the mark an erasure moved since. Red with the enqueue reading the
// project's mark, and red with the ticket's mark left uncarried (0 in its place).
test('the edge\'s door: the admission reads the project\'s erasure mark, its ticket carries it, and the page enqueued after an erasure names the mark of before; with no erasure between, the same mark (the control)', WAITS, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    assert.deepEqual(await sequence(t, h, 'erased', true), { ticketMark: 7, pageMark: '7', projectMark: 8, state: 'refused' },
        'the mark the admission read, the erasure\'s move after it unseen: the page refused at its receipt');
    assert.deepEqual(await sequence(t, h, 'quiet', false), { ticketMark: 7, pageMark: '7', projectMark: 7, state: 'held' });
});

// @lesson -- the same, its cost, no statement more on either path: the admission one statement and two round trips, the mark a column
// of it; the enqueue one statement and two round trips, the project's mark read in it once, beside the claim, only to compare the page's
// with it -- a page masked before an erasure claims no identity (maskedIngest.ts, page_mark) --, never to name the page's, which is the
// ticket's. Red with the mark read by a statement of its own.
test('the edge\'s door, its cost: the admission one statement and two round trips, the mark a column of it, under no lock; the enqueue one statement and two round trips, the project\'s mark read in it only to compare the page\'s', WAITS, async (t) => {
    const h = await startHarness({ relay: { holding: 'cancel' } });
    t.after(() => h.close());
    const project = 'TEST-mark-cost';
    const child = await memberWithChild(h, project, 'TEST-member-cost');
    // A first request of each opens the connections the pool keeps; the ones after are counted on them.
    const warm = `TEST-mark-warm-${randomBytes(4).toString('hex')}`;
    assert.equal((await enqueue(h, project, ((await admit(h, project, child, warm)).body as { ticket: string }).ticket)).status, 202);
    const key = `TEST-mark-cost-${randomBytes(4).toString('hex')}`;
    h.log.clear();
    const before = h.relay!.counts();
    const admitted = await admit(h, project, child, key);
    const admission = h.relay!.counts();
    assert.equal(admitted.status, 200, JSON.stringify(admitted.body));
    const [read = ''] = statements(h);
    assert.deepEqual([statements(h).length, admission.roundTrips - before.roundTrips, admission.connections - before.connections], [1, 2, 0], statements(h).join('\n---\n'));
    assert.match(read, /\(SELECT m\.mark FROM core\.erasure_marks m WHERE m\.project_id = "[a-z_]+"\."project_id"::pg_catalog\.text\)/,
        'the mark a column of the admission\'s statement, by the joined project\'s id');
    assert.doesNotMatch(read, /COALESCE\(\(SELECT m\.mark/i, 'no row is no mark: never 0');
    h.log.clear();
    const enqueued = await enqueue(h, project, (admitted.body as { ticket: string }).ticket);
    const after = h.relay!.counts();
    assert.equal(enqueued.status, 202, JSON.stringify(enqueued.body));
    assert.deepEqual([statements(h).length, after.roundTrips - admission.roundTrips, after.connections - admission.connections], [1, 2, 0], statements(h).join('\n---\n'));
    assert.equal(statements(h)[0]!.match(/core\.erasure_marks/g)?.length, 1, 'the enqueue reads the project\'s mark once');
    assert.match(statements(h)[0]!, /page_mark AS \(\s*SELECT \$\d+::pg_catalog\.int8 = h\.mark AS fresh\s+FROM \(SELECT \(SELECT m\.mark FROM core\.erasure_marks AS m WHERE m\.project_id = \$\d+::pg_catalog\.text FOR SHARE\)::pg_catalog\.int8 AS mark FROM epoch_ok\) AS h WHERE h\.mark IS NOT NULL\s*\)/,
        'the enqueue holds it, to compare the page\'s with it, never to name the page\'s: the page names the ticket\'s');
});

// @lesson -- the project's row of its mark taken away by hand, a broken database: the edge's admission reads none and answers 500,
// no_erasure_mark, minting no ticket, so that no page is masked or written under a mark it never read. Red with the 0 back where the
// route reads the mark: a ticket minted on 0.
test('the edge\'s door, the project\'s row of its mark taken away: the admission answers 500 no_erasure_mark and mints no ticket', WAITS, async (t) => {
    const h = await startHarness();
    t.after(() => h.close());
    const project = 'TEST-mark-missing';
    const child = await memberWithChild(h, project, 'TEST-member-missing');
    await h.scratch.sql`DELETE FROM core.erasure_marks WHERE project_id = ${project}`;
    const admitted = await admit(h, project, child, `TEST-mark-missing-${randomBytes(4).toString('hex')}`);
    assert.deepEqual([admitted.status, 'ticket' in (admitted.body as object), h.answered.at(-1)?.outcome], [500, false, { failure: 'no_erasure_mark' }],
        JSON.stringify(admitted.body));
    assert.equal((await h.scratch.sql`SELECT 1 FROM core.ingest_jobs WHERE project_id = ${project}`).length, 0, 'nothing written');
});
