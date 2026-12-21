// The search's tools (tools.ts) at the edges of what they promise: a role compared case aside in any script, a graph reply within its
// characters however many identities it cuts, a cut note whose call is answered, the records of no date counted once and only where
// no identity keeps them, candidates paged by their key, a type the catalog does not hold refused naming the whole catalog, and a cursor
// no key holds refused by its name. Records of no document and documents of one passage, on an invented project. Every value is invented.
// Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spacePublicationOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import type { StoreRead } from '../repositories/storeReads.ts';
import { memoriesRead } from '../repositories/testing/planRows.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { recordTypes } from '../schema/index.ts';
import { GRAPH_CAP, RECORDS_PAGE, REPLY_CHARACTERS, entity, graph, records, type EntityReply, type GraphReply } from './tools.ts';
import { recordsOnDocuments } from '../../../../tools/tests/testing/recordDocument.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-bounds';
const SPACE = 'space-bounds';
const WREN = 'wren';
const QUILL = 'quill';
const AS_QUILL: StoreRead = { reader: { kind: 'subject', subject: QUILL } satisfies MemoryReader, scope: { projectId: PROJECT, clusterIds: [SPACE] } };

const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
const PERSON = (n: number) => `[PERSON_${hex(n, 16)}]`;
const ORG = (n: number) => `[ORGANIZATION_${hex(n, 16)}]`;
const documentId = (n: number) => `doc_${hex(n, 32)}`;
let lastRecord = 0x1000;
const digest = 'c'.repeat(64);
/** The write the records name (memories_tier3_ns_fk). */
const WRITE = 'e'.repeat(16);
const weight = (reply: unknown) => JSON.stringify(reply).length;
const lookupKey = (word: string) => `ml1_${createHash('sha256').update(word).digest('hex')}`;
const shownIn = (g: GraphReply) => g.hops.flatMap((h) => h.shown.map((e) => e.record[1]));

type Period = readonly [string, string | null];
type Spec = { readonly statement: string; readonly participants: ReadonlyArray<readonly [tag: string, role: string, period?: Period]>; readonly event?: Period };
const range = (period: Period | undefined) => (period === undefined ? null : `[${period[0]},${period[1] ?? ''}]`);

/**
 * Records of the type `event` on their writer's document, published to the Space, each under its type's id as its stage writes it beside the type's
 * version, the id a read of records names the type by: core.memories and their participants, in batches.
 */
async function writeRecords(specs: readonly Spec[]): Promise<string[]> {
    const ids: string[] = [];
    const memories: Record<string, unknown>[] = [];
    const participants: Record<string, unknown>[] = [];
    const [type] = await s.sql<Array<{ type_id: string }>>`SELECT type_id FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = 'event' AND version = 1`;
    for (const spec of specs) {
        const memoryId = hex(++lastRecord, 32);
        ids.push(memoryId);
        const tags = [...new Set(spec.participants.map((p) => p[0]))].sort();
        memories.push({
            project_id: PROJECT, cluster_id: SPACE, memory_id: memoryId, owner_kind: 'subject', owner_id: WREN, memory_type: 'event', type_version: 1, type_id: type!.type_id,
            content: spec.statement, extracted_fields: s.sql.json({ name: spec.statement }),
            space_publication: s.sql.json(spacePublicationOf({ projectId: PROJECT, clusterId: SPACE, ownerId: WREN, memoryId, sourceDigest: digest }) as never),
            tags, entity_anchors: tags, event_period: range(spec.event), event_period_label: spec.event === undefined ? null : 'as stated', tier3_ns: WRITE,
        });
        spec.participants.forEach(([participant, role, period], i) => participants.push({
            project_id: PROJECT, cluster_id: SPACE, memory_id: memoryId, ordinal: i + 1, participant, role,
            role_period: range(period), role_period_label: period === undefined ? null : 'as stated',
        }));
    }
    await recordsOnDocuments(s.sql, memories as never, { beside: async (tx) => {
        for (let at = 0; at < participants.length; at += 1000) await tx`INSERT INTO core.record_participants ${tx(participants.slice(at, at + 1000) as never)}`;
    } });
    return ids;
}

