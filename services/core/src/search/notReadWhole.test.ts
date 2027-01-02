// What the records tool says of the text its records were not read from (tools.ts, unreadSaid; storeReads.ts, notReadWhole): of every document
// within a read's reach that its third stage read only in part, or not at all since a type proposed for it was refused, how many they are, their
// sections and the first of them, with what a reader does; and, where there is none, nothing, whatever else gave no record, nor of a type that
// typed writes alone fill, of which no document gives a record. On an invented project, a memory said a document, its residue written as a stage's.
// Every value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spacePublicationOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import type { StoreRead } from '../repositories/storeReads.ts';
import { rowsRead } from '../repositories/testing/memoriesRead.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { sentAllBy } from '../repositories/testing/vectorPlans.ts';
import { recordTypes } from '../schema/index.ts';
import { RECORDS_PAGE, REPLY_CHARACTERS, records, type NotReadWholeShown, type RecordsReply, type ToolCall, type ToolOptions } from './tools.ts';
import { documentAtThirdStage } from '../../../../tools/tests/testing/recordDocument.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-unread';
const [WREN, FERN, QUILL] = ['wren', 'fern', 'quill'];
const DAY = '2026-12-01';
/** The type of the records: what holds of an organization, by its attribute, a value a unit. */
const FACT = 'organization_fact';
const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
const person = (n: number) => `[PERSON_${hex(n, 16)}]`;
/** What a third stage left of a document, its sections read whole but those named, and the types proposed for it that were refused, by why. */
type Left = { readonly sections: number; readonly unread?: number; readonly saturated?: number; readonly typesRefused?: Readonly<Record<string, number>> };
/** A document as a lesson writes it: what was left of it, whose it is, the gates of the fair it states a fact of, a unit each, the fact and its participant's role. */
type Written = { readonly left?: Left; readonly owner?: string; readonly published?: boolean; readonly gates?: number; readonly fact?: (gate: number) => string;
    readonly role?: (gate: number) => string; readonly columns?: Record<string, unknown> };

let spaces = 0;
/** A Space of its own for a lesson: what it holds is that lesson's alone. Ids of one length, so that a reply of one weighs what another's does. */
async function space(id = `space-unread-${String(++spaces).padStart(3, '0')}`): Promise<string> {
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${id}, 'A Space')`;
    return id;
}

/** A document of a Space at its third stage, and the records of its gates' facts; its id. */
async function write(clusterId: string, key: string, { left = { sections: 1 }, owner = WREN, published = true, gates = 0, fact = () => 'open', role = () => 'keeper', columns = {} }: Written = {}): Promise<string> {
    const [type] = await s.sql<Array<{ type_id: string }>>`SELECT type_id FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = ${FACT} AND version = 1`;
    const id = await documentAtThirdStage(s.sql, { projectId: PROJECT, clusterId, ownerKind: 'subject', ownerId: owner }, `${clusterId} ${key}`, { published }, async (tx, document) => {
        for (let gate = 0; gate < gates; gate++) {
            const memoryId = hex(Number.parseInt(document.document_id.slice(4, 14), 16) * 1_000 + gate, 32);
            const [words, who] = [{ organization: 'The fair', attribute: `gate ${hex(gate, 3)}` }, person(gate + 1)];
            const fields = { ...words, value: fact(gate) };
            const publication = published ? spacePublicationOf({ projectId: PROJECT, clusterId, ownerId: owner, memoryId, sourceDigest: 'c'.repeat(64) }) : null;
            await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: PROJECT, ns: memoryId.slice(-16), owner_kind: 'family', cluster_id: clusterId, memory_id: memoryId, masked_by: 'TEST' })}`;
            await tx`INSERT INTO core.memories ${tx({ ...document, project_id: PROJECT, cluster_id: clusterId, memory_id: memoryId, owner_kind: 'subject', owner_id: owner, memory_type: FACT,
                type_version: 1, type_id: type!.type_id, source: 'said', content: `${who} keeps a gate.`, extracted_fields: tx.json(fields), unit_key: tx.json([FACT, [], words]), tags: [who],
                entity_anchors: [who], space_publication: publication === null ? null : tx.json(publication as never), tier3_ns: memoryId.slice(-16) })}`;
            await tx`INSERT INTO core.record_participants ${tx({ project_id: PROJECT, cluster_id: clusterId, memory_id: memoryId, ordinal: 1, participant: who, role: role(gate) })}`;
        }
    });
    await leave(id, left);
    if (Object.keys(columns).length > 0) await s.sql`UPDATE core.documents SET ${s.sql(columns)} WHERE project_id = ${PROJECT} AND document_id = ${id}`;
    return id;
}
/** What a third stage left of a document, written over what it had. */
const leave = (id: string, left: Left) => s.sql`UPDATE core.documents SET records_residue = records_residue || ${s.sql.json(left)} WHERE project_id = ${PROJECT} AND document_id = ${id}`;

