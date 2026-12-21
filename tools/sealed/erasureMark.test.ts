// The erasure mark a page names, at the sealed door (the ingest by document's receipt): the route's first statement reads the project's mark
// (services/core/src/repositories/sealedIngestFacts.ts), the route carries it past the masker's call, and its second statement writes
// it on the page's held job (services/core/src/repositories/maskedIngest.ts), whatever an erasure moved since. Through the core's real
// boundary and the masker's real server on mTLS: the erasure's move committed on the suite's own connection once the masker has
// answered, before the route's second statement (the world's hook); the control, no erasure between. The cost: two statements and four
// round trips, the second reading the mark once, beside the claim, only to compare the page's with it -- a page masked before an
// erasure claims no identity (maskedIngest.ts, page_mark). The edge's door's sequence is services/core/src/http/receiptMark.test.ts's.
// The world is testing/world.ts. Needs a server, as the suites of services/core/src/repositories/.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PROJECT, sealedWorld } from './testing/world.ts';

const WAITS = { timeout: 60_000 };
const CONTENT = 'A TEST page that names nobody.';

// @lesson -- the receipt at the sealed door: the mark is read before the masking, in the route's first statement, and carried to the
// second; a second statement that read the project's mark itself, after the masking, would name the mark an erasure moved during it. Red
// with the second statement reading the project's mark, and red with the route carrying none (0 in its place).
test('the sealed door: the route\'s first statement reads the project\'s erasure mark, and the page masked while an erasure moved it names the mark of before; with no erasure, the same mark (the control); two statements, four round trips, the mark a column of the first', WAITS, async (t) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    await world.h.scratch.sql`UPDATE core.erasure_marks SET mark = 7 WHERE project_id = ${PROJECT}`;
    const markOf = async (jobId: string | undefined) => (await world.h.scratch.sql<Array<{ state: string; erasure_mark: string }>>`
        SELECT state, erasure_mark::text FROM core.ingest_jobs WHERE job_id = ${jobId ?? ''}`).map((row) => [row.state, row.erasure_mark])[0];
    const projectMark = async () => Number((await world.h.scratch.sql<Array<{ mark: string }>>`SELECT mark::text FROM core.erasure_marks WHERE project_id = ${PROJECT}`)[0]!.mark);
    // A first request opens the connections the pool keeps; the one after is counted on them.
    assert.equal((await world.ingest(session, CONTENT)).status, 202);
    // The erasure's first statement, committed between the masker's answer and the route's second statement.
    world.hooks.afterMask = async () => { await world.h.scratch.sql`UPDATE core.erasure_marks SET mark = mark + 1 WHERE project_id = ${PROJECT}`; };
    const relay = world.h.relay!;
    const before = relay.counts();
    world.h.log.clear();
    const erased = await world.ingest(session, CONTENT);
    const after = relay.counts();
    assert.equal(erased.status, 202, JSON.stringify(erased.body));
    assert.deepEqual([await markOf(erased.body.jobId), await projectMark()], [['refused', '7'], 8],
        'the mark the first statement read, the erasure\'s move after it unseen: the page refused at its receipt');
    const sent = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
    assert.deepEqual({ statements: sent.length, roundTrips: after.roundTrips - before.roundTrips, connections: after.connections - before.connections },
        { statements: 2, roundTrips: 4, connections: 0 }, sent.join('\n---\n'));
    assert.match(sent[0]!, /\(SELECT m\.mark FROM core\.erasure_marks m WHERE m\.project_id = \$\d+::pg_catalog\.text\)/, 'the mark a column of the first statement');
    assert.doesNotMatch(sent[0]!, /COALESCE\(\(SELECT m\.mark/i, 'no row is no mark: never 0');
    assert.equal(sent[1]!.match(/core\.erasure_marks/g)?.length, 1, 'the second reads the project\'s mark once');
    assert.match(sent[1]!, /page_mark AS \(\s*SELECT \$\d+::pg_catalog\.int8 = h\.mark AS fresh\s+FROM \(SELECT \(SELECT m\.mark FROM core\.erasure_marks AS m WHERE m\.project_id = \$\d+::pg_catalog\.text FOR SHARE\)::pg_catalog\.int8 AS mark FROM epoch_ok\) AS h WHERE h\.mark IS NOT NULL\s*\)/,
        'the second holds it, to compare the page\'s with it, never to name the page\'s: the page names the first\'s');
    // The control: no erasure between, the mark as the project holds it.
    world.hooks.afterMask = undefined;
    const quiet = await world.ingest(session, CONTENT);
    assert.equal(quiet.status, 202, JSON.stringify(quiet.body));
    assert.deepEqual([await markOf(quiet.body.jobId), await projectMark()], [['held', '8'], 8]);
});

// @lesson -- the project's row of its mark taken away by hand, a broken database: the sealed door's first statement reads none, and the
// route answers 500, no_erasure_mark, before the masker is asked; nothing written. Red with the 0 back where the route reads the mark:
// the masker asked, and the second statement refusing in its place.
test('the sealed door, the project\'s row of its mark taken away: 500 no_erasure_mark, the masker not asked, nothing written', WAITS, async (t) => {
    const world = await sealedWorld(t);
    const session = await world.signIn();
    await world.h.scratch.sql`DELETE FROM core.erasure_marks WHERE project_id = ${PROJECT}`;
    const asked = world.calls.mask;
    const answer = await world.ingest(session, CONTENT);
    assert.deepEqual([answer.status, answer.outcome, world.calls.mask - asked], [500, { failure: 'no_erasure_mark' }, 0], JSON.stringify(answer.body));
    assert.equal((await world.h.scratch.sql`SELECT 1 FROM core.ingest_jobs WHERE project_id = ${PROJECT}`).length, 0, 'nothing written');
});
