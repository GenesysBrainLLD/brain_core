// A graph's traversal (storeReads.ts, readTraversal) on many rows no ANALYZE has read yet, as a project's first ingest leaves them, then
// analyzed: whatever the planner estimates, a step reads the records of each identity of its frontier in each Space by their ids, one scan
// of the id's index a group. A start that met 120 identities, each in 61 records of its own, read two steps on by a writer of her own
// rows; its plan narrowed to her own rows, and for an owner's id past the statistics: the day ranked once, the links of the read's Spaces
// alone, each group's records by their ids. Then, on a database of their own, what six reads answer over many records of one writer in
// several Spaces, alike before and after ANALYZE. Invented values only. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { recordTypes } from '../schema/index.ts';
import { MINE } from './readRule.ts';
import { readTraversal, type StoreRead } from './storeReads.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { sentAllBy } from './testing/vectorPlans.ts';
import { recordsOnDocuments } from '../../../../tools/tests/testing/recordDocument.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-traversal';
const SPACE = 'space-traversal';
const WREN = 'wren';
const read: StoreRead = { reader: { kind: 'subject', subject: WREN }, scope: { projectId: PROJECT, clusterIds: [SPACE] } };
const hex = (n: number) => n.toString(16).padStart(16, '0');
const START = `[PERSON_${hex(1)}]`;
const IDENTITIES = Array.from({ length: 120 }, (_, i) => `[ORGANIZATION_${hex(0x100 + i)}]`);
const CAP = 60;
/** The write the writer's records name (memories_tier3_ns_fk). */
const WRITE = 'e'.repeat(16);

