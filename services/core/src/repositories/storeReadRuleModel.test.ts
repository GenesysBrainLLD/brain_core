// What a read of the records for a model tells beside them, held to the kernel's decideMemoryRead for every reader in every scope, on the rows
// of storeReadRuleRows.test.ts, whose statements follow one another here: the rows a client reads, each standing the same, and each value that
// no longer holds told off statements its reader may read, and off no other. A suite of its own for how long the readers and the scopes take.
// Needs a server.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideMemoryRead } from '../../../../packages/kernel-authorization/src/index.ts';
import { readCountedRecords, type StoreRead } from './storeReads.ts';
import { READERS, SCOPES } from './testing/readRuleCrossing.ts';
import { all, allPages, answered, FACTS, recordKey, s, settled } from './storeReadRuleRows.test.ts';

test('a page of records read for a model holds to decideMemoryRead for every reader in every scope: a client\'s rows, each standing the same, and what is told of a value that no longer holds, of statements its reader may read alone', async () => {
    // One unit whose later statement closes an earlier: each writer's documents of a day each in a Space, each its own outcome, a fifth of
    // them an end, the last with them, so that whoever reads two of a writer's reads one another closed.
    await s.sql`UPDATE core.record_types SET succession = 'state', unit_key = '["name"]', period = NULL`;
    await s.sql`
        UPDATE core.documents AS d SET issued = DATE '2024-01-01' + n.nth::int
        FROM (SELECT project_id, document_id, row_number() OVER (PARTITION BY project_id, cluster_id, owner_kind, owner_id ORDER BY document_id) AS nth FROM core.documents) AS n
        WHERE n.project_id = d.project_id AND n.document_id = d.document_id`;
    await s.sql`
        UPDATE core.memories AS m SET event_period = NULL, event_period_label = NULL, extracted_fields = jsonb_build_object('outcome', m.document_id),
            asserts = CASE WHEN e.ends THEN 'ends' ELSE 'states' END, mark_fields = CASE WHEN e.ends THEN '{}'::jsonb END
        FROM core.documents AS d CROSS JOIN LATERAL (SELECT (d.issued - DATE '2024-01-01') % 5 = 0 AS ends) AS e
        WHERE d.project_id = m.project_id AND d.document_id = m.document_id`;
    await settled();
    const [crossed, replaced, ended] = [new Set<string>(), new Set<string>(), new Set<string>()];
    for (const [readerName, reader] of READERS) for (const scope of SCOPES) {
        const read: StoreRead = { reader, scope };
        const at = `${readerName} in ${JSON.stringify(scope)}`;
        const allowed = new Set([...FACTS.records].filter(([, row]) => decideMemoryRead(row, reader, scope).readable).map(([key]) => key));
        if (allowed.size > 0) crossed.add(at);
        const page = (moved: { readonly moved?: true }) => allPages((after) => readCountedRecords(s.db, { ...read, typeName: 'event', standingsAt: '2026-11-19', ...moved, take: all(after) }));
        const [client, model] = [await answered(`a client's: ${at}`, () => page({})), await answered(`a model's: ${at}`, () => page({ moved: true }))];
        assert.deepEqual(new Set(model.map(recordKey)), allowed, at);
        assert.deepEqual(model.map((row) => [recordKey(row), row.standing]), client.map((row) => [recordKey(row), row.standing]), at);
        for (const row of model) for (const { now, rests } of row.moved) {
            const told = [...now, ...rests];
            assert.ok(told.length > 0 && told.every((from) => from.record !== null && allowed.has(recordKey({ ...from, memoryId: from.record }))), `${at}: ${recordKey(row)}`);
            (now.length > 0 ? replaced : ended).add(at);
        }
    }
    assert.ok(crossed.size > 5 && replaced.size > 5 && ended.size > 5, `not vacuous: ${crossed.size} read records, ${replaced.size} a value another replaced, ${ended.size} one that ended`);
});