/** A published document at its third stage with one passage naming a person, her first name's pair beside it. */
async function writeNamingDocument(n: number, person: string) {
    const id = documentId(n);
    const publication = spacePublicationOf({ projectId: PROJECT, clusterId: SPACE, ownerId: WREN, memoryId: id, sourceDigest: digest });
    await s.sql`INSERT INTO core.documents ${s.sql({ project_id: PROJECT, cluster_id: SPACE, document_id: id, owner_kind: 'subject', owner_id: WREN,
        source_doc: `pdf_${id.slice(-16)}`, received_version: 1 })}`;
    await s.sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document', source_fingerprint = ${createHash('sha256').update(id).digest('hex')}, erasure_mark = ${[1, 3, 0]},
                     records_mark = 0, coverage = ${tx.json({})}, space_publication = ${tx.json(publication as never)},
                     records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                     brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })}
                 WHERE project_id = ${PROJECT} AND document_id = ${id}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: PROJECT, document_id: id, version: 1, ordinal: 1, page: 1, text: `${person} wrote.`, is_table: false,
            tags: [person], mention_lookup: tx.json([{ key: lookupKey('ada'), anchor: person, component: 'first' }] as never),
            space_key: createHash('md5').update(`${PROJECT}/${SPACE}`).digest('hex') })}`;
    });
    return id;
}

before(async () => {
    s = await createScratchDatabase();
    // The records' table left to no autovacuum: the plans a lesson reads are those of a Space's records just written, with no statistics.
    await s.sql`ALTER TABLE core.memories SET (autovacuum_enabled = false)`;
    for (const user of [WREN, QUILL]) await s.sql`INSERT INTO core.users (subject) VALUES (${user})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${WREN}, 'Bounds')`;
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'A Space')`;
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
                VALUES (${PROJECT}, ${WRITE}, 'family', ${SPACE}, ${'e'.repeat(32)}, 'TEST')`;
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: PROJECT })));
});
after(async () => { await s?.drop(); });

// @lesson -- red with the asked roles lowered in JavaScript and the stored ones by Postgres (storeReads.ts, lowerIn): "ΠΡΟΕΔΡΟΣ" was
// "προεδρος" on one side and "προεδροσ" on the other, "İMZACI" two different texts, and graph kept no record "records" finds.
test('@lesson graph "roles" lowers the asked roles as Postgres lowers the stored ones: a Greek capital Σ that ends a word, a Turkish dotted İ, asked as written', async () => {
    for (const [n, role] of [[1, 'ΠΡΟΕΔΡΟΣ'], [3, 'İMZACI'], [5, 'İşveren']] as const) {
        const [held] = await writeRecords([{ statement: `A record of ${role}.`, participants: [[PERSON(n), role], [PERSON(n + 1), 'member']], event: ['2023-05-01', '2023-05-01'] }]);
        const byRecords = await records(s.db, AS_QUILL, { type: 'event', where: { participant: PERSON(n), role } }) as { total: number };
        assert.equal(byRecords.total, 1, `"records" finds the record by "${role}"`);
        const g = await graph(s.db, AS_QUILL, { start: PERSON(n), roles: [role] }) as GraphReply;
        assert.deepEqual(shownIn(g), [held], `graph keeps the record whose participant holds "${role}"`);
    }
});

// @lesson -- red with every cut identity listed (tools.ts, cut_at): 120 hubs past the cap made a reply of 15,197 characters.
test('@lesson a graph reply holds within REPLY_CHARACTERS however many identities it cuts: the first ten listed with the record cut after, the rest counted', async () => {
    const start = PERSON(0x500);
    const hubs = Array.from({ length: 120 }, (_, i) => ORG(0x1000 + i));
    const specs: Spec[] = [];
    for (let j = 0; j < 60; j++) specs.push({ statement: `The start met two hubs, ${j}.`, participants: [[start, 'party'], [hubs[2 * j]!, 'party'], [hubs[2 * j + 1]!, 'party']] });
    for (const hub of hubs) for (let k = 0; k <= GRAPH_CAP; k++) specs.push({ statement: `A hub alone, ${k}.`, participants: [[hub, 'host']] });
    await writeRecords(specs);
    const g = await graph(s.db, AS_QUILL, { start, depth: 2 }) as GraphReply;
    assert.equal(g.complete, false);
    assert.equal(g.cut_at?.length, 10);
    assert.equal(g.cut_at_more, 110);
    assert.ok(weight(g) <= REPLY_CHARACTERS, `a graph reply of ${weight(g)} characters`);
});

// @lesson -- red with a record alone found by its Space and its id beside the rule's Spaces (storeReads.ts, frontOfUnit): a planner with no
// statistics, as a Space's records just written have, reads the Space's index for each record a graph keeps, every record filtered.
test('@lesson a graph read finds each record it keeps by its key: the records its statements read grow with the project\'s, never with their square', async () => {
    const start = PERSON(0x1500);
    const hubs = Array.from({ length: 20 }, (_, i) => ORG(0x2000 + i));
    const specs: Spec[] = [];
    for (let j = 0; j < 10; j++) specs.push({ statement: `The start met two hubs, ${j}.`, participants: [[start, 'party'], [hubs[2 * j]!, 'party'], [hubs[2 * j + 1]!, 'party']] });
    for (const hub of hubs) for (let k = 0; k <= GRAPH_CAP; k++) specs.push({ statement: `A hub alone, ${k}.`, participants: [[hub, 'host']] });
    await writeRecords(specs);
    const [{ records, statistics }] = await s.sql<Array<{ records: number; statistics: number }>>`SELECT
        (SELECT pg_catalog.count(*)::pg_catalog.int4 FROM core.memories WHERE project_id = ${PROJECT}) AS records,
        (SELECT pg_catalog.count(*)::pg_catalog.int4 FROM pg_catalog.pg_stats WHERE schemaname = 'core' AND tablename = 'memories') AS statistics`;
    assert.equal(statistics, 0, 'the control: no statistics of the records, as a Space\'s just written have');
    const { answer, read } = await memoriesRead(s, (db) => graph(db, AS_QUILL, { start, depth: 2 }));
    assert.equal((answer as GraphReply).hops.length, 2, 'the control: both steps walked');
    assert.ok(read < 20 * records!, `${read} records read for the ${records} the project holds`);
});

// @lesson -- red with the note's call (tools.ts, cut_note): "records" ({"participant": the tag}) is refused, "type" missing.
test('@lesson the cut note writes a call that is answered: "entity" with the identity, "records" and the record cut after gives the records past the cut', async () => {
    const hub = ORG(0x900);
    const ids = await writeRecords(Array.from({ length: GRAPH_CAP + 1 }, (_, k) => ({ statement: `A hub's meeting, ${k}.`, participants: [[hub, 'host']] as const })));
    const g = await graph(s.db, AS_QUILL, { start: hub }) as GraphReply;
    assert.match(g.cut_note ?? '', /"entity" \(\{"tag": the identity, "list": "records", "cursor": the record cut after\}\)/);
    const rest = await entity(s.db, AS_QUILL, { tag: hub, list: 'records', cursor: g.cut_at![0]!.after }) as { error?: string; records: Array<{ id: readonly [string, string] }> };
    assert.equal(rest.error, undefined);
    assert.deepEqual(rest.records.map((r) => r.id[1]), [ids[GRAPH_CAP]!]);
});

