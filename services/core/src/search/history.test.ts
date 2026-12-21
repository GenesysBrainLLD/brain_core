// A unit's history (tools.ts, unitHistory; storeReads.ts, readUnitHistory) and the marks the lists of records carry (entity's records, the
// graph's steps), on an invented project written as the stages leave it: a person's preference stated, changed, wrongly stated and
// corrected by one writer, another writer's private change of it, a preference stated thirty times, one stated at a reply's length. Each
// read as a member of its Space and as the private writer. Every value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spacePublicationOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { publishGeneration } from '../repositories/identityGenerations.ts';
import { failureCode } from '../repositories/postgresError.ts';
import { InvalidCandidateQuery } from '../repositories/statementFailures.ts';
import { readCountedRecords, readUnitHistory, readTraversal, type StoreRead } from '../repositories/storeReads.ts';
import { erasePerson, type ClearFormsRewrite } from '../repositories/storeErasure.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { sentAllBy } from '../repositories/testing/vectorPlans.ts';
import { recordTypes } from '../schema/index.ts';
import { ReadLedger, keepShown, ShownRows } from '../answer/reads.ts';
import { agentTools } from '../answer/tools.ts';
import { REPLY_CHARACTERS, entity, graph, todayOf, unitHistory, type Edge, type GraphReply, type HistoryReply, type HistoryRow, type ToolOptions } from './tools.ts';
import { documentAtThirdStage } from '../../../../tools/tests/testing/recordDocument.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-history';
const SPACE = 'space-history';
const ELSEWHERE = 'space-history-elsewhere';
const [OWNER, WRITER, PRIVATE, READER] = ['owner-h', 'writer-h', 'private-h', 'reader-h'];
const subject = (id: string): MemoryReader => ({ kind: 'subject', subject: id });
const AS_READER: StoreRead = { reader: subject(READER), scope: { projectId: PROJECT, clusterIds: [SPACE] } };
const AS_PRIVATE: StoreRead = { reader: subject(PRIVATE), scope: { projectId: PROJECT, clusterIds: [SPACE] } };
/** The caller's clock: every read's day, today. */
const TODAY = '2026-12-11';
const AT_TODAY: ToolOptions = { now: () => Date.parse(`${TODAY}T12:00:00Z`) };

const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
const PERSON = (n: number) => `[PERSON_${hex(n, 16)}]`;
const [ANN, BOB, CAROL, HER, BOB_TOO] = [PERSON(0xa1), PERSON(0xb2), PERSON(0xc3), PERSON(0xd4), PERSON(0xb3)];
const digest = 'c'.repeat(64);
const md5 = (text: string) => createHash('md5').update(text).digest('hex');
const dayAfter = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** A preference someone states, a state keyed by whose it is: what the stages write a person's preference under. */
const DRINK = {
    typeName: 'drink', version: 1, origin: 'declared' as const, standard: null, description: 'What someone prefers to drink.',
    fields: [{ name: 'who', type: 'string', description: 'whose preference', required: false }, { name: 'value', type: 'string', description: 'what they prefer', required: false }],
    unitKey: ['who'], personalValues: [], period: null, succession: 'state' as const, subject: [['who']], reference: null, commonOrder: false,
};
let typeId = '';

type Kind = 'states' | 'changes' | 'ends' | 'corrects' | 'proposes';
/** A statement: a document of one record, its writer, whether its Space reads it, the day it is issued, what it asserts of whose drink. */
type StatementSpec = {
    readonly owner: string; readonly published: boolean; readonly issued: string; readonly who: string; readonly kind?: Kind; readonly value?: string;
    readonly wrong?: string; readonly statement?: string; readonly also?: readonly string[]; readonly id?: string;
};
let lastId = 0x100;