/** A reader's read of some Spaces, narrowed as its call asks. */
const reach = (clusterIds: readonly string[], subject = QUILL, filters: StoreRead['filters'] = undefined): StoreRead =>
    ({ reader: { kind: 'subject', subject: subject! } satisfies MemoryReader, scope: { projectId: PROJECT, clusterIds }, ...(filters === undefined ? {} : { filters }) });
/** A read of the facts, or of the call's own type, at one day: a reply that is no refusal. */
async function read(store: StoreRead, call: ToolCall = {}, options: ToolOptions = {}): Promise<RecordsReply> {
    const reply = await records(s.db, store, { type: FACT, ...call }, { day: DAY, ...options });
    assert.ok(!('error' in reply) && reply.type !== 'table_line', JSON.stringify(reply));
    return reply as RecordsReply;
}
/** The documents a reply names of those not read whole, none where it says nothing of any. */
const named = ({ documents_not_read_whole: short }: RecordsReply) => (short === undefined ? undefined : (short as Extract<NotReadWholeShown, { sections: number }>).first);
/** A reply less what it says of the documents not read whole. */
const lessTold = ({ documents_not_read_whole: _short, unread_note: _note, ...rest }: RecordsReply) => rest;
const NOTE = 'some documents in reach were read only in part for their records, or not at all; nobody knows whether anything of this type is missing, and the counts are of the records there are: look with "search" and "read" before saying that a total is whole';

before(async () => {
    s = await createScratchDatabase();
    for (const user of [WREN, FERN, QUILL]) await s.sql`INSERT INTO core.users (subject) VALUES (${user!})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${WREN!}, 'Unread')`;
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: PROJECT })));
});
after(async () => { await s?.drop(); });

// @lesson -- red with a document told of by the records of the set that are its own (storeReads.ts, notReadWhole), or only beside a set that holds one: a
// document no record came of leaves the count short, and an empty set is as short as any.
test('@lesson records: a document whose text was not read whole for its records is told of, its sections unread and those read in part counted, though no record came of it', async () => {
    const here = await space();
    await write(here, 'whole', { gates: 1 });
    const whole = await read(reach([here]));
    assert.deepEqual([whole.rows.length, whole.documents_not_read_whole, whole.unread_note], [1, undefined, undefined], 'the control: every section read whole');
    const short = await write(here, 'short', { left: { sections: 12, unread: 4, saturated: 1 } });
    const told = { documents_not_read_whole: { documents: 1, sections: 12, unread: 4, in_part: 1, first: [short] }, unread_note: NOTE };
    assert.deepEqual(await read(reach([here])), { ...whole, ...told }, 'beside the rows, none of them its own');
    const none = await read(reach([here]), { type: 'agreement' });
    assert.deepEqual(none, { ...lessTold(none), ...told, empty: 'the memory holds no record of this type', rows: [] }, 'beside a set of none');
});