before(async () => {
    s = await createScratchDatabase();
    for (const table of ['memories', 'record_participants']) await s.sql.unsafe(`ALTER TABLE core.${table} SET (autovacuum_enabled = false)`);
    await s.sql`INSERT INTO core.users (subject) VALUES (${WREN})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${WREN}, 'Traversal')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'A Space')`;
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                VALUES (${PROJECT}, ${WRITE}, 'family', ${SPACE}, ${'e'.repeat(32)}, 'TEST')`;
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: PROJECT })));
});
after(async () => { await s?.drop(); });

/** The writer's own records of the type `event`, on its document, each with its participants: core.memories and their rows, in batches. */
async function writeRecords(participants: ReadonlyArray<readonly string[]>): Promise<void> {
    const memories = participants.map((_, n) => ({ project_id: PROJECT, cluster_id: SPACE, memory_id: hex(n + 1).padStart(32, '0'), owner_kind: 'subject', owner_id: WREN,
        memory_type: 'event', type_version: 1, content: `A meeting, ${n}.`, extracted_fields: s.sql.json({ name: `A meeting ${n}` }), tier3_ns: WRITE }));
    const rows = participants.flatMap((tags, n) => tags.map((participant, i) => ({ project_id: PROJECT, cluster_id: SPACE, memory_id: memories[n]!.memory_id, ordinal: i + 1,
        participant, role: 'party' })));
    await recordsOnDocuments(s.sql, memories, { beside: async (tx) => {
        for (let at = 0; at < rows.length; at += 1000) await tx`INSERT INTO core.record_participants ${tx(rows.slice(at, at + 1000) as never)}`;
    } });
}

type Planned = {
    readonly 'Node Type'?: string; readonly 'Relation Name'?: string; readonly 'Index Name'?: string; readonly 'Index Cond'?: string; readonly 'Recheck Cond'?: string;
    readonly Filter?: string; readonly 'Actual Loops'?: number; readonly 'Subplan Name'?: string; readonly 'Parent Relationship'?: string; readonly Plans?: Planned[];
};
/** The index that reads a record by its id alone: a group's ids are the one condition of a step's lookup an index can read. */
const BY_ID = 'memories_memory_id_idx';
const nodes = (node: Planned): Planned[] => [node, ...(node.Plans ?? []).flatMap(nodes)];
/** Each node of a plan with the CTE that holds it, '' outside one. */
const inCte = (node: Planned, cte = ''): Array<{ readonly node: Planned; readonly cte: string }> => {
    const here = node['Subplan Name']?.startsWith('CTE ') === true ? node['Subplan Name'].slice(4) : cte;
    return [{ node, cte: here }, ...(node.Plans ?? []).flatMap((child) => inCte(child, here))];
};
/** The nodes that read a group's records, each scan whose conditions name a group's ids, with every node under them. */
const lookupsOf = (node: Planned): Planned[] => (/memory_id = ANY/u.test(JSON.stringify([node['Index Cond'], node['Recheck Cond'], node.Filter]))
    ? nodes(node) : (node.Plans ?? []).flatMap(lookupsOf));
/** Whether an ANALYZE has read the records and their participants. */
async function analyzedYet(t: ScratchDatabase): Promise<boolean> {
    const [{ analyzed }] = await t.sql<[{ analyzed: boolean }]>`SELECT bool_or(reltuples >= 0) AS analyzed FROM pg_catalog.pg_class
        WHERE oid IN ('core.memories'::regclass, 'core.record_participants'::regclass)`;
    return analyzed;
}

// @lesson -- red with each link's record read by a scan of its own (storeReads.ts, stepLinks, `record`): 7,440 scans at the second step
// for its 120 identities' 120 groups; and with the group's Space compared as an index reads it, every record of the Space read again for
// each group. The graph is toolsBounds.test.ts's, of 120 identities past the cap.
test('@lesson each step of a traversal reads its records by their ids, one scan of the id\'s index for each identity of its frontier and Space, never one a link, on rows no ANALYZE has read and analyzed, and ends within the product\'s statement timeout', async () => {
    await writeRecords([
        ...Array.from({ length: 60 }, (_, j) => [START, IDENTITIES[2 * j]!, IDENTITIES[2 * j + 1]!]),
        ...IDENTITIES.flatMap((identity) => Array.from({ length: CAP + 1 }, () => [identity])),
    ]);
    for (const analyzed of [false, true]) {
        if (analyzed) await s.sql`ANALYZE core.memories, core.record_participants`;
        assert.equal(await analyzedYet(s), analyzed);
        let traversed: Awaited<ReturnType<typeof readTraversal>> | null = null;
        const sent = await sentAllBy(s, async (db) => {
            await db.execute(sql`SET statement_timeout = 20000`);
            traversed = await readTraversal(db, { ...read, start: START, depth: 2, cap: CAP, participants: 12 }).catch(() => null);
        });
        const statement = sent.at(-1)!;
        const [row] = await s.sql.unsafe(`EXPLAIN (ANALYZE, FORMAT JSON) ${statement.sql}`, [...statement.params] as never[]);
        const scans = inCte((row!['QUERY PLAN'] as Array<{ Plan: Planned }>)[0]!.Plan)
            .filter(({ node }) => node['Relation Name'] === 'memories' || String(node['Index Name']).startsWith('memories'));
        const shown = JSON.stringify(scans.map(({ node, cte }) => [cte, node['Node Type'], node['Index Name'], node['Index Cond'], node['Actual Loops']]));
        // The first step's links one group, the start in one Space; the second's one an identity: 60 and 7,440 links. Then the forms'.
        const lookups = scans.filter(({ node }) => /memory_id = /u.test(String(node['Index Cond'])));
        assert.deepEqual(lookups.filter(({ cte }) => cte.startsWith('classed_')).map(({ node, cte }) => [cte, node['Actual Loops']]).sort(),
            [['classed_1', 1], ['classed_2', IDENTITIES.length]], shown);
        assert.ok(lookups.length === 3 && lookups.every(({ node }) => node['Index Name'] === BY_ID && /memory_id = ANY/u.test(String(node['Index Cond']))), shown);
        const reached = traversed as Awaited<ReturnType<typeof readTraversal>> | null;
        assert.ok(reached !== null, 'the traversal ended within the statement timeout');
        assert.deepEqual([reached.rows.filter((r) => r.level === 1).length, reached.rows.filter((r) => r.level === 2).length, reached.counts.levels.map((l) => [l.from, l.cut?.length])],
            [60, IDENTITIES.length * CAP, [[1, undefined], [IDENTITIES.length, IDENTITIES.length]]]);
    }
});

/** Each node of a plan, with whether a WindowAgg holds it, and one inside the nearest SubPlan that holds it: a window run again each call. */
const held = (node: Planned, inWindow = false, inSubPlan = false, windowSince = false): Array<{ readonly node: Planned; readonly inWindow: boolean; readonly windowInSubPlan: boolean }> => {
    const window = node['Node Type'] === 'WindowAgg';
    const subPlan = node['Parent Relationship'] === 'SubPlan';
    const since = subPlan ? window : windowSince || window;
    const here = { node, inWindow: inWindow || window, windowInSubPlan: (inSubPlan || subPlan) && since };
    return [here, ...(node.Plans ?? []).flatMap((child) => held(child as Planned, here.inWindow, inSubPlan || subPlan, since))];
};

// @lesson -- red with a record's day order read by a subquery of each record (storeReads.ts, readTraversal, `numbered`) or a step's links
// read in every Space (stepLinks, `link`): the day's versions ranked again for each record, 1.65 s of a 2 s traversal on the crossing
// rows (readRuleCrossing.ts), and the records of every link of another Space looked up for nothing.
test('@lesson a traversal narrowed to its reader\'s own rows ranks its documents\' day once, joined to its records, reads the links of the read\'s Spaces alone, by the participant\'s index, and each group\'s records by their ids', async () => {
    const sent = await sentAllBy(s, async (db) => {
        await readTraversal(db, { ...read, filters: { writers: [MINE] }, start: START, depth: 2, forms: [IDENTITIES[0]!], cap: CAP, participants: 12 });
    });
    const statement = sent.at(-1)!;
    const [row] = await s.sql.unsafe(`EXPLAIN (COSTS OFF, FORMAT JSON) ${statement.sql}`, [...statement.params] as never[]);
    const root = (row!['QUERY PLAN'] as Array<{ Plan: Planned }>)[0]!.Plan;
    const planned = held(root);
    const ranked = planned.filter((p) => p.node['Relation Name'] === 'documents' && p.inWindow);
    assert.ok(ranked.length > 0 && ranked.every((p) => !p.windowInSubPlan), JSON.stringify(ranked.map((p) => [p.node['Index Name'], p.windowInSubPlan])));
    // The start, a name's, is asked under each type its rows may write: the index read through a bitmap, whose heap scan holds the filter.
    const links = planned.map((p) => p.node).flatMap((n) => (n['Node Type'] === 'Bitmap Heap Scan' ? (n.Plans ?? []).map((index) => ({ ...index, Filter: n.Filter }))
        : n['Node Type'] === 'Bitmap Index Scan' ? [] : [n]))
        .filter((n) => n['Index Name'] === 'record_participants_participant_idx' && /participant = (ANY|next_)/u.test(String(n['Index Cond'])));
    assert.ok(links.length >= 3 && links.every((n) => /cluster_id = ANY/u.test(String(n.Filter))), JSON.stringify(links.map((n) => [n['Index Cond'], n.Filter])));
    const records = planned.map((p) => p.node).filter((n) => n['Relation Name'] === 'memories' || String(n['Index Name']).startsWith('memories'));
    assert.equal(records.filter((n) => n['Index Name'] === BY_ID && /memory_id = ANY/u.test(String(n['Index Cond']))).length, 3,
        JSON.stringify(records.map((n) => [n['Index Name'], n['Index Cond']])));
    assert.ok(lookupsOf(root).every((n) => n['Index Name'] !== 'memories_owner_id_idx'), 'no group\'s records read by their owner\'s index');
    // An owner's id past the 1,024 bytes the statistics keep, estimated at one row once analyzed: under `mine` its index would read its
    // rows once a group, where the rule judged on the records the ids read leaves it no way in.
    const long = { kind: 'subject' as const, subject: `${'x'.repeat(1499)}\u{1F600}` };
    const rows = Array.from({ length: 200 }, (_, n) => ({ project_id: PROJECT, cluster_id: SPACE, memory_id: `f${hex(n + 1).padStart(31, '0')}`, owner_kind: 'subject',
        owner_id: long.subject, memory_type: 'event', type_version: 1, content: `A call, ${n}.`, extracted_fields: s.sql.json({ name: `A call ${n}` }), tier3_ns: WRITE }));
    await recordsOnDocuments(s.sql, rows, { beside: async (tx) => {
        await tx`INSERT INTO core.record_participants ${tx(rows.map((r) => ({ project_id: PROJECT, cluster_id: SPACE, memory_id: r.memory_id, ordinal: 1, participant: START, role: 'party' })) as never)}`;
    } });
    await s.sql`ANALYZE core.memories, core.record_participants`;
    const sentLong = await sentAllBy(s, async (db) => {
        await readTraversal(db, { reader: long, scope: read.scope, filters: { writers: [MINE] }, start: START, depth: 2, cap: CAP, participants: 12 });
    });
    const [longPlan] = await s.sql.unsafe(`EXPLAIN (COSTS OFF, FORMAT JSON) ${sentLong.at(-1)!.sql}`, [...sentLong.at(-1)!.params] as never[]);
    const longLookups = lookupsOf((longPlan!['QUERY PLAN'] as Array<{ Plan: Planned }>)[0]!.Plan);
    assert.ok(longLookups.length >= 3 && longLookups.every((n) => n['Index Name'] !== 'memories_owner_id_idx'),
        JSON.stringify(longLookups.map((n) => [n['Node Type'], n['Index Name'], n['Index Cond']])));
});

/** A record of the answers' rows: its Space and number, its writer, its participants in their places, its period, and what else it is. */
type Spec = {
    readonly space: string; readonly n: number; readonly owner?: string; readonly parts: ReadonlyArray<readonly [tag: string, role: string, period?: string]>;
    readonly at?: string; readonly dead?: true; readonly untyped?: true; readonly published?: true; readonly tags?: readonly string[];
};
const [ANSWERS, SPACE_A, SPACE_B, SPACE_C, OWL] = ['prj-answers', 'space-a', 'space-b', 'space-c', 'owl'];
/** The write each Space's records name (memories_tier3_ns_fk), by the Space. */
const WRITES: Readonly<Record<string, string>> = { [SPACE_A]: 'a'.repeat(16), [SPACE_B]: 'b'.repeat(16), [SPACE_C]: 'c'.repeat(16) };
const [PERSON, FORM, LONE] = [1, 2, 3].map((n) => `[PERSON_${hex(n)}]`) as [string, string, string];
const tagOf = (kind: string, n: number) => `[ORGANIZATION_${hex(kind === 'i' ? 0x100 + n : kind === 'j' ? 0x200 + n : kind === 'k' ? 0x300 + n : 0x1000 + n)}]`;
const [I, J, K, BULK] = ['i', 'j', 'k', 'bulk'].map((kind) => (n: number) => tagOf(kind, n)) as [(n: number) => string, (n: number) => string, (n: number) => string, (n: number) => string];
const NAMES = new Map<string, string>([[PERSON, 'start'], [FORM, 'form'], [LONE, 'lone'],
    ...['i', 'j', 'k', 'bulk'].flatMap((kind) => Array.from({ length: 50 }, (_, n): [string, string] => [tagOf(kind, n), `${kind}${n}`]))]);
/**
 * The person's records: one another writer keeps private, one tombstoned, one of no catalog type; hers, a period stated or held through
 * her role's; an id in both Spaces, listing her in one; one another writer published; one of no period; one outside the read's Spaces;
 * 2,400 more of hers. Then the identities they reach, two steps on, likewise, one of them in 300; and three that name a tag none lists.
 */
const SPECS: readonly Spec[] = [
    { space: SPACE_A, n: 0x10, owner: OWL, parts: [[PERSON, 'party'], [I(1), 'party']] },
    { space: SPACE_A, n: 0x11, dead: true, parts: [[PERSON, 'party'], [I(2), 'party']] },
    { space: SPACE_A, n: 0x12, untyped: true, parts: [[PERSON, 'party'], [I(3), 'party']] },
    { space: SPACE_A, n: 0x13, at: '[2023-03-10,2023-03-11)', parts: [[PERSON, 'party'], [I(4), 'Witness'], [FORM, 'guest']] },
    { space: SPACE_A, n: 0x14, parts: [[PERSON, 'host', '[2023-01-01,2023-07-01)'], [I(5), 'party']] },
    { space: SPACE_A, n: 0x15, parts: [[I(6), 'party'], [J(9), 'party']] },
    { space: SPACE_B, n: 0x15, at: '[2023-06-01,2023-06-02)', parts: [[PERSON, 'party'], [I(7), 'party']] },
    { space: SPACE_B, n: 0x16, owner: OWL, published: true, parts: [[PERSON, 'Witness'], [I(8), 'party']] },
    { space: SPACE_B, n: 0x17, parts: [[PERSON, 'party'], [I(9), 'HOST']] },
    { space: SPACE_C, n: 0x18, parts: [[PERSON, 'party'], [I(10), 'party']] },
    ...Array.from({ length: 2400 }, (_, i): Spec => ({ space: SPACE_B, n: 0x10000 + i, at: i % 4 === 0 ? '[2023-03-20,2023-03-21)' : '[2024-01-01,2024-01-02)',
        parts: [[PERSON, 'party'], [BULK(i % 40), 'party']] })),
    { space: SPACE_A, n: 0x20, parts: [[I(4), 'party'], [J(1), 'party']] },
    { space: SPACE_A, n: 0x21, at: '[2023-03-01,2023-03-02)', parts: [[I(4), 'WITNESS'], [J(2), 'party']] },
    { space: SPACE_B, n: 0x22, parts: [[I(4), 'party'], [J(3), 'party']] },
    ...Array.from({ length: 300 }, (_, i): Spec => ({ space: SPACE_A, n: 0x2000 + i, parts: [[I(4), 'party'], [BULK(40 + (i % 10)), 'party']] })),
    { space: SPACE_A, n: 0x23, owner: OWL, parts: [[I(5), 'party'], [J(4), 'party']] },
    { space: SPACE_A, n: 0x24, parts: [[I(5), 'Witness'], [J(5), 'party']] },
    { space: SPACE_B, n: 0x25, parts: [[I(7), 'host', '[2023-03-01,2023-03-06)'], [J(6), 'party']] },
    { space: SPACE_B, n: 0x26, at: '[2023-04-01,2023-04-02)', parts: [[I(7), 'party'], [J(7), 'party']] },
    { space: SPACE_B, n: 0x27, parts: [[I(5), 'party'], [I(7), 'party']] },
    { space: SPACE_B, n: 0x40, parts: [[FORM, 'party'], [K(1), 'party']] },
    { space: SPACE_B, n: 0x41, owner: OWL, parts: [[FORM, 'party'], [K(2), 'party']] },
    { space: SPACE_A, n: 0x30, parts: [[J(1), 'party'], [K(3), 'party']] },
    { space: SPACE_A, n: 0x31, at: '[2023-03-15,2023-03-16)', parts: [[J(2), 'party'], [K(4), 'party']] },
    { space: SPACE_B, n: 0x42, parts: [[K(1), 'party'], [K(5), 'party']] },
    { space: SPACE_B, n: 0x32, parts: [[J(6), 'party'], [K(6), 'party']] },
    { space: SPACE_A, n: 0x50, parts: [[J(8), 'party']], tags: [LONE] },
    { space: SPACE_B, n: 0x51, parts: [[K(7), 'party']], tags: [LONE] },
    { space: SPACE_C, n: 0x52, parts: [[K(8), 'party']], tags: [LONE] },
];
const idOf = (n: number) => n.toString(16).padStart(32, '0');
const statementOf = (spec: Spec) => `Record ${spec.space.slice(-1)}:${spec.n.toString(16)}.`;

/** The specs as core.memories and their participant rows, in batches, on a database of their own. */
async function writeSpecs(t: ScratchDatabase): Promise<void> {
    await t.sql`INSERT INTO core.users (subject) VALUES (${WREN}), (${OWL})`;
    await t.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${ANSWERS}, ${WREN}, 'Answers')`;
    for (const space of [SPACE_A, SPACE_B, SPACE_C]) {
        await t.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${ANSWERS}, ${space}, ${space})`;
        await t.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                    VALUES (${ANSWERS}, ${WRITES[space]!}, 'family', ${space}, ${WRITES[space]!.repeat(2)}, 'TEST')`;
    }
    await t.db.insert(recordTypes).values(BASE_VOCABULARY.map((type) => ({ ...type, projectId: ANSWERS })));
    const memories = SPECS.map((spec) => ({
        project_id: ANSWERS, cluster_id: spec.space, memory_id: idOf(spec.n), owner_kind: 'subject', owner_id: spec.owner ?? WREN, memory_type: 'event',
        type_version: spec.untyped === true ? null : 1, content: statementOf(spec), extracted_fields: t.sql.json({ name: statementOf(spec) }),
        event_period: spec.at ?? null, event_period_label: spec.at === undefined ? null : 'that day', tags: [...(spec.tags ?? [])],
        deleted_at: spec.dead === true ? '2026-10-01T00:00:00Z' : null, tier3_ns: WRITES[spec.space]!,
        space_publication: spec.published === true ? t.sql.json({ version: 1, audience: 'space', projectId: ANSWERS, clusterId: spec.space, ownerId: spec.owner!,
            memoryId: idOf(spec.n), sourceDigest: 'c'.repeat(64) }) : null,
    }));
    const rows = SPECS.flatMap((spec) => spec.parts.map(([participant, role, period], i) => ({ project_id: ANSWERS, cluster_id: spec.space, memory_id: idOf(spec.n),
        ordinal: i + 1, participant, role, role_period: period ?? null, role_period_label: period === undefined ? null : 'that year' })));
    // Each typed record on its writer's document of its Space, as a typed record rides on its document; an untyped one of none.
    await recordsOnDocuments(t.sql, memories, { beside: async (tx, group) => {
        const ids = new Set(group.map((m) => m.memory_id));
        const own = rows.filter((r) => ids.has(r.memory_id) && group.some((m) => m.cluster_id === r.cluster_id && m.memory_id === r.memory_id));
        for (let at = 0; at < own.length; at += 1000) await tx`INSERT INTO core.record_participants ${tx(own.slice(at, at + 1000) as never)}`;
    } });
}