/** A statement as the stages leave it: its document at its third stage, issued on its day, one passage, its record and its participants. */
async function writeStatement(spec: StatementSpec): Promise<string> {
    const n = ++lastId;
    const memoryId = spec.id ?? hex(n, 32);
    const documentId = `doc_${memoryId}`;
    const fingerprint = md5(documentId).repeat(2);
    const kind = spec.kind ?? 'states';
    const fields = { who: spec.who, ...(spec.value === undefined ? {} : { value: spec.value }) };
    const unitKey = [DRINK.typeName, [spec.who], { who: spec.who }];
    const content = spec.statement ?? `${spec.who} prefers ${spec.value ?? 'nothing said'}${(spec.also ?? []).map((t) => `, as ${t} says`).join('')}.`;
    const tags = [...new Set([spec.who, ...(spec.also ?? [])])].sort();
    const publication = (id: string) => (spec.published ? spacePublicationOf({ projectId: PROJECT, clusterId: SPACE, ownerId: spec.owner, memoryId: id, sourceDigest: digest }) : null);
    const briefNs = md5(`brief/${documentId}`).slice(0, 16);
    await s.sql`INSERT INTO core.documents ${s.sql({ project_id: PROJECT, cluster_id: SPACE, document_id: documentId, owner_kind: 'subject', owner_id: spec.owner,
        source_doc: `pdf_${md5(documentId).slice(0, 16)}`, received_version: 1 })}`;
    await s.sql.begin(async (tx) => {
        await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: PROJECT, ns: briefNs, owner_kind: 'family', cluster_id: SPACE, memory_id: documentId.slice(4), masked_by: 'TEST' })}`;
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = ${`${spec.issued}T12:00:00Z`}, version_ticket = ${n}, speaker = 'person', source = 'document',
            source_fingerprint = ${fingerprint}, erasure_mark = ${[1, 3, 0]}, records_mark = 0, coverage = ${tx.json({})},
            space_publication = ${publication(documentId) === null ? null : tx.json(publication(documentId)!)},
            records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
            brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })},
            brief = ${tx.json({ title: 'A note', kind: 'note' })}, brief_ns = ${briefNs}, issued = ${spec.issued}
            WHERE project_id = ${PROJECT} AND document_id = ${documentId}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: PROJECT, document_id: documentId, version: 1, ordinal: 1, page: 1, text: `A note of ${spec.who}.`,
            is_table: false, tags: [spec.who], mention_lookup: tx.json([]), space_key: md5(`${PROJECT}/${SPACE}`) })}`;
        await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: PROJECT, ns: memoryId.slice(-16), owner_kind: 'family', cluster_id: SPACE, memory_id: memoryId, masked_by: 'TEST' })}`;
        const marks = kind === 'corrects' ? { value: spec.wrong ?? null } : kind === 'ends' ? { value: null } : null;
        await tx`INSERT INTO core.memories ${tx({ project_id: PROJECT, cluster_id: SPACE, memory_id: memoryId, owner_kind: 'subject', owner_id: spec.owner,
            memory_type: DRINK.typeName, type_version: 1, type_id: typeId, content, extracted_fields: tx.json(fields), tags, entity_anchors: tags, tier3_ns: memoryId.slice(-16),
            space_publication: publication(memoryId) === null ? null : tx.json(publication(memoryId)!), unit_key: tx.json(unitKey as never), asserts: kind,
            mark_fields: marks === null ? null : tx.json(marks), document_id: documentId, document_version: 1, source_fingerprint: fingerprint, passage_ordinal: 1, erasure_mark: 0 })}`;
        await tx`INSERT INTO core.record_participants ${tx({ project_id: PROJECT, cluster_id: SPACE, memory_id: memoryId, ordinal: 1, participant: spec.who, role: 'subject' })}`;
    });
    return memoryId;
}

/** A statement longer than a reply. */
const LONG_STATEMENT = `${CAROL} prefers tea: ${'a long and patient account, '.repeat(540)}`;
/** The world's statements by what they are written for. */
const W = { ann: [] as string[], annPrivate: '', bob: [] as string[], carol: [] as string[], her: [] as string[], annOfHer: '' };

before(async () => {
    s = await createScratchDatabase();
    for (const user of [OWNER, WRITER, PRIVATE, READER]) await s.sql`INSERT INTO core.users (subject) VALUES (${user})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${OWNER}, 'History')`;
    for (const space of [SPACE, ELSEWHERE]) await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${space}, 'A Space')`;
    await s.db.insert(recordTypes).values({ ...DRINK, projectId: PROJECT });
    [{ type_id: typeId }] = await s.sql<Array<{ type_id: string }>>`SELECT type_id FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = ${DRINK.typeName}`;
    // Ann's drink: tea from 2023, changed to coffee in 2024; juice stated in March, which a correction of July says was wrong.
    W.ann = [
        await writeStatement({ owner: WRITER, published: true, issued: '2023-01-01', who: ANN, value: 'tea' }),
        await writeStatement({ owner: WRITER, published: true, issued: '2024-01-01', who: ANN, kind: 'changes', value: 'coffee' }),
        await writeStatement({ owner: WRITER, published: true, issued: '2024-03-01', who: ANN, value: 'juice' }),
        await writeStatement({ owner: WRITER, published: true, issued: '2024-07-01', who: ANN, kind: 'corrects', wrong: 'juice' }),
    ];
    // Another writer's change of it, which no one else reads.
    W.annPrivate = await writeStatement({ owner: PRIVATE, published: false, issued: '2024-09-01', who: ANN, kind: 'changes', value: 'milk' });
    // Bob's: tea, thirty times, a day apart.
    for (let k = 0; k < 30; k++) W.bob.push(await writeStatement({ owner: WRITER, published: true, issued: dayAfter('2020-01-01', k), who: BOB, value: 'tea' }));
    // Carol's: one statement longer than a reply, and one after it.
    W.carol = [
        await writeStatement({ owner: WRITER, published: true, issued: '2022-05-01', who: CAROL, value: 'tea', statement: LONG_STATEMENT }),
        await writeStatement({ owner: WRITER, published: true, issued: '2022-04-01', who: CAROL, value: 'water' }),
    ];
});
after(async () => { await s?.drop(); });

type Reply = Record<string, unknown>;
async function answered<T>(reply: Promise<unknown>): Promise<T> {
    const got = (await reply) as Reply;
    assert.equal(got.error, undefined, `refused: ${String(got.error)}`);
    return got as T;
}
async function refusal(reply: Promise<unknown>): Promise<string> {
    const got = (await reply) as Reply;
    assert.equal(typeof got.error, 'string', `answered where a refusal was due: ${JSON.stringify(got).slice(0, 300)}`);
    return got.error as string;
}
const weight = (reply: unknown) => JSON.stringify(reply).length;
const recordOf = (id: string) => [SPACE, id] as const;

/** Every page of a unit's history from its first, each reply's cursor handed to the next call; `between` runs after each page but the last. */
async function everyPage(read: StoreRead, record: string, between: (page: number, reply: HistoryReply) => Promise<StoreRead | void> = async () => {}) {
    const pages: HistoryReply[] = [];
    let cursor: unknown;
    let at = read;
    for (let n = 0; n < 100; n++) {
        const page = await answered<HistoryReply>(unitHistory(s.db, at, { record: recordOf(record), ...(cursor === undefined ? {} : { cursor }) }, AT_TODAY));
        assert.ok(weight(page) <= REPLY_CHARACTERS, `a page of ${weight(page)} characters`);
        pages.push(page);
        if (page.complete) return pages;
        assert.ok(page.next_cursor !== undefined, 'a page that is not the last says where the next starts');
        cursor = page.next_cursor;
        at = (await between(n, page)) ?? at;
    }
    return assert.fail('no last page in 100');
}
const idsOf = (pages: readonly HistoryReply[]) => pages.flatMap((p) => p.rows.map((r) => r.id[1]));