// @lesson -- red with anything said, or a member moved, where every section was read whole (storeReads.ts, notReadWhole; tools.ts, records); and red with a document
// told of because nothing was read of it, whatever the reason: a project's short memories, no type chosen for most of them, on its every set for ever. Two replies
// written out, of a set and of one that other notes qualify.
test('@lesson records: where every section was read whole, a reply says nothing of it, to the byte; nor among memories for which no type was chosen, whose sections are all unread', async () => {
    const here = await space('space-read-whole');
    await write(here, 'whole', { gates: 2, fact: (gate) => ['open', 'shut'][gate]! });
    await write(here, 'another', { left: { sections: 8 }, gates: 1, fact: () => 'open' });
    const qualified = { where: { participant: person(1), role: 'guest', document_in: ['2026-11-01', '2026-11-30'] } };
    const replies = async () => [JSON.stringify(await read(reach([here]))), JSON.stringify(await read(reach([here]), qualified))];
    const written = [
        '{"type":"organization_fact","returned":2,"complete":true,"day":"2026-12-01","rows":[{"unit":{"attribute":"gate 000","organization":"The fair"},'
            + '"front":{"value":[{"value":"open","day":"2026-11-16","day_is":"stated","said_by":[{"id":["space-read-whole","00000000000000000002e16d30b845a8"],'
            + '"written_at":"2026-11-16","order":1,"source":"said","speaker":"person","mine":false,"app":null,"host":null,"version":1},{"id":["space-read-whole",'
            + '"0000000000000000000339a405af8260"],"written_at":"2026-11-16","order":1,"source":"said","speaker":"person","mine":false,"app":null,"host":null,"version":1}]}]},'
            + '"since":{"value":"2026-11-16"},"sources":1,"next_change":null},{"unit":{"attribute":"gate 001","organization":"The fair"},"front":{"value":[{"value":"shut",'
            + '"day":"2026-11-16","day_is":"stated","said_by":[{"id":["space-read-whole","00000000000000000002e16d30b845a9"],"written_at":"2026-11-16","order":1,"source":"said",'
            + '"speaker":"person","mine":false,"app":null,"host":null,"version":1}]}]},"since":{"value":"2026-11-16"},"sources":1,"next_change":null}]}',
        '{"type":"organization_fact","total":0,"returned":0,"complete":true,"day":"2026-12-01","no_document_day":0,'
            + '"period_note":"a record whose period, or whose document\'s day, is unknown is counted apart, never inside: the set may be incomplete by that many; a period stated with no last day is read up to today, 2026-12-01, never past it",'
            + '"roles_written":[{"role":"keeper","records":2}],"roles_total":1,"roles_note":"a role is matched as written, case aside: these are the roles the records write,'
            + ' the most written first; another spelling is another role","empty":"no unit of this type matches","rows":[]}',
    ];
    assert.deepEqual(await replies(), written);
    for (const thanks of Array.from({ length: 30 }, (_, i) => `ok, thanks, ${i}`)) await write(here, thanks, { left: { sections: 1, unread: 1 } });
    await write(here, 'written with its project\'s records off', { left: { sections: 12, unread: 12 } });
    assert.deepEqual(await replies(), written);
});

// @lesson -- red with more left out than a document that nothing was read of with no type refused (schema/core-hierarchy.ts, recordsShort): with one whose proposed type was
// refused, though its text states a fact of a kind the catalog lacks; or with one that left a section alone of nine, or all of them but one.
test('@lesson records: a document none of whose sections was read since a type proposed for it was refused is told of, and so is one that left any of its sections, one of nine or all but one', async () => {
    const here = await space();
    const refused = await write(here, 'a type refused', { left: { sections: 1, unread: 1, typesRefused: { holds_tag: 1 } } });
    const one = await write(here, 'eight of nine read', { left: { sections: 9, unread: 1 } });
    const most = await write(here, 'one of nine read', { left: { sections: 9, unread: 8 } });
    const part = await write(here, 'each read in part', { left: { sections: 2, saturated: 2 } });
    await write(here, 'no type chosen', { left: { sections: 4, unread: 4 } });
    assert.deepEqual((await read(reach([here]))).documents_not_read_whole, { documents: 4, sections: 21, unread: 10, in_part: 2, first: [most, part, ...[refused, one].sort()] });
});

