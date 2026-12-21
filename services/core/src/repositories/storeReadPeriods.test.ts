// The periods the store reads filter by (storeReads.ts), each read with the caller's today: a stored period with no last day holds to
// that day and never past it, one that starts after it holds no day, one with no first day stays open before; a period stated of none
// is unknown, and a closed one is read as written. Five records of no document of one invented Space, an event period and a
// role's each, read by a member through the reads of records, their counts and a graph's traversal. Needs a server.
//
// @lesson -- a stored period with no last day is read up to the caller's today: a role written [2019-01-01,), read on a today of 2026,
// meets no day of 2099.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spacePublicationOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { recordTypes } from '../schema/index.ts';
import { InvalidCandidateQuery } from './statementFailures.ts';
import { readCountedRecords, readTraversal, type Period, type StoreRead } from './storeReads.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { recordOnDocument } from '../../../../tools/tests/testing/recordDocument.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-periods';
const SPACE = 'space-periods';
const WRITER = 'wren';
const read: StoreRead = { reader: { kind: 'subject', subject: 'quill' } satisfies MemoryReader, scope: { projectId: PROJECT, clusterIds: [SPACE] } };
const KEEPER = `[PERSON_${'a'.repeat(16)}]`;
const TODAY = '2026-11-19';

/** Each record's event period and its keeper's role period, as Postgres reads a range's text; NULL where none is stated. */
const RECORDS = {
    open: '[2019-01-01,)',
    later: '[2030-01-01,)',
    since: '(,2020-12-31]',
    closed: '[2018-01-01,2018-12-31]',
    none: null,
} as const;
const idOf = (name: keyof typeof RECORDS) => (Object.keys(RECORDS).indexOf(name) + 1).toString(16).padStart(32, '0');
/** The write the records name (memories_tier3_ns_fk). */
const WRITE = 'f'.repeat(16);
const named = (ids: readonly string[]) => ids.map((id) => Object.keys(RECORDS)[Number.parseInt(id, 16) - 1]).sort();

before(async () => {
    s = await createScratchDatabase();
    for (const user of [WRITER, 'quill']) await s.sql`INSERT INTO core.users (subject) VALUES (${user})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${WRITER}, 'Periods')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'A Space')`;
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: PROJECT })));
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                VALUES (${PROJECT}, ${WRITE}, 'family', ${SPACE}, ${'f'.repeat(32)}, 'TEST')`;
    for (const [name, period] of Object.entries(RECORDS)) {
        const memoryId = idOf(name as keyof typeof RECORDS);
        const publication = spacePublicationOf({ projectId: PROJECT, clusterId: SPACE, ownerId: WRITER, memoryId, sourceDigest: 'c'.repeat(64) });
        // Each record on a document of its own, as a typed record rides on its document (memories_type_version_chk).
        await recordOnDocument(s.sql, { project_id: PROJECT, cluster_id: SPACE, memory_id: memoryId, owner_kind: 'subject', owner_id: WRITER,
            memory_type: 'event', type_version: 1, content: `The keeper's ${name} record.`, extracted_fields: s.sql.json({ name }),
            space_publication: s.sql.json(publication as never), tags: [KEEPER], entity_anchors: [KEEPER], event_period: period,
            event_period_label: period === null ? null : `the ${name} period`, tier3_ns: WRITE }, {
            beside: async (tx) => { await tx`INSERT INTO core.record_participants ${tx({ project_id: PROJECT, cluster_id: SPACE, memory_id: memoryId, ordinal: 1, participant: KEEPER,
                role: 'keeper', role_period: period, role_period_label: period === null ? null : `the ${name} role` })}`; },
        });
    }
});
after(async () => { await s?.drop(); });

const day = (from: string, to = from): Period => ({ from, to });
/** What each filter keeps of the five, and what it counts unknown: the event's, then the role's, then a graph's traversal from the keeper. */
async function kept(asked: Period, today: string) {
    const event = { ...read, typeName: 'event', eventIn: asked, today };
    const role = { ...read, typeName: 'event', participant: KEEPER, roleIn: asked, today };
    const step = { ...read, start: KEEPER, depth: 1, at: asked, today, cap: 60, participants: 12 };
    const [byEvent, byRole, stepped] = [await readCountedRecords(s.db, event), await readCountedRecords(s.db, role), await readTraversal(s.db, step)];
    return {
        event: named(byEvent.rows.map((r) => r.memoryId)), eventUnknown: byEvent.counts.unknownEvent,
        role: named(byRole.rows.map((r) => r.memoryId)), roleUnknown: byRole.counts.unknownRole,
        step: named(stepped.rows.map((r) => r.memoryId)), stepUnknown: stepped.counts.undated,
    };
}
const each = (names: readonly string[], unknown: number) => ({ event: names, eventUnknown: unknown, role: names, roleUnknown: unknown, step: names, stepUnknown: unknown });

test('@lesson a period with no last day holds to the caller\'s today and never past it, in every filter of a period: an event\'s, a role\'s, a traversal\'s', async () => {
    assert.deepEqual(await kept(day(TODAY), TODAY), each(['open'], 1), 'today itself');
    assert.deepEqual(await kept(day('2026-11-20', '2099-12-31'), TODAY), each([], 1), 'after today: none, the unknown one unknown as before');
    assert.deepEqual(await kept(day('2026-11-20', '2099-12-31'), '2099-01-01'), each(['later', 'open'], 1), 'a later today reaches further');
});

test('@lesson a period that starts after the caller\'s today holds no day yet; one with no first day stays open before; a closed one as written', async () => {
    assert.deepEqual(await kept(day('2030-06-01'), TODAY), each([], 1), 'from 2030, read on a today of 2026: none');
    assert.deepEqual(await kept(day('2030-06-01'), '2031-01-01'), each(['later', 'open'], 1), 'read on a today of 2031: both open ones');
    assert.deepEqual(await kept(day('1900-01-01'), TODAY), each(['since'], 1), 'no first day: open before its last');
    assert.deepEqual(await kept(day('2018-06-01'), TODAY), each(['closed', 'since'], 1), 'a closed period read as written');
    assert.deepEqual(named((await readCountedRecords(s.db, { ...read, typeName: 'event', eventIn: day('2026-11-20', '2099-12-31'), today: TODAY })).rows.map((r) => r.memoryId)), []);
});

test('@lesson a read of a period names the caller\'s today, a day: one that names none, or another text, is refused before any statement', async () => {
    for (const today of [undefined, '19 November 2026', '']) {
        const asked = { ...read, typeName: 'event', eventIn: day(TODAY), ...(today === undefined ? {} : { today }) };
        await assert.rejects(readCountedRecords(s.db, asked), InvalidCandidateQuery, `records, today ${String(today)}`);
        await assert.rejects(readCountedRecords(s.db, { ...asked, eventIn: undefined, roleIn: day(TODAY) }), InvalidCandidateQuery, `a role's period, today ${String(today)}`);
        await assert.rejects(readTraversal(s.db, { ...read, start: KEEPER, depth: 1, at: day(TODAY), ...(today === undefined ? {} : { today }), cap: 60, participants: 12 }),
            InvalidCandidateQuery);
    }
    // No period asked, no today needed.
    assert.equal((await readCountedRecords(s.db, { ...read, typeName: 'event' })).counts.matching, 5);
});