// @lesson -- red with "undated" a count of each step's records of no date (tools.ts, storeReads.ts stepDegrees): the record kept
// through B was counted too, and so was one of no date at the first step that the second kept.
test('@lesson "undated" counts the records of no date the graph keeps through no identity, at any step: once, never one it kept', async () => {
    const [start, a, b, c] = [PERSON(0x600), PERSON(0x601), PERSON(0x602), PERSON(0x603)];
    const ids = await writeRecords([
        { statement: 'The start met A.', participants: [[start, 'party'], [a, 'party']], event: ['2023-05-01', '2023-05-01'] },
        { statement: 'The start met B.', participants: [[start, 'party'], [b, 'party']], event: ['2023-05-01', '2023-05-01'] },
        // No date of its own: B held its role in 2023, A states no period -- kept through B, at the second step.
        { statement: 'A and B served together.', participants: [[a, 'member'], [b, 'member', ['2023-01-01', '2023-12-31']]] },
        // No date of its own: the start states no period, B held its role in 2023 -- of no date at the first step, kept at the second.
        { statement: 'The start and B audited.', participants: [[start, 'auditor'], [b, 'auditor', ['2023-01-01', '2023-12-31']]] },
        // No date anywhere: counted, once, though two identities reach it.
        { statement: 'A and C spoke.', participants: [[a, 'party'], [c, 'party']] },
    ]);
    const g = await graph(s.db, AS_QUILL, { start, depth: 2, at: ['2023-01-01', '2023-12-31'] }) as GraphReply;
    const shown = shownIn(g);
    assert.ok(shown.includes(ids[2]!) && shown.includes(ids[3]!), JSON.stringify(shown));
    assert.equal(g.undated, 1);
});