// @lesson -- red with the sections read in part left out of what is not read whole (schema/core-hierarchy.ts, recordsShort), which is all that a row of 1.0.x says of one
// whose answer reached its bound of records; with the unread left out; or with a count of one document's given for two.
test('@lesson records: a document a 1.0 release read is told of by the sections whose answer reached their bound alone, and each document adds its own', async () => {
    const here = await space();
    const reached = await write(here, 'reached', { left: { sections: 3, saturated: 1 } });
    assert.deepEqual((await read(reach([here]))).documents_not_read_whole, { documents: 1, sections: 3, unread: 0, in_part: 1, first: [reached] });
    const past = await write(here, 'past the eighth', { left: { sections: 9, unread: 1 } });
    const more = await write(here, 'past the tenth', { left: { sections: 10, unread: 2 } });
    assert.deepEqual((await read(reach([here]))).documents_not_read_whole, { documents: 3, sections: 22, unread: 3, in_part: 1, first: [more, ...[reached, past].sort()] });
});

// @lesson -- red with the count outside the reader's rule (storeReads.ts, notReadWhole): another's private document told of, or one withheld, or another Space's;
// red with what a version replaced left told of its document still, or the writers and the source a read names left out of it.
test('@lesson records: only a document the reader may read, in its read\'s Spaces, at the version it sees, is told of', async () => {
    const [here, elsewhere] = [await space(), await space()];
    await write(elsewhere, 'of another Space', { left: { sections: 9, unread: 1 } });
    const hers = await write(here, 'another\'s own', { owner: FERN, published: false, left: { sections: 9, unread: 1 } });
    await write(here, 'withheld', { left: { sections: 9, unread: 1 }, columns: { withheld_at: new Date() } });
    assert.equal((await read(reach([here]))).documents_not_read_whole, undefined, 'none of the three');
    assert.deepEqual(named(await read(reach([here], FERN))), [hers], 'its writer is told of it');
    // A document received again: its version replaced, no section of the new one is known unread before its third stage, nor after one that read them all.
    const again = await write(here, 'received again', { left: { sections: 9, unread: 1 } });
    assert.deepEqual(named(await read(reach([here]))), [again], 'the control: its first version');
    const whole = JSON.stringify({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} });
    await s.sql`DELETE FROM core.passages WHERE project_id = ${PROJECT} AND document_id = ${again}`;
    await s.sql`UPDATE core.documents SET received_version = 2, version = 2, stage = 1, source_fingerprint = pg_catalog.encode(pg_catalog.sha256(''), 'hex'),
            erasure_mark = '{2,1,0}', records_mark = NULL, coverage = NULL, records_residue = NULL, brief_residue = NULL
        WHERE project_id = ${PROJECT} AND document_id = ${again}`;
    assert.equal(named(await read(reach([here]))), undefined, 'its second version, of no passage, at its first stage');
    await s.sql`UPDATE core.documents SET stage = 3, erasure_mark = '{2,3,0}', records_mark = 0, coverage = '{}', records_residue = ${whole}::text::jsonb,
        brief_residue = '{"unread": 0, "dropped": 0, "tooLong": 0, "bare": 0, "cut": 0, "said": 1}' WHERE project_id = ${PROJECT} AND document_id = ${again}`;
    assert.equal(named(await read(reach([here]))), undefined, 'and at its third, read whole');
});