/** The reads the answers are pinned for: the person's three steps with a form; under roles; in a period; her own rows; one Space; a tag no record lists. */
const READS = (() => {
    const both = { reader: { kind: 'subject' as const, subject: WREN }, scope: { projectId: ANSWERS, clusterIds: [SPACE_A, SPACE_B] } };
    const traversal = { start: PERSON, cap: 3, participants: 2 };
    return {
        steps: { ...both, ...traversal, depth: 3, forms: [FORM] },
        roles: { ...both, ...traversal, depth: 3, forms: [FORM], roles: ['WITNESS', 'host'] },
        period: { ...both, ...traversal, depth: 3, forms: [FORM], at: { from: '2023-03-01', to: '2023-03-31' }, today: '2026-12-01' },
        mine: { ...both, ...traversal, depth: 2, filters: { writers: [MINE] } },
        oneSpace: { ...both, ...traversal, scope: { projectId: ANSWERS, clusterIds: [SPACE_B] }, depth: 2 },
        noLink: { ...both, ...traversal, start: LONE, depth: 1 },
    };
})();
type Answer = Awaited<ReturnType<typeof readTraversal>>;
const nameOf = (tag: string) => NAMES.get(tag) ?? tag;
const keyOf = (clusterId: string, memoryId: string) => `${clusterId.slice(-1)}:${BigInt(`0x${memoryId}`).toString(16)}`;
/** An answer's rows by step, key, the identities each is reached through and whether one holds a role itself; its counts, each identity by name. */
const summaryOf = (answer: Answer) => ({
    rows: answer.rows.map((r) => `${r.level} ${keyOf(r.clusterId, r.memoryId)} ${r.via.map(nameOf).join('+')}${r.ownRole ? ' own-role' : ''}`),
    levels: answer.counts.levels.map((l) => [l.from, ...(l.cut ?? []).map((c) => `${nameOf(c.entity)} ${c.records} after ${keyOf(c.after[0], c.after[1])}`)]),
    undated: answer.counts.undated, reached: answer.counts.reached, places: answer.counts.places,
    forms: (answer.counts.forms ?? []).map((f) => `${nameOf(f.tag)} ${f.records} read ${f.readHere}`),
});
const STEPS_TWO = ['1 a:13 start', '1 a:14 start', '1 b:15 start', '2 a:20 i4', '2 a:21 i4', '2 a:24 i5', '2 a:2000 i4', '2 b:25 i7', '2 b:26 i7', '2 b:27 i5+i7', '2 b:40 form'];
/** What each read answers on the specs, as `summaryOf` writes it. */
const ANSWERED = {
    steps: { rows: [...STEPS_TWO, '3 a:30 j1', '3 a:31 j2', '3 a:200a bulk40', '3 a:2014 bulk40', '3 a:201e bulk40', '3 b:32 j6', '3 b:42 k1'],
        levels: [[1, 'start 2405 after b:15'], [4, 'i4 303 after a:2000'], [7, 'bulk40 29 after a:201e']], undated: 0, reached: 15, places: null, forms: ['form 2 read 2'] },
    roles: { rows: ['1 a:13 start', '1 a:14 start own-role', '1 b:16 start own-role', '2 a:21 i4 own-role', '2 a:24 i5 own-role'],
        levels: [[1, 'start 4 after b:16'], [4], [2]], undated: 0, reached: 6, places: null, forms: ['form 1 read 1'] },
    period: { rows: ['1 a:13 start', '1 a:14 start', '1 b:10000 start', '2 a:21 i4', '2 b:10028 bulk0', '2 b:10050 bulk0', '2 b:10078 bulk0', '3 a:31 j2'],
        levels: [[1, 'start 602 after b:10000'], [4, 'bulk0 59 after b:10078'], [1]], undated: 307, reached: 6, places: null, forms: ['form 1 read 1'] },
    mine: { rows: STEPS_TWO, levels: [[1, 'start 2404 after b:15'], [4, 'i4 303 after a:2000']], undated: 0, reached: 11, places: null, forms: [] },
    oneSpace: { rows: ['1 b:15 start', '1 b:16 start', '1 b:17 start', '2 b:25 i7', '2 b:26 i7', '2 b:27 i7'], levels: [[1, 'start 2403 after b:17'], [3]],
        undated: 0, reached: 6, places: null, forms: [] },
    noLink: { rows: [], levels: [[1]], undated: 0, reached: 0, places: { records: 2, passages: 0 }, forms: [] },
};