// @lesson -- red with the candidates paged by an index into a list rebuilt each call (tools.ts): the cursor's candidate erased, the
// second page started again from the first row and repeated 24 of the first page.
test('@lesson the candidates are paged by their key, the strong first then by tag: a candidate erased between two pages repeats and skips none', async () => {
    const person = PERSON(0x700);
    await writeNamingDocument(0x700, person);
    const others = Array.from({ length: 30 }, (_, k) => PERSON(0x800 + k));
    for (const [k, other] of others.entries()) await writeNamingDocument(0x800 + k, other);
    type Candidates = EntityReply & { total: number; next_cursor?: readonly [number, string]; candidates: Array<{ tag: string }> };
    const first = await entity(s.db, AS_QUILL, { tag: person, list: 'candidates' }) as Candidates;
    assert.equal(first.total, 30);
    assert.equal(first.candidates.length, RECORDS_PAGE);
    const cursor = first.next_cursor!;
    // The first page's last candidate, which the cursor names, is erased between the two pages: its document goes.
    const last = first.candidates[first.candidates.length - 1]!.tag;
    await s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${documentId(0x800 + others.indexOf(last))}`;
    const second = await entity(s.db, AS_QUILL, { tag: person, list: 'candidates', cursor }) as Candidates;
    assert.deepEqual(second.candidates.map((c) => c.tag), others.slice(RECORDS_PAGE));
});

// @lesson -- red with the refusal reading one page of the catalog (tools.ts, readTypes): 20 types of 120 were left out.
test('@lesson an unknown type is refused naming every type of the catalog, past a page of versions', async () => {
    const extra = Array.from({ length: 110 }, (_, k) => ({ ...BASE_VOCABULARY[0]!, typeName: `zz_bound_${hex(k, 3)}`, projectId: PROJECT }));
    await s.db.insert(recordTypes).values(extra);
    const refusal = await records(s.db, AS_QUILL, { type: 'no_such_type' }) as { error: string };
    assert.deepEqual(extra.map((t) => t.typeName).filter((name) => !refusal.error.includes(`"${name}"`)), []);
    assert.ok(!refusal.error.includes('no_such_type'), 'the name written is no word of the refusal');
});

// @lesson -- red with a cursor's number any safe integer (tools.ts, cursorOf): 3,000,000,000 reached the store read, which threw.
test('@lesson a cursor whose number no key holds, past an int4, is refused by its name before any row is read', async () => {
    const person = PERSON(0xb00);
    const doc = await writeNamingDocument(0xb00, person);
    for (const call of [
        () => entity(s.db, AS_QUILL, { tag: person, list: 'passages', cursor: [doc, 3_000_000_000] }),
        () => records(s.db, AS_QUILL, { type: 'table_line', cursor: [doc, 1, 3_000_000_000] }),
    ]) {
        const answer = await call() as { error?: string };
        assert.match(answer.error ?? '', /"cursor" takes the value a reply gave as "next_cursor"/);
    }
});

// @lesson -- red with the class of a candidates cursor read as any number (tools.ts): [2, tag] gave an empty page said complete, and
// [-1, tag] the first page again.
test('@lesson a candidates cursor whose class is neither 0 nor 1 is refused by its name, as a cursor no key holds', async () => {
    const person = PERSON(0x700);
    for (const cursor of [[2, PERSON(0x810)], [-1, PERSON(0x810)], [7, PERSON(0x810)]]) {
        const answer = await entity(s.db, AS_QUILL, { tag: person, list: 'candidates', cursor }) as { error?: string };
        assert.match(answer.error ?? '', /"cursor" takes the value a reply gave as "next_cursor"/, JSON.stringify(cursor));
    }
});

// @lesson -- red with the refusal naming the whole catalog (tools.ts): 1,200 types made a refusal of 37,446 characters.
test('@lesson an unknown type\'s refusal names the catalog within a reply\'s characters: its first 200 types, the rest counted', async () => {
    const extra = Array.from({ length: 1_200 }, (_, k) => ({ ...BASE_VOCABULARY[0]!, typeName: `zz_many_${hex(k, 4)}`, projectId: PROJECT }));
    for (let at = 0; at < extra.length; at += 300) await s.db.insert(recordTypes).values(extra.slice(at, at + 300));
    const refusal = await records(s.db, AS_QUILL, { type: 'no_such_kind' }) as { error: string };
    assert.ok(weight(refusal) <= REPLY_CHARACTERS, `a refusal of ${weight(refusal)} characters`);
    assert.match(refusal.error, /^"type" names no type of the catalog: .*, and 1,?1\d\d types more$/);
    assert.ok(!refusal.error.includes('no_such_kind'), 'the name written is no word of the refusal');
});

// @lesson -- red with the reply's way to the rest writing "records" ({"participant": the tag}) (tools.ts), which "records" refuses.
test('@lesson a cut graph\'s way to the rest writes the call "entity" answers, never one "records" refuses', async () => {
    const hub = ORG(0xc00);
    await writeRecords(Array.from({ length: GRAPH_CAP + 1 }, (_, k) => ({ statement: `Another hub's meeting, ${k}.`, participants: [[hub, 'host']] as const })));
    const g = await graph(s.db, AS_QUILL, { start: hub }) as GraphReply;
    assert.match(g.how_to_read_the_rest ?? '', /"entity" \(\{"tag": the identity, "list": "records"\}\)/);
    assert.doesNotMatch(JSON.stringify(g), /records\\" \(\{\\"participant/);
});