// @lesson -- red with the documents a call names, the writers or the source it narrows to, or the days it asks of a document left out of the count (storeReads.ts,
// notReadWhole): a set told short by a document no record of it could be of; or with a document whose day is only bounded taken for one outside them.
test('@lesson records: what a call asks of a document narrows what it is told of too: its id, its writer, its source, its day', async () => {
    const here = await space();
    const unread: Left = { sections: 9, unread: 1 };
    const [mine, theirs] = [await write(here, 'wren\'s', { left: unread }), await write(here, 'fern\'s', { owner: FERN, left: unread })];
    const sheet = await write(here, 'a sheet', { left: unread, columns: { source: 'document' } });
    const whole = await write(here, 'whole');
    const all = [mine, theirs, sheet].sort();
    assert.deepEqual(named(await read(reach([here]))), all, 'the control: nothing asked');
    const ofDocuments = async (doc: string | readonly string[]) => named(await read(reach([here]), { where: { doc } }));
    assert.deepEqual([await ofDocuments(theirs), await ofDocuments([mine, whole]), await ofDocuments(whole)], [[theirs], [mine], undefined], 'the documents named');
    assert.deepEqual([named(await read(reach([here], WREN, { writers: ['mine'] }))), named(await read(reach([here], QUILL, { source: 'document' })))], [[mine, sheet].sort(), [sheet]], 'the writers and the source');
    // The memories were said on 16 November 2026; of the sheet, received that day, no more is known than that it is no later.
    const days = async (from: string, to: string) => named(await read(reach([here]), { where: { document_in: [from, to] } }));
    assert.deepEqual([await days('2026-11-01', '2026-11-30'), await days('2026-10-01', '2026-10-31'), await days('2026-12-01', '2026-12-31')], [all, [sheet], undefined], 'the day stated');
    // What a record says narrows nothing: the text not read may say it.
    assert.deepEqual(named(await read(reach([here]), { where: { participant: person(1), event_in: ['2020-01-01', '2020-12-31'] } })), all);
});

// @lesson -- red with more than NOT_WHOLE_NAMED named, with the first by their ids alone, or by the sections unread alone, those read in part left out of what each
// is short of; or with the rest of them not counted (storeReads.ts, notReadWhole).
test('@lesson records: of many documents not read whole the five with the most of their sections left are named, and all are counted', async () => {
    const here = await space();
    const left = [[1, 0], [0, 7], [2, 0], [4, 1], [0, 3], [0, 5], [4, 0]] as const;
    const ids = await Promise.all(left.map(([unread, saturated], i) => write(here, `document ${i}`, { left: { sections: 9, unread, saturated } })));
    const byLeft = ids.map((id, i) => ({ id, n: left[i]![0] + left[i]![1] })).sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1)).map(({ id }) => id);
    assert.deepEqual((await read(reach([here]))).documents_not_read_whole, { documents: 7, sections: 63, unread: 11, in_part: 16, first: byLeft.slice(0, 5) });
});

/** `n` documents of a Space, published, of no record, with what a third stage left of each. */
const many = (clusterId: string, n: number, left: Left) => s.sql.begin(async (tx) => {
    await tx`SET LOCAL session_replication_role = replica`;
    await tx`INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at, version_ticket, speaker, source,
            source_fingerprint, erasure_mark, records_mark, coverage, records_residue, brief_residue, space_publication)
        SELECT ${PROJECT}, ${clusterId}, d.id, 'subject', ${WREN!}, 'mem_' || md5(d.id), 1, 1, 3, now(), 1, 'person', 'said', md5(d.id) || md5(d.id), '{1,3,0}', 0, '{}',
            '{"sections": 1, "unread": 0, "saturated": 0, "beyondBound": 0, "refused": 0, "tooLong": 0, "dropped": 0, "typesAtBound": 0, "typesRefused": {}}'::jsonb || ${tx.json(left)},
            '{"unread": 0, "dropped": 0, "tooLong": 0, "bare": 0, "cut": 0, "said": 1}', jsonb_build_object('version', 1, 'audience', 'space', 'projectId', ${PROJECT}::text, 'clusterId', ${clusterId}::text,
                'ownerId', ${WREN!}::text, 'memoryId', d.id, 'sourceDigest', repeat('c', 64))
        FROM (SELECT 'doc_' || md5(${clusterId} || n) AS id FROM generate_series(1, ${n}::int) AS n) AS d`;
});

// @lesson -- red with the bound one document off, or past it the sums and the names of whichever documents the scan met first (storeReads.ts, notReadWhole).
test('@lesson records: a thousand documents not read whole are counted whole, and past them said to be that many at the least, none of them named', async () => {
    const here = await space();
    await many(here, 1_000, { sections: 2, unread: 1 });
    const { first: names, ...counts } = (await read(reach([here]))).documents_not_read_whole as Extract<NotReadWholeShown, { sections: number }>;
    assert.deepEqual([counts, names!.length], [{ documents: 1_000, sections: 2_000, unread: 1_000, in_part: 0 }, 5]);
    await write(here, 'one more', { left: { sections: 9, unread: 1 } });
    const reply = await read(reach([here]));
    assert.deepEqual([reply.documents_not_read_whole, reply.unread_note], [{ documents: 1_000, at_least: true }, NOTE]);
});

