// The handoff on a declared type, end to end: an administrator declares a survey's item with a common order
// through declareType, and a note of the same fields without one; one agent writes its items as typed records, open, another closes one,
// each a typed write as the clients send it, said by default and dated by its receipt; a reader asks the records tool for what is still
// open, current first, to complete. Of the type with the common order a close of a later day holds and the item is never handed back; of
// the other it stands beside the item as a challenge. A close of the same day stands beside it either way: the read's grain is the day. A
// close that names the version it closes, by a writer with the mandate, follows it whatever the days; without the mandate, a challenge.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateReplyKey, envelopeProof, openReply } from '../../packages/client/src/index.ts';
import { toolOperationId, type OpenedToolName } from '../../packages/masker-wire/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { PROJECT, SPACE, sealedWorld, toolTarget, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 90_000 };

const ITEM_FIELDS = [
    { name: 'berth', type: 'string', description: 'The berth surveyed.', required: true },
    { name: 'status', type: 'string', description: 'open or closed.', required: true },
    { name: 'finding', type: 'string', description: 'What was found.', required: false },
];

/** A type declared through the route by the project's owner, with its common order or without: its id. */
async function declare(world: SealedWorld, name: string, commonOrder: boolean): Promise<string> {
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const reply = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name, description: 'An item of a survey and whether it is still open.', fields: ITEM_FIELDS, unitKey: ['berth'], subject: [['berth']], succession: 'state', commonOrder,
    });
    assert.equal(reply.status, 201, reply.text);
    return (JSON.parse(reply.text) as { typeId: string }).typeId;
}

/** An agent: an app of its own and a key of it in the world's Space, its writes published there. */
async function agent(world: SealedWorld) {
    const appId = await world.newApp();
    const { bearer, key } = await world.issueKey({ appId });
    return { bearer, key };
}

/** The records tool asked by the world's member, sealed: the reply's rows, each its unit's key words and front. */
async function records(world: SealedWorld, call: Readonly<Record<string, unknown>>) {
    const session = await world.signIn();
    const tool: OpenedToolName = 'records';
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(session.bearer, { spaces: [SPACE], ...call }, { operation: tool, idempotencyKey: undefined, replyKey: replyKey.publicJwk });
    const target = toolTarget(tool);
    const proof = await envelopeProof(session.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: session.bearer, envelope, proof, target, idempotencyKey: null });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const reply = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId(tool), proof });
    assert.ok(reply.ok, JSON.stringify(reply));
    return (JSON.parse(new TextDecoder().decode(reply.plaintext)) as { data: { rows: Array<Record<string, unknown>>; complete: boolean } }).data;
}

/** Each row's berth and the values standing for its status: its front's, and those beside it as challenges. */
const handed = (rows: ReadonlyArray<Record<string, unknown>>) => rows.map((row) => {
    const text = JSON.stringify(row);
    const berth = /Berth [0-9]/u.exec(text)?.[0] ?? '?';
    return [berth, ['open', 'closed'].filter((value) => text.includes(`"${value}"`))];
}).sort();

/** 23:00 UTC of the database's day before, in milliseconds: an instant where a zone of 14 hours east already reads the next day. */
async function lateYesterday(world: SealedWorld): Promise<number> {
    const [{ at }] = await world.h.scratch.sql<Array<{ at: Date }>>`SELECT (pg_catalog.date_trunc('day', now() AT TIME ZONE 'UTC') - interval '1 hour') AT TIME ZONE 'UTC' AS at`;
    return at.getTime();
}

/** The first stages of the versions of `documentIds`, still queued, received at `at`: the instant each version's day is read from. */
async function receivedAt(world: SealedWorld, documentIds: readonly string[], at: number): Promise<void> {
    const moved = await world.h.scratch.sql`UPDATE core.ingest_jobs SET enqueued_at = ${new Date(at)} WHERE kind = 'stage' AND stage = 1 AND state = 'queued'
        AND document_id = ANY(${documentIds as string[]})`;
    assert.equal(moved.count, documentIds.length, 'each first stage queued, its receipt set before it runs');
}

/** The zone in whole minutes whose local time is about noon at the database's clock, which a receipt's day is read by: two writes a minute apart in it fall on one day. */
async function noonZone(world: SealedWorld): Promise<number> {
    const [{ minute }] = await world.h.scratch.sql<Array<{ minute: number }>>`SELECT (EXTRACT(HOUR FROM now() AT TIME ZONE 'UTC') * 60 + EXTRACT(MINUTE FROM now() AT TIME ZONE 'UTC'))::int AS minute`;
    return Math.max(-720, Math.min(840, 720 - minute));
}