// ------------------------------------------------------------------------------------------------------------- history

test('@lesson unit_history: each statement of a unit once, the latest stated first, a page at a time, each with its day, its standing, the days it held a value and what closed it', async () => {
    const pages = await everyPage(AS_READER, W.ann[0]!);
    assert.equal(pages.length, 1);
    const [page] = pages;
    const row = (id: string) => page!.rows.find((r) => r.id[1] === id)!;
    assert.deepEqual([page!.total, page!.returned, page!.complete, page!.unit, page!.day], [4, 4, true, { who: ANN }, TODAY]);
    assert.deepEqual(page!.rows.map((r) => [r.id[1], r.day, r.standing]), [[W.ann[3], '2024-07-01', 'proof'], [W.ann[2], '2024-03-01', 'corrected'],
        [W.ann[1], '2024-01-01', 'front'], [W.ann[0], '2023-01-01', 'earlier']]);
    assert.deepEqual(row(W.ann[0]!).held, { from: '2023-01-01', to: '2023-12-31' }, 'tea held until the day before coffee started');
    assert.deepEqual(row(W.ann[0]!).closed_by, { record: [SPACE, W.ann[1]], document: `doc_${W.ann[1]}`, day: '2024-01-01' });
    assert.deepEqual([row(W.ann[1]!).held, row(W.ann[1]!).closed_by], [{ from: '2024-01-01', to: null }, undefined], 'coffee holds today');
    assert.deepEqual([row(W.ann[2]!).held, row(W.ann[2]!).closed_by], [undefined, { record: [SPACE, W.ann[3]], document: `doc_${W.ann[3]}`, day: '2024-07-01' }],
        'juice never held, its correction named');
    const writing = (r: HistoryRow) => r as HistoryRow & { readonly mine?: boolean; readonly written_at?: string | null };
    assert.ok(page!.rows.every((r) => r.day_is === 'stated' && writing(r).mine === false && writing(r).written_at === r.day), 'each its day as issued, and its writing');
    // Thirty statements: twenty-five, then five, each once, in the order of statement.
    const bob = await everyPage(AS_READER, W.bob[7]!);
    assert.deepEqual([bob.map((p) => [p.returned, p.complete, p.total]), idsOf(bob)], [[[25, false, 30], [5, true, 30]], [...W.bob].reverse()]);
    assert.ok(bob.flatMap((p) => p.rows).every((r) => r.standing === 'front' && r.held?.to === null), 'each holds tea today');
});