/** Every page of a read, each resumed at the cursor the one before gave. */
async function pages(store: StoreRead, call: ToolCall = {}, options: ToolOptions = {}): Promise<RecordsReply[]> {
    const out = [await read(store, call, options)];
    while (out.at(-1)!.next_cursor !== undefined) out.push(await read(store, { ...call, cursor: out.at(-1)!.next_cursor }, options));
    return out;
}

// @lesson -- red with the count read beside every page (storeReads.ts, readUnitPage), each then reading every such document of the Space again; with it beside the first
// alone, which a reader of many pages has left behind by the time it counts them; with a filter's walk said to end at a page that it goes on from; or with a statement of its own.
test('@lesson records: a set of several pages says what was not read whole on its first page and on its last, and a page between them reads no document for it', async () => {
    const here = await space();
    await many(here, 300, { sections: 2, unread: 1 });
    await write(here, 'a long season', { left: { sections: 9, unread: 1 }, gates: 2 * RECORDS_PAGE + 1 });
    const set = await pages(reach([here]));
    assert.deepEqual(set.map((page) => [page.returned, page.complete, page.documents_not_read_whole !== undefined, page.unread_note !== undefined]),
        [[RECORDS_PAGE, false, true, true], [RECORDS_PAGE, false, false, false], [1, true, true, true]]);
    const documentsRead = async (page: number) => (await rowsRead(s.db, 'documents',
        (tx) => records(tx, reach([here]), { type: FACT, ...(page === 0 ? {} : { cursor: set[page - 1]!.next_cursor }) }, { day: DAY }))).read;
    const [first, between, last] = [await documentsRead(0), await documentsRead(1), await documentsRead(2)];
    assert.ok(between + 300 <= first && last >= 300, `documents read: ${first} by the first page, ${between} by the one between, ${last} by the last`);
    assert.equal((await sentAllBy(s, (db) => records(db, reach([here]), { type: FACT }, { day: DAY }))).length, 2, 'the type\'s versions and the page: no statement of its own');
    // A filter of what holds, one unit examined a page: its pages end where no unit is left to examine, however few they hold.
    const three = await write(here, 'three', { left: { sections: 9, unread: 1 }, gates: 3 });
    const walk = await pages(reach([here]), { where: { doc: three, held_in: ['2026-11-01', '2026-11-30'] } }, { walkMost: 1 });
    assert.deepEqual(walk.map((page) => [page.returned, page.complete, page.documents_not_read_whole !== undefined]), [[1, false, true], [1, false, false], [1, true, true]]);
});

/** Leaves the facts' type to typed writes alone while `reading` runs, every version of it, and gives it back to texts. */
async function leftToTypedWrites<T>(reading: () => Promise<T>): Promise<T> {
    const only = (value: boolean) => s.sql`UPDATE core.record_types SET typed_writes_only = ${value}, origin = ${value ? 'declared' : 'standard'} WHERE project_id = ${PROJECT} AND type_name = ${FACT}`;
    await only(true);
    try {
        return await reading();
    } finally {
        await only(false);
    }
}