// @lesson -- red with the step's undated keys left out only where a record was read (tools.ts, `kept`): a record the step keeps through
// an identity past its cap, and of no date through another, was counted undated.
test('@lesson "undated" leaves out a record the step keeps through an identity past its cap, though another identity reaches it with no date', async () => {
    const [start, x, y] = [PERSON(0xd00), PERSON(0xd01), PERSON(0xd02)];
    const year: Period = ['2023-01-01', '2023-12-31'];
    await writeRecords([
        { statement: 'The start met X.', participants: [[start, 'party'], [x, 'party']], event: ['2023-05-01', '2023-05-01'] },
        { statement: 'The start met Y.', participants: [[start, 'party'], [y, 'party']], event: ['2023-05-01', '2023-05-01'] },
        ...Array.from({ length: GRAPH_CAP + 1 }, (_, k): Spec => ({ statement: `Y served, ${k}.`, participants: [[y, 'member', year]] })),
        // Past Y's cap: Y's role dated in the year, X's of no date, no event date -- kept through Y, never read.
        { statement: 'X and Y served together.', participants: [[x, 'member'], [y, 'member', year]] },
    ]);
    const g = await graph(s.db, AS_QUILL, { start, depth: 2, at: year }) as GraphReply;
    assert.ok((g.cut_at ?? []).some((c) => c.entity === y), JSON.stringify(g.cut_at));
    assert.equal(g.undated, 0);
});