async function handoffOf(t: TestContext, commonOrder: boolean, sameDay = false) {
    const world = await sealedWorld(t);
    const typeId = await declare(world, commonOrder ? 'survey_item' : 'survey_note', commonOrder);
    const tallow = await agent(world);
    const quill = await agent(world);
    const type = { id: typeId, version: 1 };
    // Each agent states its items' state as it finds it: a typed write with no source given, said by default, which attests its day.
    const zones = sameDay ? [await noonZone(world), await noonZone(world)] : [-720, 840];
    const opened = await world.ingest(tallow, '', {
        publishToSpace: true, zone: zones[0], typed: { type, records: [{ berth: 'Berth 1', status: 'open' }, { berth: 'Berth 2', status: 'closed', finding: 'too shallow' }, { berth: 'Berth 3', status: 'open' }] },
    });
    assert.equal(opened.status, 202, JSON.stringify(opened.body));
    const worker = await world.worker(t);
    // A still world before the close it writes later: the first write's stages ended, none due, the runners at rest.
    await worker.settled();
    await worker.atRest();
    world.h.clock.advance(60_000);
    // The close written later: a day of its own, its speaker's zone a day ahead of the first's, or the same day.
    const closed = await world.ingest(quill, '', { publishToSpace: true, zone: zones[1], typed: { type, records: [{ berth: 'Berth 3', status: 'closed', finding: 'silted' }] } });
    assert.equal(closed.status, 202, JSON.stringify(closed.body));
    await worker.ended(6);
    assert.deepEqual(worker.prompts, [], 'no model called by any stage');
    // A typed write is dated by its receipt on the server's clock, said: the reader reads at a day past both.
    const days = await world.h.scratch.sql<Array<{ day: Date; source: string; stated: boolean }>>`SELECT stated_day AS day, source, day_stated AS stated
        FROM core.documents ORDER BY stated_day`;
    assert.deepEqual(days.map((d) => [d.source, d.stated]), [['said', true], ['said', true]], 'each write said by default, its day stated');
    assert.equal(days[0]!.day.getTime() === days[1]!.day.getTime(), sameDay, 'the two writes\' days');
    world.h.clock.advance(days[1]!.day.getTime() + 86_400_000 - world.h.clock.now());
    return { world, name: commonOrder ? 'survey_item' : 'survey_note' };
}

// @lesson -- red with a typed write's source left a document's by default (services/core/src/http/ingestWrite.ts, writingOf): the close, written
// as the clients write it, stated no day, and closed nothing.
test('@lesson the handoff on a declared type with a common order: the items still open, current first, to complete -- the item another agent closed on a later day never handed back', WAITS, async (t) => {
    const { world, name } = await handoffOf(t, true);
    const read = await records(world, { type: name, where: { field: { status: 'open' } } });
    assert.equal(read.complete, true);
    assert.deepEqual(handed(read.rows), [['Berth 1', ['open']]], JSON.stringify(read.rows));
});

test('@lesson the same close on a declared type with no common order: another agent\'s close a challenge beside the item, handed back with both values', WAITS, async (t) => {
    const { world, name } = await handoffOf(t, false);
    const read = await records(world, { type: name, where: { field: { status: 'open' } } });
    assert.equal(read.complete, true);
    assert.deepEqual(handed(read.rows), [['Berth 1', ['open']], ['Berth 3', ['open', 'closed']]], JSON.stringify(read.rows));
});

// A declared grain, not a lesson of a change: the read orders statements by their days (services/core/db/unit_front.sql), so that a close
// written on the item's own day proves nothing of which came last, under a common order too.
test('the same close on the item\'s own day, under a common order: it stands beside the item, which is handed back with both values', WAITS, async (t) => {
    const { world, name } = await handoffOf(t, true, true);
    const read = await records(world, { type: name, where: { field: { status: 'open' } } });
    assert.equal(read.complete, true);
    assert.deepEqual(handed(read.rows), [['Berth 1', ['open']], ['Berth 3', ['open', 'closed']]], JSON.stringify(read.rows));
});

/**
 * An agent's items each a write of its own, in its speaker's zone, then a close of the third naming the version it closes, by `closer` in its
 * zone: another agent whose key reads the Space, or the project's owner, who administers it. The reader reads a day past every write.
 */