// @lesson -- red with the choice of the type left out of the page's read (tools.ts, records; storeReads.ts, readUnitPage, `typedWritesOnly`), or read of a statement of its own: an app's own
// tickets come with "nobody knows whether anything of this type is missing", which sends its agent to look for tickets in documents that were to give none.
test('@lesson records: a set of a type that typed writes alone fill says nothing of the documents not read whole, on its first page, on one between or on its last, and reads none of them, for no statement more; where texts fill it, each page says what it said', async () => {
    const here = await space();
    await many(here, 300, { sections: 2, unread: 1 });
    await write(here, 'a long season', { left: { sections: 9, unread: 1 }, gates: 2 * RECORDS_PAGE + 1 });
    const told = await pages(reach([here]));
    assert.deepEqual(told.map((page) => page.documents_not_read_whole !== undefined), [true, false, true], 'the control: texts fill the type');
    const left = await leftToTypedWrites(() => pages(reach([here])));
    assert.deepEqual(left, told.map(lessTold), 'each page as it was, but for what it said of them');
    const documentsRead = async () => {
        const of: number[] = [];
        for (const page of [0, 1, 2]) of.push((await rowsRead(s.db, 'documents', (tx) => records(tx, reach([here]), { type: FACT, ...(page === 0 ? {} : { cursor: told[page - 1]!.next_cursor }) }, { day: DAY }))).read);
        return of as [number, number, number];
    };
    const [whole, alone] = [await documentsRead(), await leftToTypedWrites(documentsRead)];
    assert.ok(alone[0] + 300 <= whole[0] && alone[1] <= whole[1] && alone[2] + 300 <= whole[2], `documents read a page: ${whole.join(', ')} where texts fill the type, ${alone.join(', ')} where they do not`);
    assert.equal((await leftToTypedWrites(() => sentAllBy(s, (db) => records(db, reach([here]), { type: FACT }, { day: DAY })))).length, 2, 'the type\'s versions and the page');
    // A set of none of its units says nothing of them either; and a type beside it, which texts fill, goes on saying it.
    const none = { where: { participant: person(999) } };
    await leftToTypedWrites(async () => {
        assert.equal((await read(reach([here]), none)).documents_not_read_whole, undefined);
        assert.ok((await read(reach([here]), { type: 'agreement' })).documents_not_read_whole !== undefined, 'another type, which texts fill');
    });
    assert.deepEqual(await pages(reach([here])), told, 'given back to texts, each page is what it was');
});

/** What the reply of a Space weighs, as it is written. */
const weight = (reply: unknown) => JSON.stringify(reply).length;
/** A Space of one document of `gates` facts, every section read whole, the one reply of which weighs `characters`: the Space and the document. */
async function weighing(gates: number, characters: number): Promise<{ readonly here: string; readonly id: string }> {
    const bare = await space();
    await write(bare, 'bare', { gates, fact: () => 'o' });
    const missing = characters - weight(await read(reach([bare])));
    const here = await space();
    const id = await write(here, 'filled', { gates, fact: (gate) => 'o'.repeat(1 + Math.floor(missing / gates) + (gate < missing % gates ? 1 : 0)) });
    const whole = await read(reach([here]));
    assert.deepEqual([weight(whole), whole.complete, whole.returned], [characters, true, gates], 'the control: one reply, of every fact');
    return { here, id };
}
// @lesson -- red with what is said of the text not read weighed before the rows, or said in full whatever room they leave (tools.ts, `unread`): a set one reply
// held given in two, or a row in parts that came whole, the last of its set or not. Red with the counts left out where they alone have room, or where they have
// none: a set short in silence.
test('@lesson records: what was not read whole takes the room the rows leave, in words or by its counts alone, and parts no set one reply holds and no row, but where even the counts have none', async () => {
    const counts = { documents: 1, sections: 9, unread: 1, in_part: 0 };
    const least = weight({ documents_not_read_whole: counts }) - 1;
    for (const n of [3, 1]) {
        for (const [what, room, told] of [['room for all of it', 1_000, (id: string) => ({ documents_not_read_whole: { ...counts, first: [id] }, unread_note: NOTE })],
            ['room for the counts, to the character', least, () => ({ documents_not_read_whole: counts })]] as const) {
            const { here, id } = await weighing(n, REPLY_CHARACTERS - room);
            const whole = await read(reach([here]));
            await leave(id, { sections: 9, unread: 1 });
            const reply = await read(reach([here]));
            assert.deepEqual(reply, { ...whole, ...told(id) }, `${what}, ${n} rows`);
            assert.ok(weight(reply) <= REPLY_CHARACTERS, `${what}, ${n} rows: ${weight(reply)} characters`);
        }
    }
    // A row given whole with another left after it, as long as leaves the counts room and no more, comes no more in parts than it did.
    const alone = await weighing(1, REPLY_CHARACTERS - 300);
    const fact = (await read(reach([alone.here]))).rows[0]!.front.value![0]!.value;
    const two = await space();
    const both = await write(two, 'two of them', { gates: 2, fact: () => fact });
    const apart = await pages(reach([two]));
    await leave(both, { sections: 9, unread: 1 });
    const told = await pages(reach([two]));
    assert.deepEqual([apart.map((page) => page.returned), told.map(lessTold), told.map((page) => page.documents_not_read_whole)], [[1, 1], apart, [counts, counts]]);
    // One character less than the counts take: the last row opens the next page, and nothing is lost nor said in silence.
    const { here, id } = await weighing(3, REPLY_CHARACTERS - least + 1);
    const { rows } = await read(reach([here]));
    await leave(id, { sections: 9, unread: 1 });
    const set = await pages(reach([here]));
    assert.deepEqual([set.map((page) => page.returned), set.flatMap((page) => page.rows), set.map(named)], [[2, 1], rows, [[id], [id]]]);
});