// @lesson -- red with a group's lookup that drops its Space, the rule or the read's filters (storeReads.ts, stepLinks, `record`, and
// readTraversal, `rule`): an id another Space also holds, a record the rule refuses, or another writer's under `mine`, read through a group.
test('@lesson a traversal answers alike before and after ANALYZE, over many records of one writer in several Spaces: its records by step and key, the identities each is reached through and their roles, its cuts and degrees, its periods and its counts', async () => {
    const t = await createScratchDatabase();
    try {
        for (const table of ['memories', 'record_participants']) await t.sql.unsafe(`ALTER TABLE core.${table} SET (autovacuum_enabled = false)`);
        await writeSpecs(t);
        const read = async () => {
            const answers: Record<string, Answer> = {};
            for (const [name, r] of Object.entries(READS)) answers[name] = await readTraversal(t.db, r);
            return answers;
        };
        assert.equal(await analyzedYet(t), false, 'the first answers are read on rows no ANALYZE has read');
        const before = await read();
        await t.sql`ANALYZE core.memories, core.record_participants`;
        const after = await read();
        assert.deepEqual(after, before, 'the same answers once analyzed');
        assert.deepEqual(Object.fromEntries(Object.entries(before).map(([name, answer]) => [name, summaryOf(answer)])), ANSWERED);
        const specs = new Map(SPECS.map((spec) => [keyOf(spec.space, idOf(spec.n)), spec]));
        for (const row of Object.values(before).flatMap((answer) => answer.rows)) {
            const spec = specs.get(keyOf(row.clusterId, row.memoryId))!;
            assert.deepEqual([row.statement, row.eventPeriod, row.ownerId, row.mine, row.participantsOfRecord, row.participants], [statementOf(spec), spec.at ?? null,
                spec.owner ?? WREN, spec.owner === undefined, spec.parts.length, spec.parts.slice(0, 2).map(([participant, role, period]) => ({ participant, role,
                    rolePeriod: period ?? null, rolePeriodLabel: period === undefined ? null : 'that year' }))], keyOf(row.clusterId, row.memoryId));
        }
    } finally {
        await t.drop();
    }
});