// @lesson -- red with a page read by an offset, or by the day alone (storeReads.ts, readUnitHistory, `from`): a statement written between two
// pages before the cursor's place shifts the rest by one, and one of the cursor's own day is read twice or never.
test('@lesson unit_history: a statement written between two pages, newer than the cursor\'s place, is not on that pass and one older is; none doubled or lost', async () => {
    const written: string[] = [];
    try {
        const pages = await everyPage(AS_READER, W.bob[0]!, async (n, reply) => {
            if (n > 0) return;
            const last = reply.rows.at(-1)!;
            // One stated the day after the page's last, one before it, and two on its very day: one whose id sorts before the last's, one after.
            written.push(await writeStatement({ owner: WRITER, published: true, issued: dayAfter(last.day, 1), who: BOB, value: 'tea' }),
                await writeStatement({ owner: WRITER, published: true, issued: dayAfter(last.day, -2), who: BOB, value: 'tea' }),
                await writeStatement({ owner: WRITER, published: true, issued: last.day, who: BOB, value: 'tea', id: '0'.repeat(31) + '1' }),
                await writeStatement({ owner: WRITER, published: true, issued: last.day, who: BOB, value: 'tea', id: 'f'.repeat(32) }));
        });
        const ids = idsOf(pages);
        assert.deepEqual([ids.length, new Set(ids).size], [32, 32], 'each once');
        assert.deepEqual(written.map((id) => ids.includes(id)), [false, true, false, true], 'the newer and the one before on its day not on this pass, the others read');
        assert.deepEqual(ids.filter((id) => W.bob.includes(id)), [...W.bob].reverse(), 'every statement before, in its order');
        assert.equal(pages.at(-1)!.total, 34, 'the last page counts the unit as it holds it then');
    } finally {
        await s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ANY(${written.map((id) => `doc_${id}`)})`;
    }
});

// @lesson -- red with a history's place or its unit keyed by the type's name (storeReads.ts, unitKeyText; tools.ts, the history's cursor):
// a rename between two pages leaves the unit's statements where they were, none doubled or lost.
test('@lesson unit_history: a rename of the type between two pages moves no statement: each once, in its order', async () => {
    const rename = (from: string, to: string) => s.sql.begin(async (tx) => {
        await tx`UPDATE core.record_types SET type_name = ${to} WHERE project_id = ${PROJECT} AND type_name = ${from}`;
        await tx`UPDATE core.memories SET memory_type = ${to}, unit_key = pg_catalog.jsonb_set(unit_key, '{0}', pg_catalog.to_jsonb(${to}::text))
            WHERE project_id = ${PROJECT} AND memory_type = ${from}`;
    });
    try {
        const pages = await everyPage(AS_READER, W.bob[3]!, async (n) => { if (n === 0) await rename(DRINK.typeName, 'beverage'); });
        assert.deepEqual([pages.length, idsOf(pages)], [2, [...W.bob].reverse()]);
        assert.equal((await s.sql`SELECT 1 FROM core.memories WHERE project_id = ${PROJECT} AND memory_type = 'beverage'`).length > 0, true, 'the fixture: renamed');
    } finally {
        await rename('beverage', DRINK.typeName);
    }
});

/** Bob's identity, and another, each one the registry holds; a generation published with them one class, or none. */
async function published(linked: boolean): Promise<number> {
    for (const t of [BOB, BOB_TOO]) {
        const id = t.slice(-17, -1);
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            VALUES (${PROJECT}, ${id}, 'name', 'PERSON', ${id.repeat(4)}) ON CONFLICT DO NOTHING`;
    }
    const links = linked ? [{ id: BOB_TOO.slice(-17, -1), root: BOB.slice(-17, -1) }] : [];
    return s.db.transaction((tx) => publishGeneration(tx, PROJECT, links));
}

// @lesson -- red with a history read at the request's generation whatever its cursor's (storeReads.ts, readUnitHistory, `generation`): a
// cursor of a generation kept reads on at it, unmarked; and with the generation gone the read refused or begun again, or left unmarked.
test('@lesson unit_history: a generation turning over: a cursor\'s generation kept, the pages read on at it; gone, the read continues at the request\'s from the cursor\'s place, the unit\'s change said, none doubled or lost', async () => {
    const first = await published(true);
    const at = (generation: number): StoreRead & { readonly generation: number } => ({ ...AS_READER, generation });
    const page = (generation: number, cursor?: unknown) => answered<HistoryReply>(unitHistory(s.db, at(generation), { record: recordOf(W.bob[0]!),
        ...(cursor === undefined ? {} : { cursor }) }, AT_TODAY));
    const one = await page(first);
    assert.deepEqual([one.returned, one.next_cursor?.[2], one.unit_changed], [25, first, undefined]);
    const second = await published(true);
    // Kept, one newer published: read on at its own, unmarked, its cursor its own.
    const kept = await page(second, one.next_cursor);
    assert.deepEqual([kept.returned, kept.complete, kept.unit_changed], [5, true, undefined]);
    assert.deepEqual(idsOf([one, kept]), [...W.bob].reverse());
    // Gone: two newer, published past the time one is kept.
    const two = await page(second);
    await published(false);
    await published(false);
    await s.sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${PROJECT}`;
    const current = await published(false);
    assert.equal((await s.sql`SELECT 1 FROM core.identity_generations WHERE project_id = ${PROJECT} AND generation = ${second}`).length, 0, 'the fixture: gone');
    const moved = await page(current, two.next_cursor);
    assert.deepEqual([moved.returned, moved.complete, moved.unit_changed, typeof moved.changed_note], [5, true, true, 'string']);
    assert.deepEqual(idsOf([two, moved]), [...W.bob].reverse(), 'from the cursor\'s place: none doubled, none lost');
    // A cursor of no generation the project ever kept reads on the same way, marked.
    const forged = await page(current, [two.next_cursor![0], two.next_cursor![1], current + 1_000]);
    assert.deepEqual([idsOf([forged]), forged.unit_changed], [idsOf([moved]), true]);
    // A statement in parts reads on from its place too, its parts kept: the row is the one it was, its generation's gone.
    const long = await answered<HistoryReply>(unitHistory(s.db, at(current), { record: recordOf(W.carol[0]!) }, AT_TODAY));
    await published(false);
    await published(false);
    await s.sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${PROJECT}`;
    const last = await published(false);
    const rest = await answered<HistoryReply>(unitHistory(s.db, at(last), { record: recordOf(W.carol[0]!), cursor: long.next_cursor }, AT_TODAY));
    assert.deepEqual([long.part?.from, rest.part?.from, rest.part?.restarted, rest.part_gone, rest.unit_changed], [0, long.part!.text.length, undefined, undefined, true]);
});

// @lesson -- red with a history's page formed at a generation its statement no longer finds (storeReads.ts, readUnitHistory's guard,
// generationHeld's `chosen`): the members of a class of that generation read as units of their own, the page complete without them; and with
// the guard reading the request's generation, or the request's read in place of a cursor's, a page a cursor's kept generation forms refused.
test('@lesson unit_history: a page is formed at the generation its one statement chose -- a cursor\'s while the project keeps it, whatever became of the request\'s -- and refused GB013 where the one it chose is gone, never formed at none', async () => {
    const too: string[] = [];
    try {
        // Statements of Bob's other identity, older than his first page's, written in three scripts: his unit's, on the page after it, while a
        // generation holds the two one class.
        for (const [n, statement] of [`${BOB_TOO} 喜欢喝茶。`, `${BOB_TOO} προτιμά τσάι.`, `${BOB_TOO} prefers tea.`].entries()) {
            too.push(await writeStatement({ owner: WRITER, published: true, issued: dayAfter('2019-12-01', n), who: BOB_TOO, value: 'tea', statement }));
        }
        const at = (generation: number): StoreRead & { readonly generation: number } => ({ ...AS_READER, generation });
        // A page read as a value: its reply, or the code of the failure that refused it.
        const page = (generation: number, cursor?: unknown) => unitHistory(s.db, at(generation), { record: recordOf(W.bob[0]!), ...(cursor === undefined ? {} : { cursor }) },
            AT_TODAY).then((reply) => reply as HistoryReply, (error: unknown) => failureCode(error));
        const shown = (reply: HistoryReply | string | null) => (reply !== null && typeof reply === 'object' ? [reply.returned, reply.complete, reply.unit_changed] : reply);
        const first = await published(true);
        const one = await page(first) as HistoryReply;
        assert.deepEqual([one.total, one.returned, one.next_cursor?.[2]], [33, 25, first], 'the fixture: the class whole at its generation');
        // The request's own generation retired by a publication, as past the time one is kept: its next page refused, and a first page.
        const second = await published(true);
        await published(true);
        await s.sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${PROJECT}`;
        await published(true);
        assert.equal((await s.sql`SELECT 1 FROM core.identity_generations WHERE project_id = ${PROJECT} AND generation = ${first}`).length, 0, 'the fixture: gone');
        assert.deepEqual([shown(await page(first, one.next_cursor)), shown(await page(first))], ['GB013', 'GB013'], 'the request\'s generation gone');
        // A cursor of a generation the project never kept, the request's gone: the one chosen, the request's, refused.
        assert.equal(shown(await page(first, [one.next_cursor![0], one.next_cursor![1], first + 1_000])), 'GB013', 'the cursor\'s never kept, the request\'s gone');
        // A cursor of a generation kept, the request's gone: read on at the cursor's, unmarked, each statement once.
        const two = await page(second) as HistoryReply;
        const kept = await page(first, two.next_cursor);
        assert.deepEqual(shown(kept), [8, true, undefined], 'the cursor\'s generation kept, the request\'s gone');
        assert.deepEqual(idsOf([two, kept as HistoryReply]).sort(), [...W.bob, ...too].sort(), 'none doubled, none lost');
    } finally {
        await s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ANY(${too.map((id) => `doc_${id}`)})`;
    }
});

// @lesson -- red with a statement past a reply's characters shown whole or cut (tools.ts, unitHistory through pageOf): it holds that a
// statement no reply holds comes in parts, each reply within its characters, the parts joined the row as written, the next row after it.
test('@lesson unit_history: within 12,000 characters, a statement longer than a reply in parts, joined the row as written, the statement after it next; the parts kept as shown once joined', async () => {
    const replies: HistoryReply[] = [];
    let cursor: unknown;
    const shown = new ShownRows();
    for (let n = 0; n < 10; n++) {
        const reply = await answered<HistoryReply>(unitHistory(s.db, AS_READER, { record: recordOf(W.carol[1]!), ...(cursor === undefined ? {} : { cursor }) }, AT_TODAY));
        assert.ok(weight(reply) <= REPLY_CHARACTERS, `a reply of ${weight(reply)} characters`);
        keepShown(reply, shown);
        replies.push(reply);
        if (reply.complete) break;
        cursor = reply.next_cursor;
    }
    const parts = replies.filter((r) => r.part !== undefined).map((r) => r.part!);
    assert.ok(parts.length >= 2, `${parts.length} parts`);
    const joined = JSON.parse(parts.map((p) => p.text).join('')) as HistoryRow;
    assert.deepEqual([joined.id[1], joined.statement, parts[0]!.characters], [W.carol[0], LONG_STATEMENT, weight(joined)]);
    assert.ok(parts.every((p, i) => (i === 0 ? p.from === 0 : p.from === parts[i - 1]!.from + parts[i - 1]!.text.length)), 'each part from where the one before ended');
    assert.deepEqual([replies.at(-1)!.rows.map((r) => r.id[1]), replies.at(-1)!.complete], [[W.carol[1]], true], 'the statement after it, then complete');
    assert.ok(replies.slice(0, -1).every((r) => r.complete === false && r.total === 2), 'none complete before the last');
    assert.deepEqual(shown.rows.map((r) => (r.kind === 'record' ? r.memoryId : null)).sort(), [...W.carol].sort(), 'the long statement shown once its parts are joined');
});

// @lesson -- red with a history's statements read under no rule, or a closer, a count or a standing of what the reader may not read
// (storeReads.ts, frontOfUnit's readable records): another writer's private change reaches the reader in no row, no count and no mark.
test('@lesson unit_history: a statement the reader may not read reaches nothing of hers: no row, no count, no mark on another, no closer; its writer reads it', async () => {
    const theirs = await answered<HistoryReply>(unitHistory(s.db, AS_READER, { record: recordOf(W.ann[0]!) }, AT_TODAY));
    const own = await answered<HistoryReply>(unitHistory(s.db, AS_PRIVATE, { record: recordOf(W.ann[0]!) }, AT_TODAY));
    const standing = (reply: HistoryReply, id: string) => reply.rows.find((r) => r.id[1] === id)?.standing;
    assert.deepEqual([theirs.total, theirs.rows.some((r) => r.id[1] === W.annPrivate), standing(theirs, W.ann[1]!)], [4, false, 'front']);
    assert.ok(!JSON.stringify(theirs).includes(W.annPrivate) && !JSON.stringify(theirs).includes('milk'), 'no word of it');
    assert.deepEqual([own.total, standing(own, W.annPrivate), standing(own, W.ann[1]!)], [5, 'front', 'challenged'], 'the control: its writer reads it, another\'s change challenged');
    // Named by the statement she may not read: as if none were there.
    const refused = await refusal(unitHistory(s.db, AS_READER, { record: recordOf(W.annPrivate) }, AT_TODAY));
    assert.equal(refused, await refusal(unitHistory(s.db, AS_READER, { record: recordOf('f'.repeat(32)) }, AT_TODAY)), 'the refusal of a record no one wrote');
});

test('@lesson unit_history: a call it cannot read whole is refused by its member: a record of no Space of the read\'s or of no id\'s form, a cursor of another tool\'s or of no day, a key it does not read', async () => {
    // A call the tool lets through to the store is answered or thrown there, never refused by its member: either is held as no refusal.
    const at = (call: Record<string, unknown>) => refusal(unitHistory(s.db, AS_READER, call, AT_TODAY).catch((error: unknown) => ({ thrown: String(error) })));
    for (const record of [[ELSEWHERE, W.ann[0]], [SPACE], W.ann[0], [SPACE, 'a record'], [SPACE, 'A'.repeat(32)]]) assert.match(await at({ record }), /^"record" takes/, JSON.stringify(record));
    const one = await answered<HistoryReply>(unitHistory(s.db, AS_READER, { record: recordOf(W.bob[0]!) }, AT_TODAY));
    // A records cursor, a type's id, a unit's digest and a generation; an identity's records', a record's id.
    for (const cursor of [[typeId, md5('a unit'), 0], [SPACE, W.bob[0]], [one.next_cursor![0], SPACE, 0], [9_000_000, W.bob[0], 0], [one.next_cursor![0], W.bob[0], -1]]) {
        assert.match(await at({ record: recordOf(W.bob[0]!), cursor }), /^"cursor" takes/, JSON.stringify(cursor));
    }
    assert.match(await at({ record: recordOf(W.bob[0]!), type: DRINK.typeName }), /unknown key "type"/);
    assert.match(await at({}), /^"record" takes/);
});

// @lesson -- red with a day of no form bound by a statement (storeReads.ts, readUnitHistory's and standingsNames' checks): the read is refused
// by its own reason before any statement, never by the database's.
test('@lesson the reads refuse a day of no form, a page past its bounds or two places before any statement', async () => {
    const history = { ...AS_READER, day: TODAY, generation: 0, record: [SPACE, W.bob[0]!] as const, rows: 25 };
    for (const [what, read] of [
        ['a history at a day of no form', () => readUnitHistory(s.db, { ...history, day: 'today' })], ['a history from a place of no day', () => readUnitHistory(s.db, { ...history, after: ['then', W.bob[0]!] })],
        ['a history after a place and at one', () => readUnitHistory(s.db, { ...history, after: [TODAY, W.bob[0]!], at: [TODAY, W.bob[0]!] })],
        ['a history of no row a page', () => readUnitHistory(s.db, { ...history, rows: 0 })], ['a record of no id', () => readUnitHistory(s.db, { ...history, record: [SPACE] as never })],
        ['records whose standings are read at a day of no form', () => readCountedRecords(s.db, { ...AS_READER, mentions: ANN, standingsAt: '11/12/2026' })],
        ['a traversal whose standings are read at a day of no form', () => readTraversal(s.db, { ...AS_READER, start: ANN, depth: 1, cap: 60, participants: 12, standingsAt: '' })],
    ] as const) await assert.rejects(read(), InvalidCandidateQuery, what);
    assert.equal((await readUnitHistory(s.db, history)).total, 30, 'the control');
});

// @lesson -- red with a history's reply kept as no read (answer/reads.ts, readOf): an answer resting on its rows rests on nothing read.
test('@lesson a history read to its last page is a whole read an answer may rest on; read on its first page alone, a partial one named by its call', async () => {
    const pages = await everyPage(AS_READER, W.bob[0]!);
    const set = { set: { read: 'unit_history', conditions: { record: [SPACE, W.bob[0]!] } }, lines: {} };
    const asked = { record: [SPACE, W.bob[0]!] };
    const row = { spaceId: SPACE, recordId: pages[0]!.rows[0]!.id[1] };
    const first = new ReadLedger([]);
    first.keep(1, 'unit_history', asked, pages[0], set);
    assert.deepEqual([first.restOf({ text: 'Tea.', rows: [row] }).complete, first.restOf({ text: 'Tea.', rows: [row] }).partialReads],
        [false, [{ step: 1, tool: 'unit_history', why: 'not_complete', call: asked }]]);
    first.keep(2, 'unit_history', { ...asked, cursor: pages[0]!.next_cursor }, pages[1], set);
    assert.deepEqual([first.restOf({ text: 'Tea.', rows: [row] }).complete, first.restOf({ text: 'Tea.', rows: [row] }).partialReads], [true, []]);
});

// @lesson -- red with the agent's tools naming no history (answer/tools.ts, the call's switch): a step that calls it is told the tool is unknown.
test('@lesson the agent calls unit_history as an outside agent does: its reply, its rows kept as shown, the set it read told', async () => {
    const tools = agentTools({
        db: s.db, read: AS_READER, ledger: { results: new Map(), writes: new Map(), documents: new Map(), lines: new Map(), next: () => 1 }, signal: new AbortController().signal,
        vectors: { embed: async () => null, embeddingModel: 'TEST-embedding', project: { id: PROJECT, incarnation: 'TEST' }, registryGeneration: 0 },
        computation: { run: async () => ({}), deps: { budgetMs: () => 60_000 } as never }, day: todayOf(AT_TODAY),
    });
    const { reply, set } = await tools.call('unit_history', { record: [SPACE, W.ann[0]!] }, []);
    assert.equal((reply as { readonly error?: string }).error, undefined, 'a tool of the agent\'s');
    const read = reply as HistoryReply;
    assert.deepEqual([read.total, read.rows.map((r) => r.id[1]), set], [4, [...W.ann].reverse(), { read: 'unit_history', conditions: { record: [SPACE, W.ann[0]!] } }]);
    assert.ok(read.rows.every((r) => typeof (r as { readonly written?: unknown }).written === 'string'), 'each row\'s writing the model\'s label');
    assert.deepEqual(tools.shown.rows.map((r) => (r.kind === 'record' ? r.memoryId : null)).sort(), [...W.ann].sort(), 'its rows kept as shown');
});

// @lesson -- red with an agent's tool reading the clock's day where its request took one (search/tools.ts, todayOf; answer/tools.ts, the
// options' day): a tool its request called past midnight read the next day, its reply's standings another day's than its prompt's.
test('@lesson an agent\'s tools read at the day its request took, whatever the clock reads by then: unit_history\'s reply at it, the clock past midnight', async () => {
    const PAST_MIDNIGHT = Date.parse(`${TODAY}T23:00:00Z`) + 2 * 3_600_000;
    const tools = (day: string | undefined) => agentTools({
        db: s.db, read: AS_READER, ledger: { results: new Map(), writes: new Map(), documents: new Map(), lines: new Map(), next: () => 1 }, signal: new AbortController().signal,
        vectors: { embed: async () => null, embeddingModel: 'TEST-embedding', project: { id: PROJECT, incarnation: 'TEST' }, registryGeneration: 0 },
        computation: { run: async () => ({}), deps: { budgetMs: () => 60_000 } as never }, day: day ?? todayOf({ now: () => PAST_MIDNIGHT }),
    });
    const dayOf = async (day: string | undefined) => ((await tools(day).call('unit_history', { record: [SPACE, W.ann[0]!] }, [])).reply as HistoryReply).day;
    assert.deepEqual([await dayOf(TODAY), await dayOf(undefined)], [TODAY, todayOf({ now: () => PAST_MIDNIGHT })], 'the request\'s day; the control, the clock\'s');
    assert.notEqual(TODAY, todayOf({ now: () => PAST_MIDNIGHT }), 'the clock past midnight');
});

// ------------------------------------------------------------------------------------------------------------- the marks

// @lesson -- red with a list's records shown with no standing, or with one read under no rule (storeReads.ts, readCountedRecords' and
// readTraversal's standings): each record of an identity's list and of a graph's step says where it stands in its unit; another writer's
// private change marks no record of another reader's.
test('@lesson entity\'s records and the graph\'s steps mark each record with where it stands in its unit today -- in front, earlier, corrected --, under the reader\'s rule', async () => {
    const expected = { [W.ann[0]!]: 'earlier', [W.ann[1]!]: 'front', [W.ann[2]!]: 'corrected', [W.ann[3]!]: 'proof' };
    const listed = async (read: StoreRead) => Object.fromEntries((await answered<{ records: Array<{ id: [string, string]; standing?: string }> }>(
        entity(s.db, read, { tag: ANN, list: 'records' }, AT_TODAY))).records.map((r) => [r.id[1], r.standing]));
    const stepped = async (read: StoreRead) => Object.fromEntries((await answered<GraphReply>(graph(s.db, read, { start: ANN }, AT_TODAY))).hops[0]!.shown
        .map((e: Edge) => [e.record[1], e.standing]));
    assert.deepEqual([await listed(AS_READER), await stepped(AS_READER)], [expected, expected]);
    const own = { ...expected, [W.ann[1]!]: 'challenged', [W.annPrivate]: 'front' };
    assert.deepEqual([await listed(AS_PRIVATE), await stepped(AS_PRIVATE)], [own, own], 'the control: its writer reads her change, which challenges coffee');
    // A day before the change: tea in front, coffee planned, as the caller's today reads it.
    const before = { now: () => Date.parse('2023-06-01T12:00:00Z') };
    const then = Object.fromEntries((await answered<{ records: Array<{ id: [string, string]; standing?: string }> }>(entity(s.db, AS_READER, { tag: ANN, list: 'records' }, before)))
        .records.map((r) => [r.id[1], r.standing]));
    assert.deepEqual([then[W.ann[0]!], then[W.ann[1]!]], ['front', 'planned']);
});

// @lesson -- red with the counts of records read over every record the reader may read (storeReads.ts, recordsCounts' `bound`): the counts
// of an identity's records read its records alone, whatever else the project holds.
test('@lesson the counts beside a page of records read the rows the filter\'s own conditions hold, never the rest of the reader\'s records', async () => {
    type Node = { 'Relation Name'?: string; 'Actual Rows'?: number; 'Actual Loops'?: number; 'Rows Removed by Filter'?: number; 'Rows Removed by Index Recheck'?: number; Plans?: Node[] };
    const nodes = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(nodes)];
    // A crowd of another person's records in the reader's Space, which the counts of Carol's have no reason to read.
    const CROWD = 3_000;
    const crowd = PERSON(0xf6);
    await s.sql`INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
        SELECT ${PROJECT}, pg_catalog.substr(pg_catalog.md5('crowd' || i), 17, 16), 'family', ${SPACE}, pg_catalog.md5('crowd' || i), 'TEST'
        FROM pg_catalog.generate_series(1, ${CROWD}) AS i`;
    // The crowd on one document of its writer's, as a typed record rides on its document.
    await documentAtThirdStage(s.sql, { projectId: PROJECT, clusterId: SPACE, ownerKind: 'subject', ownerId: WRITER }, 'crowd', { published: true },
        (tx, d) => tx`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, type_version, type_id, content, extracted_fields,
                tags, entity_anchors, tier3_ns, space_publication, document_id, document_version, source_fingerprint, passage_ordinal, erasure_mark)
            SELECT ${PROJECT}, ${SPACE}, pg_catalog.md5('crowd' || i), 'subject', ${WRITER}, ${DRINK.typeName}, 1, ${typeId}, ${`${crowd} prefers tea.`},
                pg_catalog.jsonb_build_object('who', ${crowd}::text, 'value', 'tea'), ARRAY[${crowd}::text], ARRAY[${crowd}::text], pg_catalog.substr(pg_catalog.md5('crowd' || i), 17, 16),
                pg_catalog.jsonb_build_object('version', 1, 'audience', 'space', 'projectId', ${PROJECT}::text, 'clusterId', ${SPACE}::text, 'ownerId', ${WRITER}::text,
                    'memoryId', pg_catalog.md5('crowd' || i), 'sourceDigest', ${digest}::text),
                ${d.document_id}, 1, ${d.source_fingerprint}, 1, 0
            FROM pg_catalog.generate_series(1, ${CROWD}) AS i`.then(() => undefined));
    try {
        await s.sql`ANALYZE core.memories`;
        const [statement] = await sentAllBy(s, (db) => readCountedRecords(db, { ...AS_READER, mentions: CAROL, take: { rows: 25 } }));
        const [row] = await s.sql.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY OFF, FORMAT JSON) ${statement!.sql}`, [...statement!.params] as never[]);
        const read = nodes((row!['QUERY PLAN'] as Array<{ Plan: Node }>)[0]!.Plan).filter((node) => node['Relation Name'] === 'memories')
            .map((node) => ((node['Actual Rows'] ?? 0) + (node['Rows Removed by Filter'] ?? 0) + (node['Rows Removed by Index Recheck'] ?? 0)) * (node['Actual Loops'] ?? 1));
        assert.ok(read.length === 2 && read.every((rows) => rows < CROWD), `rows read of core.memories by each scan: ${JSON.stringify(read)}`);
        const counted = await readCountedRecords(s.db, { ...AS_READER, mentions: CAROL });
        assert.deepEqual([counted.counts.matching, (await readCountedRecords(s.db, { ...AS_READER, mentions: crowd })).counts.matching], [W.carol.length, CROWD],
            'the controls: hers counted, and the crowd readable');
    } finally {
        await s.sql`DELETE FROM core.memories WHERE project_id = ${PROJECT} AND tags = ARRAY[${crowd}::text]`;
        await s.sql`DELETE FROM core.tier3_namespaces WHERE project_id = ${PROJECT} AND masked_by = 'TEST' AND memory_id = ANY(SELECT pg_catalog.md5('crowd' || i) FROM pg_catalog.generate_series(1, ${CROWD}) AS i)`;
    }
});

// @lesson -- red with a history, or a list's or a graph's standings, read in a statement of its own (tools.ts, unitHistory; storeReads.ts,
// standingsBeside), and with a history's generation checked in one of its own (readUnitHistory's guard): a page of a history costs one
// statement, the marks none.
test('@lesson a page of a history is one statement, from a cursor of a generation gone too; the marks cost the lists and the graph no statement', async () => {
    const counted = async (run: Parameters<typeof sentAllBy>[1]) => (await sentAllBy(s, run)).length;
    const first = await answered<HistoryReply>(unitHistory(s.db, AS_READER, { record: recordOf(W.bob[0]!) }, AT_TODAY));
    // A request at a generation the project keeps, with a cursor of one it never kept: read on at the request's from the cursor's place.
    const held = { ...AS_READER, generation: await published(false) };
    const cursor = [first.next_cursor![0], first.next_cursor![1], held.generation + 1_000];
    const control = await answered<HistoryReply>(unitHistory(s.db, held, { record: recordOf(W.bob[0]!), cursor }, AT_TODAY));
    assert.deepEqual([control.returned, control.unit_changed], [5, true], 'the control: the request\'s generation kept, the cursor\'s never');
    const costs = [
        await counted((db) => unitHistory(db, AS_READER, { record: recordOf(W.bob[0]!) }, AT_TODAY)),
        await counted((db) => unitHistory(db, AS_READER, { record: recordOf(W.bob[0]!), cursor: first.next_cursor }, AT_TODAY)),
        await counted((db) => unitHistory(db, held, { record: recordOf(W.bob[0]!), cursor }, AT_TODAY)),
        await counted((db) => entity(db, AS_READER, { tag: ANN, list: 'records' }, AT_TODAY)),
        await counted((db) => graph(db, AS_READER, { start: ANN }, AT_TODAY)),
    ];
    assert.deepEqual(costs, [1, 1, 1, 1, 2]);
});

// ------------------------------------------------------------------------------------------------------------- an erasure

/** The masker's rewrite of texts that hold her by her tag alone: nothing in clear to rewrite. */
const byTagAlone: ClearFormsRewrite = async (texts) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));

// @lesson -- red with a history read past an erasure through rows the erasure left (storeErasure.ts, erasePerson; storeReads.ts,
// readUnitHistory): her statements are gone with her, and a statement of another's unit that names her is read rewritten.
test('@lesson unit_history after a person\'s erasure: her records gone, her unit named by none; another\'s statement that named her rewritten, still of its unit', async () => {
    const DAN = PERSON(0xe5);
    const hers = [await writeStatement({ owner: WRITER, published: true, issued: '2025-01-01', who: HER, value: 'tea' }),
        await writeStatement({ owner: WRITER, published: true, issued: '2025-02-01', who: HER, kind: 'changes', value: 'cider' })];
    const dans = [await writeStatement({ owner: WRITER, published: true, issued: '2025-03-01', who: DAN, value: 'tea', also: [HER] }),
        await writeStatement({ owner: WRITER, published: true, issued: '2025-04-01', who: DAN, kind: 'changes', value: 'coffee' })];
    const before = await answered<HistoryReply>(unitHistory(s.db, AS_READER, { record: recordOf(dans[1]!) }, AT_TODAY));
    assert.ok(JSON.stringify(before).includes(HER) && (await answered<HistoryReply>(unitHistory(s.db, AS_READER, { record: recordOf(hers[0]!) }, AT_TODAY))).total === 2,
        'the fixture: she is named, and her unit read');
    await erasePerson(s.db, { projectId: PROJECT, tags: [HER], erasureKeys: [], pieceKeys: [] }, byTagAlone);
    for (const id of hers) assert.match(await refusal(unitHistory(s.db, AS_READER, { record: recordOf(id) }, AT_TODAY)), /^"record" names no record/, 'hers gone');
    const after = await answered<HistoryReply>(unitHistory(s.db, AS_READER, { record: recordOf(dans[1]!) }, AT_TODAY));
    assert.deepEqual([after.total, after.rows.map((r) => [r.id[1], r.standing])], [2, [[dans[1], 'front'], [dans[0], 'earlier']]], 'Dan\'s unit whole');
    assert.ok(!JSON.stringify(after).includes(HER), 'no word of her');
});