// @lesson -- red with the pages of a long set that lose a row to what is said of the text not read, or that pass REPLY_CHARACTERS with it (tools.ts, records).
test('@lesson records: a set of more than a reply holds loses no row to what is said of the text not read, in full on the pages that say it, each within a reply\'s characters', async () => {
    const here = await space();
    const id = await write(here, 'long names', { gates: RECORDS_PAGE + 5, fact: (gate) => 'o'.repeat(600 + 17 * gate) });
    const rows = (await pages(reach([here]))).flatMap((page) => page.rows);
    await leave(id, { sections: 9, unread: 1 });
    const set = await pages(reach([here]));
    assert.deepEqual([set.flatMap((page) => page.rows), set[0]!.unread_note, set.at(-1)!.unread_note], [rows, NOTE, NOTE]);
    assert.ok(set.length > 2 && set.every((page) => weight(page) <= REPLY_CHARACTERS), set.map(weight).join(' '));
});

// @lesson -- red with the roles of a reply of no row given all its room (tools.ts, `written`): with what is said of the text not read, it passed REPLY_CHARACTERS.
test('@lesson records: the roles an empty answer lists leave what is said of the text not read its room', async () => {
    const here = await space();
    // Roles as an erasure left them, each name in them its placeholder: as long as thirty that a reply lists may be.
    const id = await write(here, 'many roles', { gates: 30, role: (gate) => `${'[REDACTED]'.repeat(45)} ${hex(gate, 3)}` });
    const call = { where: { role: 'nobody at all' } };
    const whole = await read(reach([here]), call);
    assert.ok(weight(whole) > REPLY_CHARACTERS - 300 && whole.roles_written!.length < whole.roles_total!, `the control: as many roles as a reply holds, ${weight(whole)} characters`);
    await leave(id, { sections: 9, unread: 1 });
    const reply = await read(reach([here]), call);
    assert.deepEqual([reply.returned, named(reply), reply.unread_note, reply.roles_total], [0, [id], NOTE, whole.roles_total]);
    assert.ok(weight(reply) <= REPLY_CHARACTERS, `${weight(reply)} characters`);
});

// @lesson -- red with a document that is named beside a count told as one whose words the reply shows (tools.ts, `onShown`, `onVersions`): an answer that rests
// on the set would fall with each document whose text was left, though it holds no word of theirs.
test('@lesson records: a document named as not read whole ties no answer to it: none of its words is shown', async () => {
    const here = await space();
    const of = await write(here, 'of the set', { gates: 1 });
    const short = await write(here, 'left', { left: { sections: 9, unread: 1 } });
    const told = { shown: [] as unknown[], versions: [] as unknown[] };
    const reply = await read(reach([here]), {}, { forModel: true, onShown: (fragments) => told.shown.push(...fragments), onVersions: (versions) => told.versions.push(...versions) });
    assert.deepEqual(named(reply), [short]);
    assert.ok(JSON.stringify(told.shown).includes(of) && !JSON.stringify(told).includes(short), JSON.stringify(told));
});