async function closedByVersion(t: TestContext, commonOrder: boolean, closer: 'agent' | 'owner', zones: readonly [number, number] | 'noon' | 'tomorrow', readNow = false) {
    const world = await sealedWorld(t);
    const name = commonOrder ? 'survey_item' : 'survey_note';
    const type = { id: await declare(world, name, commonOrder), version: 1 };
    const tallow = await agent(world);
    const [first, second] = zones === 'noon' ? [await noonZone(world), await noonZone(world)] : zones === 'tomorrow' ? [0, 840] : zones;
    // Where the close is written where its zone already reads tomorrow, the receipts are the suite's, set before their stages run: the items at
    // 22:00 UTC of the database's day before, the close at 23:00, 14 hours east.
    const late = zones === 'tomorrow' ? await lateYesterday(world) : null;
    let worker = late === null ? await world.worker(t) : null;
    const documents: string[] = [];
    for (const [i, [berth, status]] of ([['Berth 1', 'open'], ['Berth 2', 'closed'], ['Berth 3', 'open']] as const).entries()) {
        const opened = await world.ingest(tallow, '', { publishToSpace: true, zone: first, typed: { type, records: [{ berth, status }] } });
        assert.equal(opened.status, 202, JSON.stringify(opened.body));
        documents.push((opened.body as { documentId: string }).documentId);
        if (worker !== null) {
            await worker.settled();
            await worker.atRest();
        }
    }
    if (late !== null) {
        await receivedAt(world, documents, late - 3_600_000);
        const items = await world.worker(t);
        await items.settled();
        await items.atRest();
        await items.close();
    }
    world.h.clock.advance(60_000);
    const by = closer === 'owner' ? await world.signIn('owner') : await world.issueKey({ appId: await world.newApp(), readSpaceIds: [SPACE] });
    const closed = await world.ingest(by, '', { publishToSpace: true, zone: second, replaces: { document: documents[2], version: 1, because: 'changed' },
        typed: { type, records: [{ berth: 'Berth 3', status: 'closed', finding: 'silted' }] } });
    assert.deepEqual([closed.status, (closed.body as { replacement?: string }).replacement], [202, 'bound'], JSON.stringify(closed.body));
    if (late !== null) {
        await receivedAt(world, [(closed.body as { documentId: string }).documentId], late);
        worker = await world.worker(t);
        await worker.ended(3);
    } else await worker!.ended(12);
    const days = (await world.h.scratch.sql<Array<{ day: Date }>>`SELECT stated_day AS day FROM core.documents ORDER BY created_at`).map((d) => d.day.getTime());
    // Read a day past every write, or at once: the reader's day the close's receipt's own, in UTC.
    const [{ at }] = await world.h.scratch.sql<Array<{ at: Date }>>`SELECT now() AS at`;
    world.h.clock.advance((!readNow ? Math.max(...days) + 86_400_000 : late !== null ? late + 30_000 : at.getTime()) - world.h.clock.now());
    return { world, name, days };
}

// @lesson -- red with a close that names the version it closes ordered by its day (services/core/db/unit_front.sql, a replacement with its
// mandate), or one by another writer refused its version (the route's replaces, read under the writer's rule): on the item's own day, or a
// day before it in another zone, the closed item is handed back to the next agent beside its close.
for (const when of ['the item\'s own day', 'a day before it, in another zone'] as const) test(`@lesson a handoff within a day: a close naming the version it closes on ${when}, by a writer with the mandate -- the type's common order, the project's administrator --, follows it and the item is never handed back; by one without it, a challenge beside the item`, WAITS, async (t) => {
    for (const [commonOrder, closer, back] of [[true, 'agent', false], [false, 'owner', false], [false, 'agent', true]] as const) {
        const { world, name, days } = await closedByVersion(t, commonOrder, closer, when === 'the item\'s own day' ? 'noon' : [840, -720]);
        assert.equal(days[3]! < days[2]!, when !== 'the item\'s own day', `the close's day ${when === 'the item\'s own day' ? 'the item\'s' : 'before the item\'s'}`);
        const read = await records(world, { type: name, where: { field: { status: 'open' } } });
        assert.equal(read.complete, true);
        assert.deepEqual(handed(read.rows), back ? [['Berth 1', ['open']], ['Berth 3', ['open', 'closed']]] : [['Berth 1', ['open']]],
            `${closer}, common order ${commonOrder}: ${JSON.stringify(read.rows)}`);
    }
});

// @lesson -- red with a replacement dated by its stated day alone (services/core/src/repositories/storeReads.ts, replacementsOf's day): a close
// written where its zone already reads tomorrow -- received at 23:00 UTC, 14 hours east -- takes the item past from that day, and the next agent
// asking at once is handed the item just closed.
test('@lesson a close naming the version it closes, written where its zone already reads tomorrow, holds at once: the next agent asking at that instant is never handed the item just closed', WAITS, async (t) => {
    const { world, name, days } = await closedByVersion(t, true, 'agent', 'tomorrow', true);
    assert.ok(days[3]! > days[2]!, 'the control: the close stated on the next day');
    const read = await records(world, { type: name, where: { field: { status: 'open' } } });
    assert.deepEqual(handed(read.rows), [['Berth 1', ['open']]], JSON.stringify(read.rows));
});
