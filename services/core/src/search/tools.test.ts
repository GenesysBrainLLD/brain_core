// The search's tools (tools.ts) on stores written as the stages write them: each contract of a tool held by a lesson, on an invented
// project -- a register of agreements in two editions, a hub of meetings, a chain of five persons, persons who share a name, a form
// written as one, a table of a column another edition names otherwise -- read by a member of its Space, beside a writer whose
// documents are private; and a project of records alone. Every value is invented. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { parseTags } from '../../../../packages/gbtag/src/index.ts';
import { spacePublicationOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { TOOL_REFUSALS } from '../../../../packages/surface/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { CLASS_IDENTITIES_MOST, publishGeneration } from '../repositories/identityGenerations.ts';
import { failureCode } from '../repositories/postgresError.ts';
import {
    readAgentContext, readAnswerMaterial, readCountedPassages, readCountedRecords, readUnitHistory, readLinesAsRows, readNamePairs, readPassagePlaces, readRecordPlaces, readRoles, readTableLines,
    readTraversal, readWrittenAsOne,
    searchRecords, ROLES_LISTED, type LineFilter, type StoreRead,
} from '../repositories/storeReads.ts';
import { interleavedClient } from '../repositories/testing/interleaved.ts';
import { sessionProof } from '../repositories/testing/classesWorld.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { searchWorld } from '../repositories/testing/searchWorld.ts';
import { vectorOf } from '../repositories/testing/stageWorld.ts';
import { narrowed, planOf, scanned, sentAllBy, sentBy, vectorsIn } from '../repositories/testing/vectorPlans.ts';
import { IDENTITY_TAG_ANYWHERE } from '../schema/columns.ts';
import { recordTypes } from '../schema/index.ts';
import { contextDocumentOf, contextTypeOf } from '../answer/serve.ts';
import { setKeyOf } from '../answer/reads.ts';
import { seeded } from '../answer/testing/interference.ts';
import {
    GRAPH_CAP, PARTICIPANTS_SHOWN, RECORD_SEARCH_BEST, REPLY_CHARACTERS, entity, graph, readPage, recordSearch, records, unitHistory,
    type Edge, type EntityReply, type GraphReply, type Id, type PageReply, type ReadSet, type RecordSearchReply, type RecordsReply, type RowPart, type UnitRow,
    type TableLinesReply, type ToolOptions,
} from './tools.ts';
import { placesIn, writerIn, type Fragment } from './written.ts';
import { documentAtThirdStage } from '../../../../tools/tests/testing/recordDocument.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-tools';
const SPACE = 'space-tools';
const ALONE = 'prj-records-alone';
const WREN = 'wren';
const FERN = 'fern';
const QUILL = 'quill';
const subject = (id: string): MemoryReader => ({ kind: 'subject', subject: id });
/** The day the nearest records' marks are read at. */
const TODAY = new Date().toISOString().slice(0, 10);
/** The member who reads: every row published to the Space, and none of a writer's own unpublished. */
const AS_QUILL: StoreRead = { reader: subject(QUILL), scope: { projectId: PROJECT, clusterIds: [SPACE] } };
const AS_FERN: StoreRead = { reader: subject(FERN), scope: { projectId: PROJECT, clusterIds: [SPACE] } };

const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
const tag = (type: string, n: number) => `[${type}_${hex(n, 16)}]`;
const ORG = (n: number) => tag('ORGANIZATION', n);
const PERSON = (n: number) => tag('PERSON', n);
const AMOUNT = (n: number) => `[AMOUNT_${'a'.repeat(16)}_${n}]`;
const documentId = (n: number) => `doc_${hex(n, 32)}`;
/** A record's id, counted: the order of the ids is the order the reads give. */
let lastRecord = 0x1000;
const nextRecord = () => hex(++lastRecord, 32);
const lookupKey = (word: string) => `ml1_${createHash('sha256').update(word).digest('hex')}`;
const digest = 'c'.repeat(64);

const BUYER = ORG(1);
const supplier = (k: number) => ORG(100 + k);
const HUB = ORG(3);
const SIXTY = ORG(4);
const TWO_ROLES = PERSON(10);
const DATED = PERSON(11);
const CHAIN = [20, 21, 22, 23, 24].map(PERSON);
const LONG = ORG(30);
const SHORT = ORG(31);
const UNRELATED = ORG(32);
const [JOHN_SMITH, MARY_SMITH, JOHN_DOE] = [PERSON(40), PERSON(41), PERSON(42)];
const MEETING = Array.from({ length: 15 }, (_, i) => PERSON(50 + i));

/** A participant: its tag, its role, and the period it held the role, where stated: [from, to] days, an open end null. */
type Participant = readonly [tag: string, role: string, period?: readonly [string, string | null]];
type RecordSpec = {
    readonly type: string; readonly passage?: number; readonly statement: string; readonly fields: Record<string, unknown>;
    readonly participants: readonly Participant[]; readonly event?: readonly [string, string | null]; readonly unit?: Record<string, unknown>;
    readonly id?: string;
};
type PassageSpec = { readonly page: number; readonly text?: string; readonly table?: { readonly no: number; readonly lines: ReadonlyArray<readonly string[]> };
    readonly lookup?: ReadonlyArray<{ readonly key: string; readonly anchor: string; readonly component: 'first' | 'surname' }> };
type DocumentSpec = {
    readonly id: string; readonly owner: string; readonly published: boolean; readonly period?: readonly [string, string, string]; readonly issued?: string;
    readonly passages: readonly PassageSpec[]; readonly records: readonly RecordSpec[]; readonly forms?: ReadonlyArray<readonly [string, string]>;
    readonly recorded?: Record<number, number>;
    /** A memory said, its speaker's statement: asked no brief, its day its writtenAt, attested (core.documents, day_attested). */
    readonly said?: boolean;
    /** A gesture's copy of a memory said: its receipt only bounds its day (core.documents, copied). */
    readonly copied?: boolean;
};

const TAGS = new RegExp(IDENTITY_TAG_ANYWHERE, 'g');
/** The identities a text names, each once, in code point order: what a row's tags hold. */
const tagsIn = (...texts: string[]) => [...new Set(texts.flatMap((t) => t.match(TAGS) ?? []))].sort();
const range = (period: readonly [string, string | null] | undefined) => (period === undefined ? null : `[${period[0]},${period[1] ?? ''}]`);
const textOf = (p: PassageSpec) => p.text ?? p.table!.lines.map((cells) => cells.join(' | ')).join('\n');

/** A record's own write in `project`'s Space `space`, which it names (memories_tier3_ns_fk): its namespace the record's id's last 16 hex. */
const writeOf = (project: string, space: string, memoryId: string) => ({ project_id: project, ns: memoryId.slice(-16), owner_kind: 'family', cluster_id: space,
    memory_id: memoryId, masked_by: 'TEST' });

/**
 * A record's rows: its write, core.memories with its contract, its vector in its Space's partition, and its participants, each on its own
 * row by its place.
 */
function recordRows(project: string, owner: string, published: boolean, spec: RecordSpec, document: { id: string; fingerprint: string } | null) {
    const memoryId = spec.id ?? nextRecord();
    const write = writeOf(project, SPACE, memoryId);
    const handles = [...new Set(spec.participants.map((p) => p[0]))].sort();
    // Its participants among the key's values, as the stage takes them from the values it keys.
    const unitKey = spec.unit === undefined ? null : [spec.type, handles, handles.length === 0 ? spec.unit : { ...spec.unit, participants: handles }];
    const tags = tagsIn(spec.statement, JSON.stringify(spec.fields), JSON.stringify(unitKey), ...spec.participants.map((p) => `${p[0]} ${p[1]}`));
    const publication = published ? spacePublicationOf({ projectId: project, clusterId: SPACE, ownerId: owner, memoryId, sourceDigest: digest }) : null;
    return {
        write,
        memory: {
            project_id: project, cluster_id: SPACE, memory_id: memoryId, owner_kind: 'subject', owner_id: owner, memory_type: spec.type, type_version: 1,
            content: spec.statement, extracted_fields: spec.fields, space_publication: publication, tags, entity_anchors: tags, tier3_ns: write.ns,
            event_period: range(spec.event), event_period_label: spec.event === undefined ? null : 'as the record states it',
            unit_key: unitKey,
            ...(document === null ? {} : { document_id: document.id, document_version: 1, source_fingerprint: document.fingerprint, passage_ordinal: spec.passage ?? 1, erasure_mark: 0 }),
        },
        participants: spec.participants.map(([participant, role, period], i) => ({
            project_id: project, cluster_id: SPACE, memory_id: memoryId, ordinal: i + 1, participant, role,
            role_period: range(period), role_period_label: period === undefined ? null : 'as the record states it',
        })),
        vector: {
            space_key: createHash('md5').update(`${project}/${SPACE}`).digest('hex'), project_id: project, cluster_id: SPACE, memory_id: memoryId,
            embedding: `[${vectorOf(spec.statement).join(',')}]`, embedding_model: EMBEDDING_SPACE_STAMP,
        },
        memoryId,
    };
}

/** A document at its third stage, as its stages write it: its receipt, then one transaction that moves its row and writes its rows. */
async function writeDocument(spec: DocumentSpec): Promise<string[]> {
    const fingerprint = createHash('sha256').update(spec.id).digest('hex');
    const publication = spec.published ? spacePublicationOf({ projectId: PROJECT, clusterId: SPACE, ownerId: spec.owner, memoryId: spec.id, sourceDigest: digest }) : null;
    await s.sql`INSERT INTO core.documents ${s.sql({ project_id: PROJECT, cluster_id: SPACE, document_id: spec.id, owner_kind: 'subject', owner_id: spec.owner,
        source_doc: spec.said === true ? `mem_${spec.id.slice(4)}` : `pdf_${spec.id.slice(-16)}`, received_version: 1, copied: spec.copied === true })}`;
    const lines = spec.passages.flatMap((p, i) => (p.table === undefined ? [] : p.table.lines.map((cells, l) => ({ ordinal: i + 1, page: p.page, table: p.table!.no, line: l + 1, cells }))));
    const tables = [...new Set(lines.map((l) => l.table))];
    const coverage = Object.fromEntries(tables.map((t) => {
        const own = lines.filter((l) => l.table === t);
        return [String(t), { lines: own.length, numbered: own.filter((l) => l.cells.some((c) => /\d|AMOUNT/.test(c))).length, recorded: spec.recorded?.[t] ?? 0 }];
    }));
    const ns = createHash('sha256').update(`ns${spec.id}`).digest('hex').slice(0, 16);
    const rows = spec.records.map((r) => recordRows(PROJECT, spec.owner, spec.published, r, { id: spec.id, fingerprint }));
    await s.sql.begin(async (tx) => {
        if (spec.period !== undefined) {
            await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: PROJECT, ns, owner_kind: 'family', cluster_id: SPACE, memory_id: spec.id.slice(4), masked_by: 'TEST' })}`;
        }
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = 1, speaker = 'person', source = ${spec.said === true ? 'said' : 'document'},
                     source_fingerprint = ${fingerprint}, erasure_mark = ${[1, 3, 0]}, records_mark = 0,
                     coverage = ${tx.json(coverage)}, space_publication = ${publication === null ? null : tx.json(publication)},
                     records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                     brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: spec.said === true ? 1 : 0 })},
                     brief = ${spec.period === undefined ? null : tx.json({ title: 'A register', kind: 'register' })}, brief_ns = ${spec.period === undefined ? null : ns},
                     document_period = ${spec.period === undefined ? null : `[${spec.period[0]},${spec.period[1]}]`}, document_period_label = ${spec.period?.[2] ?? null},
                     issued = ${spec.issued ?? null}
                 WHERE project_id = ${PROJECT} AND document_id = ${spec.id}`;
        for (const [i, p] of spec.passages.entries()) {
            const text = textOf(p);
            await tx`INSERT INTO core.passages ${tx({ project_id: PROJECT, document_id: spec.id, version: 1, ordinal: i + 1, page: p.page, text, is_table: p.table !== undefined,
                tags: tagsIn(text, ...(p.lookup ?? []).map((l) => l.anchor)), mention_lookup: tx.json(p.lookup ?? []),
                space_key: createHash('md5').update(`${PROJECT}/${SPACE}`).digest('hex') })}`;
        }
        for (const l of lines) {
            await tx`INSERT INTO core.table_lines ${tx({ project_id: PROJECT, document_id: spec.id, table_no: l.table, line_no: l.line, page: l.page, ordinal: l.ordinal, cells: l.cells })}`;
        }
        for (const [long, short] of spec.forms ?? []) {
            await tx`INSERT INTO core.written_as_one ${tx({ project_id: PROJECT, document_id: spec.id, version: 1, long_form: long, short_form: short })}`;
        }
        for (const row of rows) {
            await tx`INSERT INTO core.tier3_namespaces ${tx(row.write)}`;
            await tx`INSERT INTO core.memories ${tx({ ...row.memory, extracted_fields: tx.json(row.memory.extracted_fields as never),
                space_publication: row.memory.space_publication === null ? null : tx.json(row.memory.space_publication), unit_key: row.memory.unit_key === null ? null : tx.json(row.memory.unit_key as never) })}`;
            await tx`INSERT INTO core.record_vectors ${tx(row.vector)}`;
            for (const p of row.participants) await tx`INSERT INTO core.record_participants ${tx(p)}`;
        }
    });
    await typed(s.sql, PROJECT);
    return rows.map((r) => r.memoryId);
}

/** Records each on a memory of its own, an agent's, under the catalog's types: each its own write, as a typed record rides on its document. */
async function writeAlone(project: string, specs: readonly RecordSpec[]): Promise<string[]> {
    const ids: string[] = [];
    for (const spec of specs) {
        const row = recordRows(project, WREN, true, spec, null);
        await s.sql`INSERT INTO core.tier3_namespaces ${s.sql(row.write)}`;
        await documentAtThirdStage(s.sql, { projectId: project, clusterId: SPACE, ownerKind: 'subject', ownerId: WREN }, `${project} ${row.memoryId}`, { published: true, speaker: 'agent' },
            async (tx, d) => {
                await tx`INSERT INTO core.memories ${tx({ ...row.memory, ...d, extracted_fields: tx.json(row.memory.extracted_fields as never),
                    space_publication: row.memory.space_publication === null ? null : tx.json(row.memory.space_publication),
                    unit_key: row.memory.unit_key === null ? null : tx.json(row.memory.unit_key as never) })}`;
                await tx`INSERT INTO core.record_vectors ${tx(row.vector)}`;
                for (const p of row.participants) await tx`INSERT INTO core.record_participants ${tx(p)}`;
            });
        ids.push(row.memoryId);
    }
    await typed(s.sql, project);
    return ids;
}

/** Each record's type's id, as its stage writes it beside the type's version: the id by which a read names the type. */
async function typed(sql: ScratchDatabase['sql'], project: string) {
    await sql`UPDATE core.memories AS m SET type_id = t.type_id FROM core.record_types AS t WHERE m.project_id = ${project} AND m.type_id IS NULL
        AND t.project_id = m.project_id AND t.type_name = m.memory_type AND t.version = m.type_version`;
}

/** The world's records by what they are written for: the lessons find them here. */
const W = {
    agreements: [] as string[], edition: [] as string[], restated: '', hub: [] as string[], hubLate: [] as string[], sixty: [] as string[], meeting: '',
    twoRoles: [] as string[], dated: { inside: '', outside: '', undated: '' }, chain: [] as string[], long: [] as string[], short: [] as string[], fernPrivate: '', alone: [] as string[],
    roles: { chair: '', director: '', adviser: '' }, unitTwice: [] as string[], unitElsewhere: [] as string[],
};
const D1 = documentId(1);
const D2 = documentId(2);
const D3 = documentId(3);
const D4 = documentId(4);

before(async () => {
    s = await createScratchDatabase();
    for (const user of [WREN, FERN, QUILL]) await s.sql`INSERT INTO core.users (subject) VALUES (${user})`;
    for (const project of [PROJECT, ALONE]) {
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${WREN}, 'Tools')`;
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${project}, ${SPACE}, 'A Space')`;
        await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: project })));
    }
    // The register of 2023: 30 agreements of the buyer, the 9th of them restated by the edition of 2024; its table of five columns.
    const agreement = (k: number, year: number, unit = `Lot ${k}`): RecordSpec => ({
        type: 'agreement', passage: 2, statement: `${BUYER} awarded lot ${k} to ${supplier(k % 6)} for ${AMOUNT(k + 1)}.`,
        fields: { parties: [BUYER, supplier(k % 6)], object: `Lot ${k}`, amount: AMOUNT(k + 1), date: `${year}-0${(k % 9) + 1}-15` },
        participants: [[BUYER, 'buyer'], [supplier(k % 6), 'supplier']], event: k % 10 === 9 ? undefined : [`${year}-0${(k % 9) + 1}-15`, `${year}-0${(k % 9) + 1}-15`],
        unit: { object: unit },
    });
    W.agreements = await writeDocument({
        id: D1, owner: WREN, published: true, period: ['2023-01-01', '2023-12-31', 'the year 2023'], issued: '2024-01-20',
        passages: [
            { page: 1, text: `The register of ${LONG} (${SHORT}), kept by ${JOHN_SMITH} with ${MARY_SMITH} and ${JOHN_DOE}.`,
                lookup: [{ key: lookupKey('john'), anchor: JOHN_SMITH, component: 'first' }, { key: lookupKey('smith'), anchor: JOHN_SMITH, component: 'surname' },
                    { key: lookupKey('mary'), anchor: MARY_SMITH, component: 'first' }, { key: lookupKey('smith'), anchor: MARY_SMITH, component: 'surname' },
                    { key: lookupKey('john'), anchor: JOHN_DOE, component: 'first' }, { key: lookupKey('doe'), anchor: JOHN_DOE, component: 'surname' }] },
            { page: 2, table: { no: 1, lines: [['Lot', 'Buyer', 'Supplier', 'Value'], ['Lot 1', BUYER, supplier(1), AMOUNT(2)], ['Lot 2', BUYER, supplier(2), AMOUNT(3)],
                ['Lot 3', BUYER, supplier(3), '1,250'], ['Lot 4', BUYER, supplier(4)], ['Lot 5', BUYER, supplier(5), AMOUNT(6)]] } },
            { page: 3, text: `${JOHN_SMITH} signed the register.` },
        ],
        forms: [[LONG, SHORT]], recorded: { 1: 2 },
        records: Array.from({ length: 30 }, (_, k) => agreement(k, 2023)),
    });
    W.restated = W.agreements[8]!;
    // The edition of 2024: ten agreements, the first restating the 9th of 2023's; its table names the value's column otherwise.
    W.edition = await writeDocument({
        id: D2, owner: WREN, published: true, period: ['2024-01-01', '2024-12-31', 'the year 2024'], issued: '2024-03-15',
        passages: [{ page: 1, text: 'The register of the next year.' },
            { page: 1, table: { no: 1, lines: [['Lot', 'Buyer', 'Supplier', 'Amount'], ['Lot 8', BUYER, supplier(2), AMOUNT(40)], ['Lot 30', BUYER, supplier(1), AMOUNT(41)]] } }],
        records: [agreement(8, 2024), ...Array.from({ length: 9 }, (_, k) => agreement(31 + k, 2024))],
    });
    // The meetings: the hub in 70, the last five by key in March 2023 and chaired; one entity in sixty readable, and another writer's private one.
    const meeting = (who: readonly Participant[], day: string | undefined, statement: string): RecordSpec => ({
        type: 'event', passage: 1, statement, fields: { name: statement }, participants: who, event: day === undefined ? undefined : [day, day],
    });
    const meetings = await writeDocument({
        id: D3, owner: WREN, published: true, passages: [{ page: 1, text: 'The minutes.' }],
        records: [
            ...Array.from({ length: 65 }, (_, k) => meeting([[HUB, 'host'], [PERSON(200 + k), 'guest']], `2022-${String((k % 12) + 1).padStart(2, '0')}-10`, `The hub met a guest, ${k}.`)),
            ...Array.from({ length: 5 }, (_, k) => meeting([[HUB, 'host'], [PERSON(300 + k), 'chair']], '2023-03-0' + (k + 1), `The hub met in March, ${k}.`)),
            ...Array.from({ length: 60 }, (_, k) => meeting([[SIXTY, 'member'], [PERSON(400 + k), 'guest']], '2023-06-01', `Sixty, ${k}.`)),
            meeting(MEETING.map((p) => [p, 'attendee'] as const), '2023-07-01', 'The assembly of fifteen.'),
            ...Array.from({ length: 31 }, (_, k) => meeting([[TWO_ROLES, 'buyer'], [TWO_ROLES, 'payer'], [PERSON(12), 'seller']], '2023-08-01', `A buyer who pays, ${k}.`)),
            meeting([[DATED, 'party'], [PERSON(13), 'party']], '2023-05-01', 'Inside the period.'),
            meeting([[DATED, 'party'], [PERSON(14), 'party']], '2021-05-01', 'Outside the period.'),
            meeting([[DATED, 'party'], [PERSON(15), 'party']], undefined, 'Of no date.'),
            ...CHAIN.slice(0, -1).map((p, i) => meeting([[p, 'party'], [CHAIN[i + 1]!, 'party']], '2023-09-01', `A link, ${i}.`)),
            meeting([[LONG, 'party'], [PERSON(16), 'party']], '2023-10-01', `${LONG} met.`),
            meeting([[SHORT, 'party'], [PERSON(17), 'party']], '2023-10-02', `${SHORT} met.`),
            meeting([[SHORT, 'party'], [PERSON(18), 'party']], '2023-10-03', `${SHORT} met again.`),
            { type: 'person_role', passage: 1, statement: `${PERSON(19)} chaired ${BUYER}.`, fields: { holder: PERSON(19), role: 'chair', organization: BUYER },
                participants: [[PERSON(19), 'holder', ['2019-01-01', '2021-12-31']], [BUYER, 'organization']] },
            { type: 'person_role', passage: 1, statement: `${PERSON(19)} directs ${BUYER}.`, fields: { holder: PERSON(19), role: 'director', organization: BUYER },
                participants: [[PERSON(19), 'holder', ['2021-06-01', null]], [BUYER, 'organization']] },
            { type: 'person_role', passage: 1, statement: `${PERSON(19)} advised ${BUYER}.`, fields: { holder: PERSON(19), role: 'adviser', organization: BUYER },
                participants: [[PERSON(19), 'holder'], [BUYER, 'organization']] },
        ],
    });
    W.hub = meetings.slice(0, 70);
    W.hubLate = meetings.slice(65, 70);
    W.sixty = meetings.slice(70, 130);
    W.meeting = meetings[130]!;
    W.twoRoles = meetings.slice(131, 162);
    W.dated = { inside: meetings[162]!, outside: meetings[163]!, undated: meetings[164]! };
    W.chain = meetings.slice(165, 169);
    W.long = [meetings[169]!];
    W.short = meetings.slice(170, 172);
    W.roles = { chair: meetings[172]!, director: meetings[173]!, adviser: meetings[174]! };
    // A unit stated twice inside one document, and again in another: inside one document the key tells no unit from another.
    const requirement = (reference: string): RecordSpec => ({ type: 'requirement', statement: `${supplier(5)} must file ${reference}.`,
        fields: { party: supplier(5), reference }, participants: [[supplier(5), 'party']], unit: { reference: 'R-1' } });
    W.unitTwice = await writeDocument({ id: documentId(5), owner: WREN, published: true, passages: [{ page: 1, text: 'The duties.' }],
        records: [requirement('the first return'), requirement('the second return')] });
    W.unitElsewhere = await writeDocument({ id: documentId(6), owner: WREN, published: true, passages: [{ page: 1, text: 'The duties again.' }],
        records: [requirement('the return')] });
    // Another writer's document, never published: its record names the entity of sixty and the hub, and is nobody else's to read.
    [W.fernPrivate] = await writeDocument({
        id: D4, owner: FERN, published: false, passages: [{ page: 1, text: 'A private note.' }],
        records: [meeting([[SIXTY, 'member'], [HUB, 'host'], [UNRELATED, 'guest']], '2023-06-01', 'A private meeting of the sixty.')],
    });
    // A project of records alone: an agent's findings, no document, no passage; the fourth restates the first, one unit written twice.
    const claimant = [500, 501, 500, 500, 500, 501, 500];
    const about = [600, 601, 602, 600, 604, 605, 606];
    W.alone = await writeAlone(ALONE, claimant.map((c, k) => ({
        type: 'finding', statement: `Finding ${k} of ${PERSON(c)}.`, fields: { topic: `topic ${k === 3 ? 0 : k}`, finding: `finding ${k}`, claimed_by: PERSON(c) },
        participants: [[PERSON(c), 'claimant'], [PERSON(about[k]!), 'subject']], unit: { topic: `topic ${k === 3 ? 0 : k}` },
    })));
});
after(async () => { await s?.drop(); });

type Reply = Record<string, unknown>;
/** A reply that is no refusal, as its tool types it. */
async function answered<T>(reply: Promise<unknown>): Promise<T> {
    const got = (await reply) as Reply;
    assert.equal(got.error, undefined, `refused: ${String(got.error)}`);
    return got as T;
}
/** A refusal's text. */
async function refusal(reply: Promise<unknown>): Promise<string> {
    const got = (await reply) as Reply;
    assert.equal(typeof got.error, 'string', `answered where a refusal was due: ${JSON.stringify(got).slice(0, 300)}`);
    return got.error as string;
}
const weight = (reply: unknown) => JSON.stringify(reply).length;
const idOf = (id: readonly [string, string]) => id[1];
/** The records a unit's row names: those stating its front's values or its occurrence, and its lists' newest, each once. */
const recordsOfRow = (row: UnitRow): string[] => [...new Set([...Object.values(row.front).flat().flatMap((v) => v.said_by.map((x) => x.id[1])),
    ...(row.occurrence?.said_by ?? []).map((x) => x.id[1]),
    ...(['challenged', 'earlier', 'corrected', 'proposed', 'planned', 'unplaced'] as const).flatMap((l) => (row[l]?.newest ?? []).map((id) => id[1]))])];
/** The record a unit of one record is. */
const recordOfRow = (row: UnitRow) => recordsOfRow(row)[0]!;

/** Every page of a read of records from its first, the cursor each reply gives handed to the next call. */
async function everyRecordsPage(read: StoreRead, call: Record<string, unknown>) {
    const pages: RecordsReply[] = [];
    let cursor: unknown;
    for (let n = 0; n < 100; n++) {
        const page = await answered<RecordsReply>(records(s.db, read, { ...call, ...(cursor === undefined ? {} : { cursor }) }));
        pages.push(page);
        if (page.complete) return pages;
        assert.ok(page.next_cursor !== undefined, 'a page that is not the last says where the next starts');
        cursor = page.next_cursor;
    }
    assert.fail('no last page in 100');
}

// ------------------------------------------------------------------------------------------------------------- records

test('@lesson records: page after page each unit once, in one order twice, every page within its characters, complete only on the last', async () => {
    const call = { type: 'agreement', where: { participant: BUYER } };
    const first = await everyRecordsPage(AS_QUILL, call);
    const second = await everyRecordsPage(AS_QUILL, call);
    const units = first.flatMap((p) => p.rows.map(recordsOfRow));
    // Forty agreements, the ninth of 2023 restated by the edition of 2024: thirty-nine units, that one stated by two records.
    assert.equal(first[0]!.total, 39);
    assert.deepEqual(units.flat().sort(), [...W.agreements, ...W.edition].sort(), 'every agreement in its unit');
    assert.equal(new Set(units.map((u) => u.join(' '))).size, 39, 'each unit once');
    assert.deepEqual(second.flatMap((p) => p.rows.map(recordsOfRow)), units, 'the same order twice');
    assert.ok(first.length >= 2, 'more than one page');
    assert.deepEqual(first.map((p) => p.complete), [...first.slice(1).map(() => false), true]);
    for (const page of first) assert.ok(weight(page) <= REPLY_CHARACTERS, `a page of ${weight(page)} characters`);
});

test('@lesson records: a page past its characters keeps no row past them, and the row that did not fit starts the next page, whole', async () => {
    // Wide fields: few rows fit a reply, and the cursor resumes where the reply ended, not where the read's page ended.
    const wide = await writeAlone(PROJECT, Array.from({ length: 9 }, (_, k) => ({
        type: 'finding', statement: `A wide finding ${k}: ${'of many words, '.repeat(120)}`, fields: { topic: 'wide', finding: `${'x'.repeat(2500)} ${k}` },
        participants: [[PERSON(700 + k), 'claimant']],
    })));
    try {
        const pages = await everyRecordsPage(AS_QUILL, { type: 'finding', where: { field: { topic: 'wide' } } });
        assert.deepEqual(pages.flatMap((p) => p.rows.map(recordOfRow)).sort(), [...wide].sort(), 'every unit once, each a record alone');
        assert.ok(pages.length > 2);
        for (const page of pages) {
            assert.ok(weight(page) <= REPLY_CHARACTERS, `a page of ${page.rows.length} rows weighs ${weight(page)}`);
            for (const row of page.rows) assert.equal(row.front.finding![0]!.value.length, 2500 + 2, 'a row whole');
        }
    } finally {
        await s.sql`DELETE FROM core.memories WHERE project_id = ${PROJECT} AND memory_id = ANY(${wide})`;
    }
});

test('@lesson records: a unit written, then one erased, between two pages neither repeats one nor skips one', async () => {
    const whole = (await everyRecordsPage(AS_QUILL, { type: 'agreement' })).flatMap((p) => p.rows.map(recordsOfRow));
    const page1 = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement' }));
    const read1 = page1.rows.map(recordsOfRow);
    assert.deepEqual(read1, whole.slice(0, read1.length));
    // A unit written between the pages: seen once where its key falls after the cursor's, never where it falls before.
    const [early] = await writeAlone(PROJECT, [{ id: '0'.repeat(32), type: 'agreement', statement: 'An early agreement.', fields: { object: 'early' }, participants: [[BUYER, 'buyer']] }]);
    try {
        const page2 = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', cursor: page1.next_cursor }));
        const read2 = page2.rows.map(recordsOfRow).filter((u) => !u.includes(early!));
        assert.deepEqual(read2, whole.slice(read1.length, read1.length + read2.length), 'resumed after the last unit read');
        // A unit read before, erased between the pages: the pages after it skip none.
        await s.sql`UPDATE core.memories SET deleted_at = now() WHERE project_id = ${PROJECT} AND memory_id = ANY(${read1[0]!})`;
        const rest: string[][] = [];
        let cursor = page2.next_cursor;
        while (cursor !== undefined) {
            const page = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', cursor }));
            rest.push(...page.rows.map(recordsOfRow).filter((u) => !u.includes(early!)));
            cursor = page.next_cursor;
        }
        assert.deepEqual(rest, whole.slice(read1.length + read2.length), 'none skipped, none repeated');
    } finally {
        await s.sql`DELETE FROM core.memories WHERE project_id = ${PROJECT} AND memory_id = ${early!}`;
        await s.sql`UPDATE core.memories SET deleted_at = NULL WHERE project_id = ${PROJECT} AND memory_id = ANY(${read1[0]!})`;
    }
});

test('@lesson records: a cursor read at another generation of the classes is answered "reread" and no row; at its own it resumes', async () => {
    const page1 = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement' }));
    assert.ok(page1.next_cursor !== undefined);
    // The classes published between the pages: the units the cursor ordered may have joined or parted, so none is read after it.
    const g = await publishedClasses([]);
    const turned = await answered<RecordsReply>(records(s.db, atGeneration(g), { type: 'agreement', cursor: page1.next_cursor }));
    assert.deepEqual([turned.returned, turned.rows, turned.complete, turned.next_cursor], [0, [], false, undefined]);
    assert.match(turned.reread ?? '', /from their first page/);
    const again = await answered<RecordsReply>(records(s.db, atGeneration(g), { type: 'agreement' }));
    assert.deepEqual([again.reread, again.rows.map(recordsOfRow)], [undefined, page1.rows.map(recordsOfRow)]);
    const same = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', cursor: page1.next_cursor }));
    assert.deepEqual([same.reread, same.returned > 0], [undefined, true]);
});

// @lesson -- red with a refusal's code left out of its throw, or its code and its step given to the agent's own call too (tools.ts, answer): a
// program tells a document gone from a call written wrong by a sentence, or the product's agent reads words its prompts were never measured with.
test('@lesson every tool\'s refusal says, asked by an opened door, its code and its next step beside the very words the agent\'s own call reads alone: a document, a type and a record the memory does not hold each its own code, a call that cannot be read invalid_request', async () => {
    const [gone, unheld] = [`doc_${'e'.repeat(32)}`, 'e'.repeat(32)];
    type Asked = (options: ToolOptions) => Promise<unknown>;
    const cases: ReadonlyArray<readonly [keyof typeof TOOL_REFUSALS, string, Asked]> = [
        ['document_not_found', 'records, its filter\'s document', (o) => records(s.db, AS_QUILL, { type: 'agreement', where: { doc: [D1, gone] } }, o)],
        ['document_not_found', 'records, the lines\' document', (o) => records(s.db, AS_QUILL, { type: 'table_line', where: { doc: gone } }, o)],
        ['document_not_found', 'read', (o) => readPage(s.db, AS_QUILL, { doc: gone, page: 1 }, o)],
        ['type_not_found', 'records', (o) => records(s.db, AS_QUILL, { type: 'no_such_type' }, o)],
        ['record_not_found', 'unit_history', (o) => unitHistory(s.db, AS_QUILL, { record: [AS_QUILL.scope.clusterIds[0]!, unheld] }, o)],
        ['invalid_request', 'records, a field it does not have', (o) => records(s.db, AS_QUILL, { type: 'agreement', where: { field: { no_such_field: 'x' } } }, o)],
        ['invalid_request', 'records, a filter of no such name', (o) => records(s.db, AS_QUILL, { type: 'agreement', where: { since: 'x' } }, o)],
        ['invalid_request', 'records, a day of no calendar', (o) => records(s.db, AS_QUILL, { type: 'agreement', where: { event_in: '2023-02-30' } }, o)],
        ['invalid_request', 'records, a cursor cut short', (o) => records(s.db, AS_QUILL, { type: 'agreement', cursor: ['typ_'] }, o)],
        ['invalid_request', 'read, neither a page nor a passage', (o) => readPage(s.db, AS_QUILL, { doc: D1 }, o)],
        ['invalid_request', 'read, a page past the last', (o) => readPage(s.db, AS_QUILL, { doc: D1, page: 999 }, o)],
        ['invalid_request', 'entity, a list of no such name', (o) => entity(s.db, AS_QUILL, { tag: HUB, list: 'everything' }, o)],
        ['invalid_request', 'entity, a name in clear', (o) => entity(s.db, AS_QUILL, { tag: 'Quill' }, o)],
        ['invalid_request', 'unit_history, a record of no such form', (o) => unitHistory(s.db, AS_QUILL, { record: ['x'] }, o)],
        ['invalid_request', 'record_search, no vector', (o) => recordSearch(s.db, AS_QUILL, { query: 'x' }, o)],
        ['invalid_request', 'records, a refusal longer than a reply', (o) => records(s.db, AS_QUILL, { type: 'agreement', [`quarry${'q'.repeat(24_000)}`]: 1 } as never, o)],
    ];
    for (const [code, what, asked] of cases) {
        const [agents, opened] = [await asked({ forModel: true }), await asked({ opened: true })] as [{ readonly error: string }, { readonly error: string }];
        assert.deepEqual(Object.keys(agents), ['error'], `${what}: the agent's, its words alone`);
        assert.deepEqual(opened, { error: opened.error, code, nextStep: TOOL_REFUSALS[code] }, what);
        assert.ok(weight(opened) <= REPLY_CHARACTERS && weight(agents) <= REPLY_CHARACTERS, `${what}: within a reply`);
        if (!what.endsWith('longer than a reply')) assert.equal(opened.error, agents.error, `${what}: the same words`);
    }
});

// @lesson -- red with periodOf quoting the day a call wrote (tools.ts): what a caller wrote came back in the refusal, through the opened door too.
test('@lesson records: a day that does not exist is refused by its key and its place in the period, never as written, never read into the next month', async () => {
    for (const [key, value, said] of [['event_in', ['2023-11-31', '2023-12-31'], '"event_in"\'s day at place 0, from 0, is no day of the calendar'],
        ['document_in', '2023-02-29', '"document_in" is no day of the calendar'], ['role_in', ['2023-01-01', '2023-04-31'], '"role_in"\'s day at place 1, from 0, is no day of the calendar'],
        ['held_in', ['2023-06-31', '2023-07-31'], '"held_in"\'s day at place 0, from 0, is no day of the calendar']] as const) {
        assert.equal(await refusal(records(s.db, AS_QUILL, { type: 'agreement', where: { [key]: value } })), said, key);
    }
    // The day after a real month's last is no day either; a leap year's 29 February is one.
    assert.equal(await refusal(records(s.db, AS_QUILL, { type: 'agreement', where: { event_in: '2023-02-29' } })), '"event_in" is no day of the calendar');
    await answered(records(s.db, AS_QUILL, { type: 'agreement', where: { event_in: '2024-02-29' } }));
});

test('@lesson records: a filter that can mean two things is refused naming its two readings', async () => {
    const said = await refusal(records(s.db, AS_QUILL, { type: 'person_role', where: { role: 'chair' } }));
    assert.match(said, /"field":\s*\{\s*"role"/, said);
    assert.match(said, /"participant"/, said);
    // Each reading, written as such, is read.
    const field = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'person_role', where: { field: { role: 'chair' } } }));
    assert.deepEqual(field.rows.map(recordOfRow), [W.roles.chair]);
    const role = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'person_role', where: { participant: PERSON(19), role: 'holder' } }));
    assert.equal(role.total, 3);
});

test('@lesson records: an empty filter is no "everything": an empty text, list or object is refused by its key', async () => {
    for (const where of [{ doc: [] }, { field: {} }, { contains: { object: '' } }, { participant: '' }, { role: ' ' }, { field: { object: '' } }]) {
        const said = await refusal(records(s.db, AS_QUILL, { type: 'agreement', where }));
        assert.ok(said.includes(Object.keys(where)[0]!), `${JSON.stringify(where)}: ${said}`);
    }
    for (const where of [{ contains: [] }, { contains_any: [''] }, { cell: {} }, { cell: { Value: '' } }, { doc: [] }]) {
        const said = await refusal(records(s.db, AS_QUILL, { type: 'table_line', where }));
        assert.ok(said.includes(Object.keys(where)[0]!), `${JSON.stringify(where)}: ${said}`);
    }
});

test('@lesson records: a role is compared as written, case aside, and an empty answer lists the roles the records write', async () => {
    const same = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { participant: supplier(3), role: 'SUPPLIER' } }));
    assert.ok((same.total ?? 0) > 0);
    const other = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { participant: supplier(3), role: 'suppliers' } }));
    assert.equal(other.total, 0);
    assert.match(other.empty ?? '', /^no unit of this type matches$/);
    assert.deepEqual(other.roles_written?.map((r) => r.role), ['supplier']);
});

test('@lesson records: with an event period, the undated records are counted apart, never inside', async () => {
    const page = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { participant: BUYER, event_in: ['2023-01-01', '2023-12-31'] } }));
    // Of the 30 of 2023, every tenth is undated: 27 inside, 3 apart; the 2024 edition's undated one is apart too, of no year.
    assert.equal(page.total, 27);
    assert.equal(page.undated, 4);
    const undated = new Set([9, 19, 29].map((k) => W.agreements[k]!));
    assert.ok(page.rows.every((r) => recordsOfRow(r).every((id) => !undated.has(id))), 'no unit of an undated record inside');
});

// @lesson -- red with the counts beside a page of units taken of every record of the type, whatever else is asked (storeReads.ts, readUnitPage, recordConditions'
// `bound`): a document that holds one agreement of no day said to hold four, or a record of another one said to name the participant.
test('@lesson records: those a period could not place, and those that only name the participant, are counted among the records that every other filter keeps', async () => {
    const [named] = await writeAlone(PROJECT, [{ type: 'agreement', statement: `${supplier(1)} quoted ${BUYER} a price.`, fields: { object: 'a quote' }, participants: [[supplier(1), 'supplier']] }]);
    try {
        const count = async (type: string, where: Record<string, unknown>, of: 'undated' | 'no_document_day' | 'no_role_period' | 'mentioned_only') => (await answered<RecordsReply>(records(s.db, AS_QUILL, { type, where })))[of] ?? 0;
        const [year, day, roles] = [{ event_in: ['2023-01-01', '2023-12-31'] }, { document_in: '2023-03-01' }, { participant: PERSON(19), role_in: ['2023-01-01', '2023-12-31'] }];
        const undated = [{}, { doc: D1 }, { doc: D2 }, { field: { object: 'Lot 9' } }, { field: { object: 'Lot 1' } }, { contains: { object: 'Lot 1' } }, { mentions: supplier(3) }].map((more) => count('agreement', { ...more, ...year }, 'undated'));
        assert.deepEqual(await Promise.all(undated), [5, 3, 1, 1, 0, 1, 2], 'the quote\'s among them where nothing else is asked');
        assert.deepEqual([await count('event', { participant: HUB, ...day }, 'no_document_day'), await count('event', { participant: HUB, field: { name: 'The hub met in March, 0.' }, ...day }, 'no_document_day')], [70, 1]);
        assert.deepEqual([await count('person_role', roles, 'no_role_period'), await count('person_role', { field: { role: 'chair' }, ...roles }, 'no_role_period')], [1, 0]);
        const naming = [{}, { doc: D1 }, { field: { object: 'Lot 3' } }, { field: { object: 'a quote' } }].map((more) => count('agreement', { participant: BUYER, ...more }, 'mentioned_only'));
        assert.deepEqual(await Promise.all(naming), [1, 0, 0, 1]);
    } finally { await s.sql`DELETE FROM core.memories WHERE project_id = ${PROJECT} AND memory_id = ${named!}`; }
});

// @lesson -- red with "document_in" read on the period a document covers: the register of 2023, issued in January 2024, was none of
// that month's documents, and the edition of 2024, issued in March, was. Red with a receipt's day read as stated, or as stated after it
// (storeReads.ts, statedWithin, statedOutside), a day on the days' edges outside them, a one-day period's day as none stated, or the
// reply's note silent on a document's day (tools.ts, `period_note`): the minutes, the edition and the meeting read where they are not.
test('@lesson records: the day a document says it was issued and a role\'s period are filters of their own, an unknown one counted apart', async () => {
    const of2024 = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { document_in: ['2024-03-01', '2024-03-31'] } }));
    // The edition's units, the restated agreement's among them with the register's record of it.
    assert.deepEqual(of2024.rows.flatMap(recordsOfRow).filter((id) => id !== W.restated).sort(), [...W.edition].sort());
    assert.match(of2024.period_note ?? '', /^a record whose period, or whose document's day, is unknown is counted apart, never inside/);
    const ofJanuary = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { document_in: ['2024-01-01', '2024-01-31'] } }));
    assert.deepEqual([ofJanuary.total, ofJanuary.no_document_day], [W.agreements.length, 0]);
    assert.ok(ofJanuary.rows.every((r) => recordsOfRow(r).some((id) => W.agreements.includes(id))), 'the register of 2023, issued in January 2024');
    const roles = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'person_role', where: { participant: PERSON(19), role_in: ['2023-01-01', '2023-12-31'] } }));
    // Chair to 2021 is no; director from June 2021, its end open, is yes in 2023; the adviser's role states no period.
    assert.deepEqual(roles.rows.map(recordOfRow), [W.roles.director]);
    assert.equal(roles.no_role_period, 1);
    const meetings = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'event', where: { participant: HUB, document_in: '2023-03-01' } }));
    assert.equal(meetings.total, 0, 'the minutes state no day of their own');
    assert.equal(meetings.no_document_day, 70, 'received after the day asked: stated then, or before');
    // Received before the days asked, the minutes were stated before them: none inside, none unknown.
    const later = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'event', where: { participant: HUB, document_in: ['2099-01-01', '2099-12-31'] } }));
    assert.deepEqual([later.total, later.no_document_day], [0, 0]);
    // Asked from the day the minutes were received: stated that day or before it, so neither inside the days nor before them, unknown.
    const [{ day, next }] = await s.sql<Array<{ day: string; next: string }>>`SELECT pg_catalog.to_char(stated_day, 'YYYY-MM-DD') AS day,
        pg_catalog.to_char(stated_day + 1, 'YYYY-MM-DD') AS next FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${D3}`;
    const received = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'event', where: { participant: HUB, document_in: [day, next] } }));
    assert.deepEqual([received.total, received.no_document_day], [0, 70], `${day} to ${next}`);
    // Beside an event's period, the edition issued within the days asked, on their edges too, is refused by neither: its records inside,
    // its record of no date counted undated.
    for (const days of [['2024-03-15', '2024-03-15'], ['2024-03-01', '2024-03-31']]) {
        const both = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { event_in: ['2024-01-01', '2024-12-31'], document_in: days } }));
        assert.deepEqual([both.total, both.undated, both.no_document_day], [W.edition.length - 1, 1, 0], days.join(' to '));
    }
    // A document of one day that states no day of issue: that day read as the one it states, inside the days that hold it, outside others.
    const oneDay = documentId(0x32);
    await writeDocument({ id: oneDay, owner: WREN, published: true, period: ['2024-05-03', '2024-05-03', 'the meeting of 3 May 2024'],
        passages: [{ page: 1, text: 'The meeting.' }], records: [{ type: 'event', passage: 1, statement: 'The hub met on its day.', fields: { name: 'The hub met on its day.' },
            participants: [[HUB, 'host'], [PERSON(500), 'guest']], event: ['2024-05-03', '2024-05-03'] }] });
    try {
        const counted = async (days: readonly [string, string]) => {
            const reply = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'event', where: { participant: HUB, document_in: days } }));
            return [reply.total, reply.no_document_day];
        };
        assert.deepEqual([await counted(['2024-04-01', '2024-04-30']), await counted(['2024-05-01', '2024-05-31']), await counted(['2024-06-01', '2024-06-30'])],
            [[0, 70], [1, 70], [0, 70]], 'the meeting\'s day: after April, within May, before June');
    } finally {
        await deleteDocument(oneDay);
    }
});

test('@lesson records: an empty answer says why: no record of the type in the memory, or none the filters keep', async () => {
    const none = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'product' }));
    assert.deepEqual([none.rows.length, none.total], [0, undefined], 'a read of a whole type counts no total');
    assert.match(none.empty ?? '', /holds no record of this type/);
    const filtered = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { participant: HUB } }));
    assert.match(filtered.empty ?? '', /^no unit of this type matches$/);
});

test('@lesson records: a filter the tool cannot read is an error that names it, never a filter dropped in silence', async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
        [{ type: 'agreement', filter: { participant: BUYER } }, 'filter'],
        [{ type: 'agreement', where: { doc: documentId(99) } }, '"doc"'],
        [{ type: 'agreement', where: { doc: D4 } }, '"doc"'],
        [{ type: 'agreement', where: { object: 'Lot 1' } }, '"where"\'s member at place 0, from 0'],
        [{ type: 'agreement', where: { event_in: 2023 } }, 'event_in'],
        [{ type: 'agreement', cursor: 'next' }, 'cursor'],
    ];
    for (const [call, named] of cases) {
        const said = await refusal(records(s.db, AS_QUILL, call));
        assert.ok(said.includes(named), `${JSON.stringify(call)}: ${said}`);
    }
});

// @lesson -- red with a refusal that writes the name a call gave (tools.ts, records): it holds that a type, a field or a filter the catalog
// does not hold is refused naming the member it stands in and listing what the catalog holds there, never the call's name -- on the tool
// the agent calls, whose names are its model's, and on an opened call's.
test('@lesson records: a type, a field or a filter the catalog does not hold is refused by its member, the catalog listed, never the name written; the call\'s type by its member too', async () => {
    const cases: Array<[Record<string, unknown>, string, RegExp]> = [
        [{ type: 'mirela_vostok' }, 'mirela_vostok', /^"type" names no type of the catalog: its types are .*"agreement".*"table_line"$/],
        [{ type: 'agreement', where: { mirela_vostok: BUYER } }, 'mirela_vostok', /^"where" names a filter a read of the type "type" names does not take: it takes "doc", .*"role_in", "held_in", its fields going in "field" or "contains": .*"object"/],
        [{ type: 'agreement', where: { field: { mirela_vostok: 'red' } } }, 'mirela_vostok', /^"field" names a field the type "type" names does not have: its fields are .*"terms"/],
        [{ type: 'agreement', where: { contains: { mirela_vostok: 'red' } } }, 'mirela_vostok', /^"contains" names a field the type "type" names does not have: its fields are /],
        [{ type: 'table_line', where: { mirela_vostok: { Value: 'x' } } }, 'mirela_vostok', /^"where" names a filter a read of table lines does not take: it takes "doc", "page", "table", "contains", "contains_any", "cell"$/],
    ];
    for (const [call, name, said] of cases) {
        const refused = await refusal(records(s.db, AS_QUILL, call));
        assert.match(refused, said, JSON.stringify(call));
        assert.ok(!refused.includes(name) && !refused.toLowerCase().includes('vostok'), `${JSON.stringify(call)}: ${refused}`);
    }
});

// @lesson -- red with records quoting a field the call wrote as a filter of its own, or the call's type, as the call spelt them (tools.ts):
// the catalog's names in the caller's spelling came back in the refusal, through the opened door too.
test('@lesson records: a field of the type written as a filter of its own is refused by its place among "where"\'s members, the type by its member, never as written', async () => {
    const refused = await refusal(records(s.db, AS_QUILL, { type: 'agreement', where: { doc: [], terms: 'net 30' } }));
    assert.match(refused, /^"where"'s member at place 1, from 0, is a field of the type "type" names, no filter: write \{"field":\{the field: its value\}\} or \{"contains":\{the field: a part of it\}\}$/, refused);
    assert.ok(!refused.includes('terms') && !refused.includes('agreement') && !refused.includes('net 30'), refused);
});

test('@lesson records: an amount is no filter of a read of records: its tag does not show its value; the field by its place in its filter, never as written', async () => {
    for (const [key, where] of [['field', { field: { amount: AMOUNT(2) } }], ['contains', { contains: { amount: 'AMOUNT' } }]] as const) {
        assert.equal(await refusal(records(s.db, AS_QUILL, { type: 'agreement', where })),
            `"${key}"'s member at place 0, from 0, is an amount: its tag does not show its value, and no read of records filters it`);
    }
});

test('@lesson records: a unit several records state is one row, whatever the filter reads of it: its front, the records stating it, the rest behind', async () => {
    // The ninth agreement of 2023, restated by the edition of 2024: one occurrence of two sources, read through the register's document alone.
    const page = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { doc: D1, field: { object: 'Lot 8' } } }));
    assert.deepEqual(page.rows.map((r) => recordsOfRow(r).sort()), [[W.restated, W.edition[0]!].sort()]);
    assert.deepEqual(page.rows[0]!.occurrence?.count, [1, 2], 'one occurrence or two: no reference joins the two sources');
    const once = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { doc: D1, field: { object: 'Lot 7' } } }));
    assert.deepEqual(once.rows.map(recordsOfRow), [[W.agreements[7]!]], 'a unit stated once, its record alone');
    // Twice inside one document and once in another: one unit, its three values standing beside each other, no source proving one.
    const twice = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'requirement', where: { doc: documentId(5) } }));
    assert.equal(twice.rows.length, 1);
    assert.deepEqual(recordsOfRow(twice.rows[0]!).sort(), [...W.unitTwice, ...W.unitElsewhere].sort());
    assert.deepEqual(twice.rows[0]!.undecided, ['reference']);
    assert.equal(twice.rows[0]!.front.reference!.length, 3);
});

test('@lesson records: a read of an extracted type says how many lines of its documents\' tables no record holds', async () => {
    const one = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { doc: D1, field: { object: 'Lot 1' } } }));
    assert.deepEqual(one.table_lines_no_record_holds, [{ document: D1, lines: 6, held: 2 }]);
    // The edition of 2024's units name the register of 2023 too, where the 9th lot the edition restates stands: each one's tables counted.
    const edition = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { doc: D2 } }));
    assert.deepEqual([...edition.table_lines_no_record_holds ?? []].sort((a, b) => (a.document < b.document ? -1 : 1)),
        [{ document: D1, lines: 6, held: 2 }, { document: D2, lines: 3, held: 0 }]);
});

// @lesson -- red with a records reply that says nothing of its key (tools.ts, keyNoteOf), with one that says it of a key written one way, or of
// a word and a tag that one row alone holds; or that the later of two occurrences holds, where each does.
test('@lesson records: a key\'s field that is a word in some rows and a tag in others, or under a tag of its own write, is said once by its name; one written one way is not', async () => {
    const row = (topic: unknown, more: Record<string, unknown> = {}, type = 'finding') => ({ type, statement: 'A finding.', fields: { topic: 'said in its key', finding: 'short' },
        participants: [[PERSON(0xb01), 'claimant']] as const, unit: { topic, ...more } });
    const said = async (rows: ReadonlyArray<ReturnType<typeof row>>) => {
        const ids = await writeAlone(PROJECT, rows);
        try {
            const reply = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: rows[0]!.type, where: { participant: PERSON(0xb01) } }));
            assert.equal(reply.returned, rows.length, 'a unit a record');
            return reply.key_note;
        } finally {
            await deleteRecords(ids);
        }
    };
    const [rose, lilac] = [PERSON(0xb02), PERSON(0xb03)];
    for (const [what, rows, fields] of [
        ['a word and a tag', [row('rose'), row(rose)], '"topic"'],
        ['a word beside a tag in one value', [row('lamp four'), row(`lamp ${rose}`)], '"topic"'],
        ['a list\'s item', [row(['rose', 'violet']), row(['rose', lilac])], '"topic"'],
        ['an amount, in one row alone', [row(AMOUNT(7))], '"topic"'],
        ['both, of two fields', [row('rose', { site: '[ADDRESS_' + 'b'.repeat(16) + '_1]' }), row(rose, { site: '[ADDRESS_' + 'c'.repeat(16) + '_1]' })], '"site", "topic"'],
    ] as const) assert.equal(await said(rows), `${fields}: rows whose key reads alike in clear are one thing`, what);
    // Of a type whose unit holds one value at a time, the later's.
    assert.equal(await said([row('rose', {}, 'requirement'), row(rose, {}, 'requirement')]), '"topic": rows whose key reads alike in clear are one thing; the later holds');
    for (const [what, rows] of [['words alone', [row('rose'), row('lilac')]], ['tags alone', [row(rose), row(lilac)]], ['a word and a tag in one row', [row([rose, 'violet'])]],
        ['a word in one field, a tag in another', [row('rose', { site: lilac }), row('lilac', { site: rose })]]] as const) assert.equal(await said(rows), undefined, what);
});

test('@lesson records: "participant" reads the participants alone, the records that only name it counted apart; "mentions" reads them all', async () => {
    // A record that names the buyer in its statement without listing it as a participant.
    const [named] = await writeAlone(PROJECT, [{ type: 'agreement', statement: `${supplier(1)} quoted ${BUYER} a price.`, fields: { object: 'a quote' }, participants: [[supplier(1), 'supplier']] }]);
    try {
        const listed = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { participant: BUYER } }));
        assert.equal(listed.total, 39);
        assert.equal(listed.mentioned_only, 1);
        const mentions = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { mentions: BUYER } }));
        assert.equal(mentions.total, 40);
    } finally {
        await s.sql`DELETE FROM core.memories WHERE project_id = ${PROJECT} AND memory_id = ${named!}`;
    }
});

test('@lesson records: a record the reader may not read is neither shown nor counted, its writer reads it', async () => {
    const quill = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'event', where: { participant: SIXTY } }));
    assert.equal(quill.total, 60);
    assert.ok(!quill.rows.some((r) => recordsOfRow(r).includes(W.fernPrivate)));
    const fern = await answered<RecordsReply>(records(s.db, AS_FERN, { type: 'event', where: { participant: SIXTY } }));
    assert.equal(fern.total, 61);
});

// ------------------------------------------------------------------------------------------------------------- table lines

/** Every page of a read of table lines from its first. */
async function everyLinesPage(call: Record<string, unknown>) {
    const pages: TableLinesReply[] = [];
    let cursor: unknown;
    for (let n = 0; n < 100; n++) {
        const page = await answered<TableLinesReply>(records(s.db, AS_QUILL, { ...call, ...(cursor === undefined ? {} : { cursor }) }));
        pages.push(page);
        if (page.complete) return pages;
        cursor = page.next_cursor;
    }
    assert.fail('no last page in 100');
}

test('@lesson table lines: every line of every table as written, in one order, a page at a time, with its table\'s first line', async () => {
    const pages = await everyLinesPage({ type: 'table_line' });
    const rows = pages.flatMap((p) => p.rows);
    assert.equal(pages[0]!.total, 9);
    assert.deepEqual(rows.map((r) => [r.document, r.table, r.line]), [[D1, 1, 1], [D1, 1, 2], [D1, 1, 3], [D1, 1, 4], [D1, 1, 5], [D1, 1, 6], [D2, 1, 1], [D2, 1, 2], [D2, 1, 3]]);
    assert.deepEqual(rows[3]!.cells, ['Lot 3', BUYER, supplier(3), '1,250']);
    assert.deepEqual(pages[0]!.tables.find((t) => t.document === D1)?.first_line, ['Lot', 'Buyer', 'Supplier', 'Value']);
    const narrow = await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { doc: D1, contains: [BUYER, 'Lot'], contains_any: [supplier(1), supplier(2)] } }));
    assert.deepEqual(narrow.rows.map((r) => r.line), [2, 3]);
    const pageTwo = await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { page: 2, table: 1 } }));
    assert.equal(pageTwo.total, 6);
});

test('@lesson table lines: a cell by its column\'s name; a table with no such column gives no line, and is said; a line of another shape, said', async () => {
    const value = await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { cell: { value: [AMOUNT(2), AMOUNT(3), AMOUNT(6)] } } }));
    assert.deepEqual(value.rows.map((r) => [r.document, r.line]), [[D1, 2], [D1, 3], [D1, 6]]);
    assert.equal(value.tables_with_no_such_column, 1, 'the edition of 2024 names it Amount');
    assert.deepEqual(value.their_first_lines, [['Lot', 'Buyer', 'Supplier', 'Amount']]);
    assert.equal(value.lines_of_another_shape, 1, 'the line of three cells');
    const both = await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { cell: { Supplier: supplier(2) } } }));
    assert.deepEqual(both.rows.map((r) => [r.document, r.line]), [[D1, 3], [D2, 2]]);
    // The line of three cells holds the fourth supplier where the third column stands: which cell it lacks is unknown, so no name reads it.
    const shape = await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { doc: D1, cell: { Supplier: supplier(4) } } }));
    assert.deepEqual([shape.total, shape.lines_of_another_shape], [0, 1]);
});

test('@lesson table lines: a page past its characters keeps no line past them, the line that did not fit the first of the next page', async () => {
    const wide = documentId(10);
    await writeDocument({ id: wide, owner: WREN, published: true, records: [],
        passages: [{ page: 1, table: { no: 1, lines: Array.from({ length: 50 }, (_, k) => [`Row ${k}`, `${'a wide cell, '.repeat(20)}${k}`]) } }] });
    try {
        const pages = await everyLinesPage({ type: 'table_line', where: { doc: wide } });
        assert.ok(pages.length > 1);
        assert.deepEqual(pages.flatMap((p) => p.rows.map((r) => r.line)), Array.from({ length: 50 }, (_, k) => k + 1));
        for (const page of pages) assert.ok(weight(page) <= REPLY_CHARACTERS, `a page of ${weight(page)} characters`);
    } finally {
        await s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${wide}`;
    }
});

test('@lesson table lines: an empty answer says whether the memory holds no line or none the filters keep', async () => {
    const none = await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { contains: 'no such word' } }));
    assert.equal(none.total, 0);
    assert.match(none.empty ?? '', /no table line matches/);
    const elsewhere = await answered<TableLinesReply>(records(s.db, { ...AS_QUILL, scope: { projectId: ALONE, clusterIds: [SPACE] } }, { type: 'table_line' }));
    assert.match(elsewhere.empty ?? '', /holds no table line/);
});

// @lesson -- red with a unit's line taken by the day its document states alone (storeReads.ts, readLinesAsRows): of plain values no proof
// orders, the memory said's and the one day's taken; and red with a day a copy or a document of no day does not state given as one
// (namedLines' documentDay): its value named with its receipt's day.
test('@lesson table lines as rows: of a unit an edition of a year issued on a day, a memory said, a document of one day, a copy and a document of no day state with plain values, none is taken: each value is named, the latest stated first, with the day its document states -- the issued day, the memory said\'s writtenAt, the one day\'s --, a copy\'s and a document of no day\'s none', async () => {
    const [said, undated, copy, oneDay] = [documentId(0x30), documentId(0x31), documentId(0x33), documentId(0x34)];
    const table = (...lines: ReadonlyArray<readonly [string, string]>): PassageSpec[] => [{ page: 1, table: { no: 1, lines: [['Lot', 'Amount'], ...lines] } }];
    await writeDocument({ id: said, owner: WREN, published: true, said: true, records: [], passages: table(['Lot 8', 'as said']) });
    await writeDocument({ id: oneDay, owner: WREN, published: true, period: ['2026-12-01', '2026-12-01', 'the day of the count'], records: [], passages: table(['Lot 9', 'of its day']) });
    await writeDocument({ id: copy, owner: WREN, published: true, said: true, copied: true, records: [], passages: table(['Lot 8', 'as copied']) });
    await writeDocument({ id: undated, owner: WREN, published: true, records: [], passages: table(['Lot 8', 'of no day'], ['Lot 9', 'of no day']) });
    try {
        // The day the memory said states, its writtenAt's in UTC (no zone), on which it is read.
        const today = new Date().toISOString().slice(0, 10);
        const { rows, counts } = await readLinesAsRows(s.db, { ...AS_QUILL, day: today, documentIds: [D2, said, oneDay, copy, undated], value: { names: ['Amount'] },
            unit: { names: ['Lot'] } });
        assert.deepEqual(rows.map((r) => [r.unit, r.documentId, r.value]), [['Lot 30', D2, AMOUNT(41)]], 'the unit one document states, alone');
        assert.deepEqual((counts.statedTwice ?? []).map((u) => [u.unit, u.values.map((v) => [v.documentId, v.cell, v.day])]), [
            ['Lot 8', [[undated, 'of no day', null], [copy, 'as copied', null], [said, 'as said', today], [D2, AMOUNT(40), '2024-03-15']]],
            ['Lot 9', [[undated, 'of no day', null], [oneDay, 'of its day', '2026-12-01']]],
        ]);
    } finally {
        for (const id of [said, oneDay, copy, undated]) await deleteDocument(id);
    }
});

// @lesson -- red with the first context's day read off attestation, or a one-day period's day given as its receipt (storeReads.ts,
// readAgentContext; serve.ts, contextDocumentOf): the agent was told a receipt the document never had, or a day it states as a receipt.
test('@lesson the first context lists each document\'s day: the one its row states, issued or of one day, bare, else its receipt, which only bounds it, so marked', async () => {
    const oneDay = documentId(0x35);
    await writeDocument({ id: oneDay, owner: WREN, published: true, period: ['2042-05-03', '2042-05-03', 'the meeting of 3 May 2042'],
        passages: [{ page: 1, text: 'The agenda.' }], records: [] });
    try {
        const context = await readAgentContext(s.db, { ...AS_QUILL, space: SPACE, lists: true });
        const [{ receipt }] = await s.sql<Array<{ receipt: string }>>`SELECT pg_catalog.to_char(pg_catalog.timezone('UTC', version_at)::date, 'YYYY-MM-DD') AS receipt
            FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${D3}`;
        const dayOf = (id: string) => { const d = context.documents.find((c) => c.documentId === id)!; return [d.stated, d.received, contextDocumentOf(d).day]; };
        assert.deepEqual([dayOf(D2), dayOf(oneDay), dayOf(D3)],
            [['2024-03-15', null, '2024-03-15'], ['2042-05-03', null, '2042-05-03'], [null, receipt, `received ${receipt}`]]);
    } finally {
        await deleteDocument(oneDay);
    }
});

// @lesson -- red with a type's members left out of the first context's read (storeReads.ts, readAgentContext's newest; serve.ts,
// contextTypeOf): the agent was told a type's fields alone, not how its records follow one another.
test('@lesson the first context reads each type\'s succession, subject, reference and common order off its newest version', async () => {
    await s.sql`INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject, common_order)
        VALUES (${PROJECT}, 'survey_item', 1, 'declared', 'An item of a survey.', ${s.sql.json([{ name: 'berth', type: 'string', description: 'The berth.', required: true }])},
            '["berth"]', 'state', '[["berth"]]', true)`;
    try {
        const context = await readAgentContext(s.db, { ...AS_QUILL, space: SPACE, lists: true });
        const item = context.types.find((t) => t.typeName === 'survey_item');
        assert.ok(item !== undefined, JSON.stringify(context.types.map((t) => t.typeName)));
        const shown = contextTypeOf(item);
        assert.deepEqual([shown.succession, shown.subject, shown.reference, shown.commonOrder], ['state', [['berth']], null, true]);
    } finally {
        await s.sql`DELETE FROM core.record_types WHERE project_id = ${PROJECT} AND type_name = 'survey_item'`;
    }
});

// ------------------------------------------------------------------------------------------------------------- read

test('@lesson read: a page whole, in order, a table line by line each with its number; a passage names its page', async () => {
    const two = await answered<PageReply>(readPage(s.db, AS_QUILL, { doc: D1, page: 2 }));
    assert.equal(two.complete, true);
    assert.equal(two.last_page, 3);
    assert.deepEqual(two.passages.map((p) => p.passage), [2]);
    assert.equal(two.passages[0]!.table, 1);
    assert.deepEqual(two.passages[0]!.lines?.slice(0, 2), ['1: Lot | Buyer | Supplier | Value', `2: Lot 1 | ${BUYER} | ${supplier(1)} | ${AMOUNT(2)}`]);
    const byPassage = await answered<PageReply>(readPage(s.db, AS_QUILL, { doc: D1, passage: 3 }));
    assert.equal(byPassage.page, 3);
    assert.match(byPassage.passages[0]!.text ?? '', /signed the register/);
    assert.match(await refusal(readPage(s.db, AS_QUILL, { doc: D1, page: 2, lines: 3 })), /lines/);
});

test('@lesson read: a refusal names its member by its place, "doc", "passage" or "page", with its next step, and holds no value its call wrote, in its text or its JSON', async () => {
    // Values no refusal holds by chance: an id of quotes and a backslash, which its JSON writes otherwise, and numbers no text here holds.
    const refused = async (read: StoreRead, call: Record<string, unknown>) => {
        const reply = await readPage(s.db, read, call);
        const text = await refusal(Promise.resolve(reply));
        const values = [call.doc, call.passage, call.page].flat().filter((value) => value !== undefined).map(String);
        for (const form of values.flatMap((value) => [value, JSON.stringify(value).slice(1, -1)])) {
            assert.ok(!text.includes(form) && !JSON.stringify(reply).includes(form), `${form} in ${JSON.stringify(reply)}`);
        }
        return text;
    };
    const step = 'give a document\'s id as a search\'s row or a tool\'s reply names it';
    // A document no store holds and one another writer keeps private: one refusal, which tells neither from the other.
    assert.equal(await refused(AS_QUILL, { doc: 'doc_"q\\u"', page: 4321 }), `"doc" names no document this reader may read: ${step}`);
    assert.equal(await refused(AS_QUILL, { doc: D4, passage: 4321 }), `"doc" names no document this reader may read: ${step}`);
    assert.equal(await refused({ ...AS_QUILL, filters: { source: 'said' } }, { doc: D1, page: 4321 }),
        `"doc" names no document this reader may read with the writers and the source its call names: ${step}`);
    const passage = '"passage" takes one passage\'s number of the document "doc" names: give one as a search\'s row or a tool\'s reply names it';
    assert.equal(await refused(AS_QUILL, { doc: D1, passage: 8765 }), passage);
    assert.equal(await refused(AS_QUILL, { doc: D1, passage: [8765, 8764] }), passage);
    assert.equal(await refused(AS_QUILL, { doc: D1, page: 9876 }), '"page" takes a page of the document "doc" names that holds a passage: give one from 1 to 3');
});

// @lesson -- red with the id of the document refused written back into the refusal (tools.ts, documentsOf): the records' and the lines' "doc"
// hands back a caller's text.
test('@lesson records and table lines: the "doc" filter\'s refusal names its member by its place, with its next step, and holds no id its call wrote, of a list either', async () => {
    const step = '"doc" names no document this reader may read: give each document\'s id as a search\'s row or a tool\'s reply names it';
    for (const [reply, doc] of [
        [await records(s.db, AS_QUILL, { type: 'agreement', where: { doc: 'doc_"q\\u"' } }), 'doc_"q\\u"'],
        [await records(s.db, AS_QUILL, { type: 'agreement', where: { doc: [D1, D4] } }), D4],
        [await records(s.db, AS_QUILL, { type: 'table_line', where: { doc: D4 } }), D4],
    ] as const) {
        assert.equal(await refusal(Promise.resolve(reply)), step);
        for (const form of [doc, JSON.stringify(doc).slice(1, -1)]) assert.ok(!JSON.stringify(reply).includes(form), JSON.stringify(reply));
    }
});

test('@lesson read: a page past one reply comes in parts, each within its characters, the next named, no passage cut', async () => {
    const long = documentId(9);
    await writeDocument({ id: long, owner: WREN, published: true, records: [],
        passages: Array.from({ length: 8 }, (_, k) => ({ page: 1, text: `Part ${k}: ${'a long line of the page, '.repeat(90)}` })) });
    try {
        const parts: PageReply[] = [];
        let cursor: unknown;
        for (;;) {
            const part = await answered<PageReply>(readPage(s.db, AS_QUILL, { doc: long, page: 1, ...(cursor === undefined ? {} : { cursor }) }));
            parts.push(part);
            assert.ok(weight(part) <= REPLY_CHARACTERS);
            if (part.complete) break;
            cursor = part.next_cursor;
        }
        assert.ok(parts.length > 1);
        assert.deepEqual(parts.flatMap((p) => p.passages.map((x) => x.passage)), [1, 2, 3, 4, 5, 6, 7, 8]);
        assert.ok(parts.flatMap((p) => p.passages).every((p) => p.text?.endsWith('a long line of the page, ')));
    } finally {
        await s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${long}`;
    }
});

// ------------------------------------------------------------------------------------------------------------- entity

test('@lesson entity: where the memory holds a tag, at no generation that one alone -- its passages and records by document -- and its roles', async () => {
    const e = await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: JOHN_SMITH }));
    assert.equal(e.found, true);
    assert.deepEqual(e.places, [{ document: D1, passages: 2, records: 0 }]);
    const buyer = await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: BUYER }));
    assert.deepEqual(buyer.places, [{ document: D1, passages: 1, records: 30 }, { document: D2, passages: 1, records: 10 }, { document: D3, passages: 0, records: 3 }]);
    assert.deepEqual(buyer.roles.map((r) => [r.role, r.records]), [['buyer', 40], ['organization', 3]]);
});

test('@lesson entity: the tags that share a part of a person\'s name: the same surname likely the same, a first name alone weak; never merged', async () => {
    const e = await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: JOHN_SMITH }));
    assert.deepEqual(e.likely_same_entity?.map((c) => [c.tag, c.shares]), [[MARY_SMITH, 'surname']]);
    assert.deepEqual(e.shares_one_word?.map((c) => [c.tag, c.shares]), [[JOHN_DOE, 'first name']]);
    assert.equal(e.tag, JOHN_SMITH, 'the tag asked for, never another');
    const list = await answered<{ total: number; complete: boolean; candidates: Array<{ tag: string; sign: string }> }>(
        entity(s.db, AS_QUILL, { tag: JOHN_SMITH, list: 'candidates' }));
    assert.equal(list.total, 2);
    assert.equal(list.complete, true);
    assert.deepEqual(list.candidates.map((c) => [c.tag, c.sign]), [[MARY_SMITH, 'likely the same entity'], [JOHN_DOE, 'weak']]);
});

test('@lesson entity: the forms the documents write as one, each with where it stands; a tag the memory does not hold says so', async () => {
    const e = await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: LONG }));
    assert.deepEqual(e.written_as_one_with, [{ tag: SHORT, passages: 1, records: 2 }]);
    const absent = await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: ORG(999) }));
    assert.equal(absent.found, false);
    assert.match(absent.empty ?? '', /holds this tag in no passage and no record/);
});

test('@lesson entity: an entity\'s records and passages read whole, a page at a time, complete only at the end', async () => {
    const ids: string[] = [];
    let cursor: unknown;
    for (let n = 0; n < 20; n++) {
        const page = await answered<{ total: number; complete: boolean; next_cursor?: unknown; records: Array<{ id: [string, string]; roles: string[] }> }>(
            entity(s.db, AS_QUILL, { tag: HUB, list: 'records', ...(cursor === undefined ? {} : { cursor }) }));
        assert.equal(page.total, 70);
        ids.push(...page.records.map((r) => idOf(r.id)));
        assert.ok(page.records.every((r) => r.roles.includes('host')));
        if (page.complete) break;
        cursor = page.next_cursor;
    }
    assert.deepEqual(ids, [...W.hub].sort());
    const passages = await answered<{ total: number; complete: boolean; passages: Array<{ document: string; passage: number }> }>(
        entity(s.db, AS_QUILL, { tag: JOHN_SMITH, list: 'passages' }));
    assert.deepEqual(passages.passages.map((p) => [p.document, p.passage]), [[D1, 1], [D1, 3]]);
    // Long passages that name one person: a page of them within its characters, every passage once.
    const named = documentId(11);
    await writeDocument({ id: named, owner: WREN, published: true, records: [],
        passages: Array.from({ length: 9 }, (_, k) => ({ page: 1, text: `${PERSON(900)} wrote part ${k}: ${'a long line of the page, '.repeat(90)}` })) });
    try {
        const seen: number[] = [];
        let at: unknown;
        for (let n = 0; n < 20; n++) {
            const page = await answered<{ complete: boolean; next_cursor?: unknown; passages: Array<{ passage: number }> }>(
                entity(s.db, AS_QUILL, { tag: PERSON(900), list: 'passages', ...(at === undefined ? {} : { cursor: at }) }));
            assert.ok(weight(page) <= REPLY_CHARACTERS, `a page of ${weight(page)} characters`);
            seen.push(...page.passages.map((p) => p.passage));
            if (page.complete) break;
            at = page.next_cursor;
        }
        assert.deepEqual(seen, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    } finally {
        await s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${named}`;
    }
    assert.match(await refusal(entity(s.db, AS_QUILL, { tag: HUB, list: 'everything' })), /list/);
    assert.match(await refusal(entity(s.db, AS_QUILL, { tag: HUB, type: 'event' })), /type/);
});

// ------------------------------------------------------------------------------------------------------------- graph

const shownIds = (g: GraphReply) => g.hops.flatMap((h) => h.shown.map((e) => idOf(e.record)));

test('@lesson graph: the records an entity takes part in, each with its participants, their roles and its dates, the first twelve shown', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: MEETING[3] }));
    assert.equal(g.complete, true);
    const [edge] = g.hops[0]!.shown;
    assert.equal(idOf(edge!.record), W.meeting);
    assert.equal(edge!.participants.length, PARTICIPANTS_SHOWN);
    assert.equal(edge!.participants_more, 3);
    assert.deepEqual(edge!.event_period, { from: '2023-07-01', to: '2023-07-01', label: 'as the record states it' });
    assert.equal(g.entities_reached, 14);
});

// @lesson -- red with the graph's records shown with no writing (tools.ts, graph's edges; storeReads.ts, readTraversal's documents and day
// orders): the model reads a graph's records with no day and no writer, where every other tool's rows say them.
test('@lesson graph: each record says its writing as the records tool says a record\'s -- its document\'s day and its place in that day among the records kept, its writer --, the instant to its writer alone; the model reads it as one label', async () => {
    const at = (document: string, instant: string, ticket: number) => s.sql`
        UPDATE core.documents SET version_at = ${instant}, version_ticket = ${ticket}, speaker = 'person', source = 'document' WHERE project_id = ${PROJECT} AND document_id = ${document}`;
    await at(D2, '2026-11-30T09:00:00Z', 7);
    await at(D1, '2026-11-30T08:00:00Z', 5);
    try {
        type Written = { readonly written_at?: string; readonly order?: number | null; readonly source?: string; readonly speaker?: string; readonly mine?: boolean;
            readonly app?: string | null; readonly host?: string | null; readonly version?: number; readonly written?: string };
        const edges = async (read: StoreRead, forModel = false) => (await answered<GraphReply>(graph(s.db, read, { start: supplier(1) }, forModel ? { forModel } : {})))
            .hops[0]!.shown as Array<Edge & Written>;
        const of = (shown: Array<Edge & Written>, document: string) => shown.find((e) => e.document === document)!;
        const writing = (e: Written) => [e.written_at, e.order, e.source, e.speaker, e.mine, e.app, e.host, e.version];
        const theirs = await edges(AS_QUILL);
        assert.deepEqual(writing(of(theirs, D1)), ['2026-11-30', 1, 'document', 'person', false, null, null, 1], 'another\'s: its day, first of its day');
        assert.deepEqual(writing(of(theirs, D2)), ['2026-11-30', 2, 'document', 'person', false, null, null, 1], 'second of its day');
        const own = await edges({ ...AS_QUILL, reader: subject(WREN) });
        assert.deepEqual(writing(of(own, D1)), ['2026-11-30T08:00:00.000000Z', 1, 'document', 'person', true, null, null, 1], 'its writer: the instant');
        const model = await edges(AS_QUILL, true);
        assert.deepEqual([...new Set(model.map((e) => e.written))].sort(), ['2026-11-30 #1 by person', '2026-11-30 #2 by person']);
        assert.ok(model.every((e) => e.written_at === undefined && e.mine === undefined), 'one label, no member of the client\'s');
    } finally {
        await s.sql`UPDATE core.documents SET version_at = now(), version_ticket = 1 WHERE project_id = ${PROJECT} AND document_id IN (${D1}, ${D2})`;
    }
});

test('@lesson graph: up to four steps, each a step further, a depth past four refused by its name', async () => {
    const two = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: CHAIN[0], depth: 2 }));
    assert.deepEqual(shownIds(two), W.chain.slice(0, 2));
    const four = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: CHAIN[0], depth: 4 }));
    assert.deepEqual(shownIds(four), W.chain);
    assert.equal(four.entities_reached, 4);
    assert.match(await refusal(graph(s.db, AS_QUILL, { start: CHAIN[0], depth: 5 })), /depth/);
});

// @lesson -- red with a start written in clear refused with no next step (tools.ts, identityOf): a name the memory does not hold, which the
// model writes as it knows it, ends its graph with nothing to do.
test('@lesson graph: a start that is no tag of an identity -- a name written in clear, which the memory holds under no tag -- is refused with its next step, a search of its words', async () => {
    for (const start of ['John Kennedy', '', '  ']) {
        assert.equal(await refusal(graph(s.db, AS_QUILL, { start })), '"start" takes one tag of an identity, as the texts write it: a name the memory holds is written by its tag; '
            + 'one written in clear is read by a search of its words ("search")', JSON.stringify(start));
    }
});

test('@lesson graph: an entity in more than sixty records is followed through its first sixty, the reply not complete and saying where', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: HUB }));
    assert.equal(GRAPH_CAP, 60);
    assert.equal(g.complete, false);
    assert.deepEqual(g.cut_at?.map((c) => [c.entity, c.records, idOf(c.after)]), [[HUB, 70, [...W.hub].sort()[59]]]);
    assert.equal(g.hops[0]!.records, 60);
});

test('@lesson graph: the roles and the period apply before the cut of sixty: a hub\'s records of one month are not lost behind its first sixty', async () => {
    const march = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: HUB, at: ['2023-03-01', '2023-03-31'] }));
    assert.deepEqual(shownIds(march), W.hubLate);
    assert.equal(march.complete, true);
    const chaired = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: HUB, roles: 'chair' }));
    assert.deepEqual(shownIds(chaired), W.hubLate);
    assert.deepEqual(chaired.roles_held_by_the_entity_reached_through, { records: 0, of: 5 });
});

test('@lesson graph: a record is counted once whatever the roles an entity has in it: thirty-one records of two roles each are thirty-one', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: TWO_ROLES }));
    assert.equal(g.hops[0]!.records, 31);
    assert.equal(g.cut_at, undefined, 'thirty-one records, under the cut of sixty');
    assert.deepEqual(new Set(shownIds(g)), new Set(W.twoRoles.slice(0, shownIds(g).length)));
    assert.ok(g.hops[0]!.shown.every((edge) => JSON.stringify(edge.via) === JSON.stringify([TWO_ROLES])), 'each record reached once through the entity');
});

test('@lesson graph: the degree counts the records the reader may read alone: sixty readable and one private are sixty, none cut', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: SIXTY }));
    assert.equal(g.hops[0]!.records, 60);
    assert.equal(g.cut_at, undefined, 'no identity cut');
    assert.ok(!shownIds(g).includes(W.fernPrivate));
    const fern = await answered<GraphReply>(graph(s.db, AS_FERN, { start: SIXTY }));
    assert.deepEqual(fern.cut_at?.map((c) => [c.entity, c.records]), [[SIXTY, 61]], 'its writer reads sixty-one');
});

test('@lesson graph: with a period, a record of no date is counted apart, neither kept nor followed', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: DATED, at: ['2023-01-01', '2023-12-31'], depth: 2 }));
    assert.deepEqual(shownIds(g), [W.dated.inside]);
    assert.equal(g.undated, 1);
    assert.equal(g.entities_reached, 1, 'the undated record\'s other party is not reached');
    // A role's period stands for a record that states none of its own: an open end reaches the period asked.
    const role = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: PERSON(19), at: '2023-05-01' }));
    assert.deepEqual(shownIds(role), [W.roles.director]);
    assert.equal(role.undated, 1, 'the adviser\'s role, of no period');
});

test('@lesson graph: an entity no record lists as a participant is said, with where its tag stands', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: JOHN_SMITH }));
    assert.equal(g.hops[0]!.records, 0);
    assert.match(g.no_relation ?? '', /no record lists this entity as a participant; the memory holds its tag in 0 records and 2 passages/);
});

test('@lesson graph: "complete" is said of the start\'s class, at most 257 identities, and the forms written as one with it are named with their records read', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: LONG }));
    assert.equal(g.complete, true);
    assert.match(g.complete_scope, /^the start's class at the answer's generation -- its tag and each identity of its class, at most 257/);
    assert.deepEqual(g.written_as_one_with, [{ tag: SHORT, records: 2, read_here: 0 }]);
    assert.match(g.written_as_one_note ?? '', /2 records/);
});

test('@lesson graph: a key the tool does not read is refused by its name', async () => {
    for (const [call, named] of [[{ start: HUB, type: 'event' }, 'type'], [{ start: HUB, role: 'chair' }, 'role'], [{ start: HUB, at: '2023-02-30' }, '"at" is no day of the calendar'],
        [{ start: 'the hub' }, 'start'], [{ start: HUB, roles: [] }, 'roles']] as const) {
        const said = await refusal(graph(s.db, AS_QUILL, call));
        assert.ok(said.includes(named), `${JSON.stringify(call)}: ${said}`);
    }
    // A day that does not exist by its key alone, never as written.
    assert.equal(await refusal(graph(s.db, AS_QUILL, { start: HUB, at: '2023-02-30' })), '"at" is no day of the calendar');
});

test('@lesson graph: a hop shows the records that fit one reply, says how many it leaves out and how to read them', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: BUYER, depth: 2 }));
    assert.ok(weight(g) <= REPLY_CHARACTERS, `${weight(g)}`);
    const hidden = g.hops.reduce((n, h) => n + (h.not_shown ?? 0), 0);
    assert.ok(hidden > 0, 'records left out of the reply');
    assert.equal(g.complete, false);
    assert.ok(g.how_to_read_the_rest !== undefined);
});

// @lesson -- red with an identity's degree counted of every record it reaches, kept by the period or not (storeReads.ts, stepDegrees):
// sixty records within the period and ten outside are cut at seventy, and sixty-five within are said seventy.
test('@lesson graph: an identity is cut by its records within the period alone: sixty within and more outside are no cut, sixty-five within are cut at sixty-five', async () => {
    const cutOf = async (at: readonly [string, string]) => (await answered<GraphReply>(graph(s.db, AS_QUILL, { start: HUB, at }))).cut_at?.map((c) => [c.entity, c.records]);
    // The hub's sixty-five meetings of 2022, five of them in December, beside its five of March 2023.
    assert.deepEqual([await cutOf(['2022-01-01', '2022-11-30']), await cutOf(['2022-01-01', '2022-12-31'])], [undefined, [[HUB, 65]]]);
});

// @lesson -- red with a record's participants shown in another order than their places in it (storeReads.ts, besideOf, read beside a
// traversal's records): the first twelve are the twelve first written.
test('@lesson graph: an edge shows the first twelve participants of its record in their order, and the step after reads the record no more', async () => {
    const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: MEETING[3], depth: 2 }));
    assert.deepEqual(g.hops.map((h) => [h.depth, h.from, h.records]), [[1, 1, 1], [2, 14, 0]]);
    assert.deepEqual(g.hops[0]!.shown[0]!.participants.map((p) => [p.tag, p.role]), MEETING.slice(0, 12).map((p) => [p, 'attendee']));
});

// @lesson -- red with the records of no date of each step counted apart and added (storeReads.ts, readTraversal, `undated`): a record of
// no date reached at two steps and kept at neither is counted twice.
test('@lesson graph: a record of no date that two steps reach, kept at neither, is counted undated once', async () => {
    const [start, other] = [PERSON(0xd10), PERSON(0xd11)];
    const doc = documentId(0xd1);
    await writeDocument({ id: doc, owner: WREN, published: true, passages: [{ page: 1, text: `${start} and ${other} met twice.` }], records: [
        { type: 'event', statement: `${start} met ${other} in May.`, fields: { name: 'In May' }, participants: [[start, 'party'], [other, 'party']], event: ['2023-05-01', '2023-05-01'] },
        { type: 'event', statement: `${start} met ${other}, no one says when.`, fields: { name: 'Some day' }, participants: [[start, 'party'], [other, 'party']] },
    ] });
    try {
        const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start, depth: 2, at: ['2023-01-01', '2023-12-31'] }));
        assert.deepEqual([g.hops.map((h) => [h.depth, h.from, h.records]), g.undated], [[[1, 1, 1], [2, 1, 0]], 1]);
    } finally {
        await deleteDocument(doc);
    }
});

// @lesson -- red with a form's records read here counted of all its records, or of its first sixty whether the graph read them or not
// (storeReads.ts, readTraversal, `forms`): what the note counts unread is of the form's first sixty, those the graph did not keep.
test('@lesson graph: a form written as one with the start counts its records, and of its first sixty those the graph read', async () => {
    const [start, form] = [ORG(0xd20), ORG(0xd21)];
    const doc = documentId(0xd2);
    // Sixty-one records of the form, the start in the sixty after the first: the graph keeps those sixty, fifty-nine of the form's first sixty.
    const ids = await writeDocument({ id: doc, owner: WREN, published: true, passages: [{ page: 1, text: `${start} (${form}).` }], forms: [[start, form]],
        records: Array.from({ length: GRAPH_CAP + 1 }, (_, k): RecordSpec => ({ type: 'event', statement: `The form met, ${k}.`, fields: { name: `The form ${k}` },
            participants: k === 0 ? [[form, 'party']] : [[form, 'party'], [start, 'party']] })) });
    try {
        const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start }));
        assert.deepEqual([g.hops[0]!.records, g.cut_at], [GRAPH_CAP, undefined]);
        assert.ok(shownIds(g).every((id) => ids.slice(1).includes(id)), 'the records of the start, the form\'s first not among them');
        assert.deepEqual(g.written_as_one_with, [{ tag: form, records: GRAPH_CAP + 1, read_here: GRAPH_CAP - 1 }]);
        assert.match(g.written_as_one_note ?? '', /: 2 records of them were not read here/);
    } finally {
        await deleteDocument(doc);
    }
});

// @lesson -- red with the places a graph that keeps no record names read otherwise than "entity" reads them (storeReads.ts, readTraversal,
// `places`): the counts it names to read with "entity" are the ones "entity" gives, of the tag alone or of its class at the generation.
test('@lesson graph: where it keeps no record, it names the records and passages that hold its start\'s tag, as "entity" counts them', async () => {
    const g = await publishedClasses([[BUYER, supplier(1)]]);
    for (const read of [AS_QUILL, atGeneration(g)]) {
        const said = await answered<EntityReply>(entity(s.db, read, { tag: BUYER }));
        const [records, passages] = [said.places.reduce((n, p) => n + p.records, 0), said.places.reduce((n, p) => n + p.passages, 0)];
        assert.ok(records > 0 && passages > 0, JSON.stringify(said.places));
        const none = await answered<GraphReply>(graph(s.db, read, { start: BUYER, roles: 'nobody' }));
        assert.equal(none.no_relation, `no record under these roles and dates lists this entity as a participant; the memory holds its tag in ${records} records and `
            + `${passages} passages: read them with "entity"`);
    }
});

// ------------------------------------------------------------------------------------------------------------- record search

test('@lesson record_search: the best twelve, nearest first, said to be no complete set; a record the reader may not read takes no place', async () => {
    const asked = 'A private meeting of the sixty.';
    const quill = await answered<RecordSearchReply>(recordSearch(s.db, AS_QUILL, { vector: vectorOf(asked), embeddingModel: EMBEDDING_SPACE_STAMP }));
    assert.equal(RECORD_SEARCH_BEST, 12);
    assert.equal(quill.records.length, 12);
    assert.equal(quill.complete, false);
    assert.match(quill.note, /not a complete set/);
    assert.ok(!quill.records.some((r) => idOf(r.id) === W.fernPrivate));
    const fern = await answered<RecordSearchReply>(recordSearch(s.db, AS_FERN, { vector: vectorOf(asked), embeddingModel: EMBEDDING_SPACE_STAMP }));
    assert.equal(idOf(fern.records[0]!.id), W.fernPrivate, 'its writer finds it first');
    const distances = quill.records.map((r) => r.distance);
    assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
    assert.match(await refusal(recordSearch(s.db, AS_QUILL, { vector: vectorOf(asked), embeddingModel: EMBEDDING_SPACE_STAMP, query: asked })), /query/);
});

test('@lesson record_search: a reply past its characters shows the nearest that fit and says how many it leaves out', async () => {
    // Twelve records of one statement, so of one vector, each with a wide field: the twelve nearest, tied, by key.
    const wide = await writeAlone(PROJECT, Array.from({ length: 12 }, (_, k) => ({
        type: 'finding', statement: 'A broad finding.', fields: { topic: 'broad', finding: `${'y'.repeat(2500)} ${k}` }, participants: [[PERSON(800 + k), 'claimant']],
    })));
    try {
        const found = await answered<RecordSearchReply>(recordSearch(s.db, AS_QUILL, { vector: vectorOf('A broad finding.'), embeddingModel: EMBEDDING_SPACE_STAMP }));
        assert.ok(weight(found) <= REPLY_CHARACTERS, `${weight(found)}`);
        assert.ok(found.records.length < 12 && found.not_shown === 12 - found.records.length);
        assert.equal(idOf(found.records[0]!.id), wide[0]);
    } finally {
        await s.sql`DELETE FROM core.memories WHERE project_id = ${PROJECT} AND memory_id = ANY(${wide})`;
    }
});

test('@lesson record_search: where the index gives fewer than twelve, the exact order, every record of a small memory', async () => {
    const alone: StoreRead = { reader: subject(QUILL), scope: { projectId: ALONE, clusterIds: [SPACE] } };
    const found = await answered<RecordSearchReply>(recordSearch(s.db, alone, { vector: vectorOf('Finding 3 of x.'), embeddingModel: EMBEDDING_SPACE_STAMP }));
    assert.deepEqual(new Set(found.records.map((r) => idOf(r.id))), new Set(W.alone));
    const distances = found.records.map((r) => r.distance);
    assert.deepEqual(distances, [...distances].sort((a, b) => a - b));
});

// ------------------------------------------------------------------------------------------------------------- record search, by Space

/** A project of several Spaces, made at the first lesson that asks for one: the nearest records of one Space, or of more. */
const SPACES = 'prj-tools-spaces';
let spacesMade = false;
/** `SPACES`'s Spaces of these ids, each made where it is not yet, the project's catalog the base vocabulary. */
async function spacesOf(...ids: string[]): Promise<void> {
    if (!spacesMade) {
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${SPACES}, ${WREN}, 'Spaces')`;
        await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: SPACES })));
        spacesMade = true;
    }
    for (const id of ids) await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${SPACES}, ${id}, 'A Space') ON CONFLICT DO NOTHING`;
}
const partitionOf = (space: string) => `record_vectors_${createHash('md5').update(`${SPACES}/${space}`).digest('hex')}`;
/** A finding on a memory of its own in `space`, by `owner`, published to its Space or not, its vector in the Space's partition: its id. */
async function plantRecord(space: string, owner: string, published: boolean, statement: string, vector: readonly number[] = vectorOf(statement)): Promise<string> {
    const memoryId = nextRecord();
    const publication = published ? spacePublicationOf({ projectId: SPACES, clusterId: space, ownerId: owner, memoryId, sourceDigest: digest }) : null;
    const write = writeOf(SPACES, space, memoryId);
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql(write)}`;
    await documentAtThirdStage(s.sql, { projectId: SPACES, clusterId: space, ownerKind: 'subject', ownerId: owner }, `${SPACES} ${memoryId}`, { published }, async (tx, d) => {
        await tx`INSERT INTO core.memories ${tx({ project_id: SPACES, cluster_id: space, memory_id: memoryId, owner_kind: 'subject', owner_id: owner,
            memory_type: 'finding', type_version: 1, content: statement, extracted_fields: tx.json({ topic: 'spaces' }),
            space_publication: publication === null ? null : tx.json(publication), tier3_ns: write.ns, ...d })}`;
    });
    await s.sql`INSERT INTO core.record_vectors ${s.sql({ space_key: partitionOf(space).slice('record_vectors_'.length), project_id: SPACES, cluster_id: space,
        memory_id: memoryId, embedding: `[${vector.join(',')}]`, embedding_model: EMBEDDING_SPACE_STAMP })}`;
    return memoryId;
}
const inSpaces = (...spaces: string[]): StoreRead => ({ reader: subject(QUILL), scope: { projectId: SPACES, clusterIds: spaces } });
/** A vector of the space's width, its first coordinate 1 and its second `y`: the nearer the vector `toward(0)` the smaller `y`. */
const toward = (y: number) => [1, y, ...new Array<number>(1534).fill(0)];

// @lesson -- red with every Space's branch of the nearest records reading the first Space's partition (searchRecords, `clusterIds[0]`).
test('@lesson record_search reads two Spaces together: each Space\'s branch reads its own partition and index, each Space\'s record once, whichever is named first', async () => {
    await spacesOf('space-one', 'space-two');
    const statement = 'A finding of the two Spaces.';
    const ids = [await plantRecord('space-one', WREN, true, statement), await plantRecord('space-two', WREN, true, statement)].sort();
    for (const spaces of [['space-one', 'space-two'], ['space-two', 'space-one']]) {
        const found = await answered<RecordSearchReply>(recordSearch(s.db, inSpaces(...spaces), { vector: vectorOf(statement), embeddingModel: EMBEDDING_SPACE_STAMP }));
        assert.deepEqual(found.records.map((r) => idOf(r.id)).sort(), ids, spaces.join(', '));
    }
});

// @lesson -- red with one HNSW index for the records of every Space (memories_embedding_hnsw on core.memories): the nearest records'
// scans read a relation and an index that hold every Space's vectors.
test('@lesson the nearest records: each Space\'s branch scans its own partition and its HNSW index, no relation that holds another Space\'s vectors; a crowd in a Space it does not read moves none of its records', async () => {
    await spacesOf('space-heron', 'space-ibis', 'space-crowd');
    const statement = 'A finding about the herons and the ibises.';
    for (let n = 0; n < 3; n++) {
        await plantRecord('space-heron', WREN, true, `${statement} ${n}`);
        await plantRecord('space-ibis', WREN, true, `${statement} ${n + 3}`);
    }
    const read = inSpaces('space-heron', 'space-ibis');
    const nearest = async () => (await answered<RecordSearchReply>(recordSearch(s.db, read, { vector: vectorOf(statement), embeddingModel: EMBEDDING_SPACE_STAMP }))).records;
    const alone = await nearest();
    assert.equal(alone.length, 6, 'the control: every record of the two Spaces read');
    // The question's own vector, a dozen times, in a Space the read does not name.
    for (let n = 0; n < 12; n++) await plantRecord('space-crowd', WREN, true, statement);
    assert.deepEqual(await nearest(), alone, 'the same records, in the same order, at the same distances');
    const own = ['space-heron', 'space-ibis'].map(partitionOf).sort();
    const sent = await sentBy(s, (db) => searchRecords(db, { ...read, vector: vectorOf(statement), embeddingModel: EMBEDDING_SPACE_STAMP, day: TODAY, generation: 0 }));
    const { tables, indexes } = await vectorsIn(s, scanned(await planOf(s, sent)));
    assert.deepEqual([tables, indexes], [own, own], 'the relations of the plan that hold vectors, and the tables its HNSW scans are on');
});

// @lesson -- red with the exact order dropped from a Space's branch of the nearest records (searchRecords, its index's rows alone).
test('@lesson for each Space, the nearest records: a Space whose index gives fewer than K readable records reads its exact order, beside one whose index gives K', async () => {
    await spacesOf('space-kite', 'space-lark');
    for (let n = 0; n < 14; n++) await plantRecord('space-kite', WREN, true, `A kite finding ${n}.`, toward(0.5 + n / 100));
    // In the lark's Space, 15 records the reader may not read, nearer than anything, then 3 it may read, nearer than the kite's.
    const hidden: string[] = [];
    for (let n = 0; n < 15; n++) hidden.push(await plantRecord('space-lark', FERN, false, `A lark finding kept ${n}.`, toward((n + 1) / 1000)));
    const readable: string[] = [];
    for (let n = 0; n < 3; n++) readable.push(await plantRecord('space-lark', WREN, true, `A lark finding shared ${n}.`, toward(0.3 + n / 100)));
    // The index taken and made to give its first twelve: a partition this small is otherwise read whole and sorted.
    const settings = ['hnsw.iterative_scan = off', 'hnsw.ef_search = 12', 'enable_seqscan = off', 'enable_sort = off'];
    // The control: the lark's index, alone and unfiltered, gives its twelve nearest, every one a record the reader may not read.
    const first = await s.sql.begin(async (tx) => {
        for (const setting of settings) await tx.unsafe(`SET LOCAL ${setting}`);
        return tx<{ memory_id: string }[]>`SELECT memory_id FROM ${tx('core')}.${tx(partitionOf('space-lark'))} WHERE embedding IS NOT NULL
            ORDER BY (embedding::extensions.halfvec(1536)) OPERATOR(extensions.<=>) (${`[${toward(0).join(',')}]`}::extensions.halfvec(1536)) LIMIT 12`;
    });
    assert.ok(first.length === 12 && first.every((row) => hidden.includes(row.memory_id)), 'the lark\'s index gives no readable record among its first');
    for (const spaces of [['space-kite', 'space-lark'], ['space-lark', 'space-kite']]) {
        const rows = await narrowed(s, settings, (tx) => searchRecords(tx, { ...inSpaces(...spaces), vector: toward(0), embeddingModel: EMBEDDING_SPACE_STAMP, day: TODAY, generation: 0 }));
        assert.equal(rows.length, RECORD_SEARCH_BEST, spaces.join(', '));
        assert.deepEqual(rows.slice(0, 3).map((r) => r.memoryId), readable, `the lark's readable records, the nearest: ${spaces.join(', ')}`);
    }
});

// ------------------------------------------------------------------------------------------------------------- records alone

test('@lesson a project of records each on a memory of its own is read whole by the tools: no passage names them, every record once, an entity by each memory, a path, a unit twice', async () => {
    const alone: StoreRead = { reader: subject(QUILL), scope: { projectId: ALONE, clusterIds: [SPACE] } };
    const ids: string[] = [];
    let cursor: unknown;
    for (;;) {
        const page = await answered<RecordsReply>(records(s.db, alone, { type: 'finding', ...(cursor === undefined ? {} : { cursor }) }));
        ids.push(...page.rows.flatMap(recordsOfRow));
        if (page.complete) break;
        cursor = page.next_cursor;
    }
    assert.deepEqual(ids.sort(), [...W.alone].sort());
    const e = await answered<EntityReply>(entity(s.db, alone, { tag: PERSON(500) }));
    const documents = await s.sql<Array<{ document_id: string }>>`SELECT document_id FROM core.memories WHERE project_id = ${ALONE} AND tags @> ARRAY[${PERSON(500)}::text]`;
    assert.deepEqual(e.places, documents.map((d) => ({ document: d.document_id, passages: 0, records: 1 })).sort((a, b) => (a.document < b.document ? -1 : 1)));
    const g = await answered<GraphReply>(graph(s.db, alone, { start: PERSON(500), depth: 2 }));
    assert.equal(g.hops[0]!.records, 5);
    // The first and the fourth are one unit, written by an agent twice, each on a memory of its own: one row, its two records.
    const units = await answered<RecordsReply>(records(s.db, alone, { type: 'finding', where: { field: { topic: 'topic 0' } } }));
    assert.deepEqual(units.rows.map((r) => recordsOfRow(r).sort()), [[W.alone[0]!, W.alone[3]!].sort()]);
    assert.deepEqual(units.rows[0]!.occurrence?.count, [1, 2]);
});

// ------------------------------------------------------------------------------------------------------------- caps, whole sets, open ends

/** Invented prose of `characters` characters, the ledgers of a quarry nobody keeps: what a long statement, field, passage or cell holds. */
const prose = (characters: number) => {
    let text = '';
    for (let k = 0; text.length < characters; k++) text += `the ${['amber', 'basalt', 'cobalt', 'dune'][k % 4]} ledger of the quarry, row ${k}; `;
    return `${text.slice(0, characters - 1)}.`;
};
type Parted = { readonly complete: boolean; readonly next_cursor?: unknown; readonly part?: RowPart };

/**
 * Every reply of a read from its first, as an agent reads it: each cursor handed to the next call, each row given in parts joined from
 * its parts in order; each reply within its characters, none complete before the last, every one but the last naming where the next starts.
 */
async function readWhole<R extends Parted>(call: (cursor: unknown) => Promise<unknown>, rowsOf: (reply: R) => readonly unknown[]) {
    const replies: R[] = [];
    const rows: unknown[] = [];
    let text = '';
    let cursor: unknown;
    for (let n = 0; n < 100; n++) {
        const reply = await answered<R>(call(cursor));
        replies.push(reply);
        assert.ok(weight(reply) <= REPLY_CHARACTERS, `a reply of ${weight(reply)} characters`);
        if (reply.part === undefined) rows.push(...rowsOf(reply));
        else {
            assert.equal(reply.part.from, text.length, 'a part resumes where the one before ended');
            text += reply.part.text;
            if (text.length === reply.part.characters) { rows.push(JSON.parse(text)); text = ''; }
        }
        if (reply.complete) {
            assert.equal(reply.next_cursor, undefined, 'the last reply names no next');
            assert.equal(text, '', 'no row left in parts at the last reply');
            return { replies, rows };
        }
        assert.ok(reply.next_cursor !== undefined, 'a reply that is not the last says where the next starts');
        cursor = reply.next_cursor;
    }
    return assert.fail('no last reply in 100');
}
const withCursor = (cursor: unknown) => (cursor === undefined ? {} : { cursor });
/** A record of no document whose statement and a field are each longer than a reply, of one claimant. */
const longFinding = (topic: string, claimant: string): RecordSpec => ({
    type: 'finding', statement: prose(15_400), fields: { topic, finding: prose(15_400) }, participants: [[claimant, 'claimant']],
});
const deleteRecords = (ids: readonly string[]) => s.sql`DELETE FROM core.memories WHERE project_id IN (${PROJECT}, ${ALONE}) AND memory_id = ANY(${[...ids]})`;
const deleteDocument = (id: string) => s.sql`DELETE FROM core.documents WHERE project_id = ${PROJECT} AND document_id = ${id}`;

test('@lesson records: a record longer than a reply comes in parts, each reply within its characters, none complete before the last; joined, the row as written', async () => {
    const ids = await writeAlone(PROJECT, [longFinding('a long finding', PERSON(0xa01))]);
    try {
        const { replies, rows } = await readWhole<RecordsReply>((cursor) => records(s.db, AS_QUILL, { type: 'finding', where: { field: { topic: 'a long finding' } },
            ...withCursor(cursor) }), (reply) => reply.rows);
        assert.ok(replies.length >= 2, `${replies.length} replies`);
        assert.ok(replies.every((reply) => reply.part !== undefined && reply.total === undefined && reply.returned === 0));
        const [row] = rows as UnitRow[];
        assert.deepEqual([rows.length, recordOfRow(row!)], [1, ids[0]]);
        assert.deepEqual(Object.fromEntries(Object.entries(row!.front).map(([f, v]) => [f, v.map((x) => x.value)])),
            { topic: ['a long finding'], finding: [prose(15_400)] });
    } finally {
        await deleteRecords(ids);
    }
});

test('@lesson entity: an identity\'s record longer than a reply, listed by "records", comes in parts too, each within the reply\'s characters', async () => {
    const ids = await writeAlone(PROJECT, [longFinding('another long finding', PERSON(0xa02))]);
    try {
        const { rows } = await readWhole<Parted & { records: unknown[] }>((cursor) => entity(s.db, AS_QUILL, { tag: PERSON(0xa02), list: 'records', ...withCursor(cursor) }),
            (reply) => reply.records);
        assert.deepEqual((rows as Array<{ id: Id; statement: string }>).map((row) => [row.id, row.statement.length]), [[[SPACE, ids[0]], 15_400]]);
    } finally {
        await deleteRecords(ids);
    }
});

test('@lesson graph: a record longer than a reply is never shown past its characters: left out, counted, the reply not complete and saying how to read it', async () => {
    const ids = await writeAlone(PROJECT, [longFinding('a long finding of the graph', PERSON(0xa03)), { type: 'finding', statement: `${PERSON(0xa03)} filed a short one.`,
        fields: { topic: 'a short finding of the graph', finding: 'short' }, participants: [[PERSON(0xa03), 'claimant']] }]);
    try {
        const g = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: PERSON(0xa03) }));
        assert.ok(weight(g) <= REPLY_CHARACTERS, `a graph reply of ${weight(g)} characters`);
        assert.deepEqual([g.hops[0]!.records, shownIds(g), g.hops[0]!.not_shown, g.complete], [2, [ids[1]], 1, false]);
        assert.match(g.how_to_read_the_rest ?? '', /"entity"/);
    } finally {
        await deleteRecords(ids);
    }
});

test('@lesson record_search: a record longer than a reply is never shown past its characters; the nearest that fit are, the one left out counted', async () => {
    const ids = await writeAlone(PROJECT, Array.from({ length: 12 }, (_, k): RecordSpec => ({ type: 'finding', statement: 'A towering finding.',
        fields: { topic: 'towering', finding: k === 0 ? prose(15_400) : `a short finding ${k}` }, participants: [[PERSON(0xa10 + k), 'claimant']] })));
    try {
        const found = await answered<RecordSearchReply>(recordSearch(s.db, AS_QUILL, { vector: vectorOf('A towering finding.'), embeddingModel: EMBEDDING_SPACE_STAMP }));
        assert.ok(weight(found) <= REPLY_CHARACTERS, `${weight(found)}`);
        assert.deepEqual([found.records.map((r) => idOf(r.id)), found.not_shown], [ids.slice(1), 1]);
    } finally {
        await deleteRecords(ids);
    }
});

test('@lesson entity: a summary holds within its characters whatever its roles write: of thirty roles of 198 characters, those that fit, the thirty counted', async () => {
    const who = PERSON(0xa04);
    const roles = Array.from({ length: 30 }, (_, k) => `${'"'.repeat(190)} role ${String(k).padStart(2, '0')}`);
    const ids = await writeAlone(PROJECT, [{ type: 'event', statement: `${who} held thirty roles.`, fields: { name: 'Thirty roles' }, participants: roles.map((role) => [who, role] as const) }]);
    try {
        const e = await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: who }));
        assert.ok(weight(e) <= REPLY_CHARACTERS, `a summary of ${weight(e)} characters`);
        assert.equal(e.roles_total, 30);
        assert.ok(e.roles.length > 0 && e.roles.length < 30, `${e.roles.length} roles shown`);
        assert.deepEqual(e.roles.map((r) => r.role), roles.slice(0, e.roles.length), 'the first roles of their order, none skipped');
    } finally {
        await deleteRecords(ids);
    }
});

test('@lesson read: a passage longer than a reply comes in parts, each within its characters; joined, the passage as written, in its place on the page', async () => {
    const doc = documentId(20);
    await writeDocument({ id: doc, owner: WREN, published: true, records: [],
        passages: [{ page: 1, text: 'A short opening.' }, { page: 1, text: prose(15_000) }, { page: 1, text: 'A short close.' }] });
    try {
        const { rows } = await readWhole<PageReply>((cursor) => readPage(s.db, AS_QUILL, { doc, page: 1, ...withCursor(cursor) }), (reply) => reply.passages);
        assert.deepEqual((rows as PageReply['passages']).map((p) => [p.passage, p.text]), [[1, 'A short opening.'], [2, prose(15_000)], [3, 'A short close.']]);
    } finally {
        await deleteDocument(doc);
    }
});

test('@lesson entity: a passage longer than a reply, listed by "passages", comes in parts, each within its characters', async () => {
    const doc = documentId(21);
    const text = `${PERSON(0xa05)} wrote: ${prose(15_000)}`;
    await writeDocument({ id: doc, owner: WREN, published: true, records: [], passages: [{ page: 1, text }, { page: 2, text: `${PERSON(0xa05)} signed.` }] });
    try {
        const { rows } = await readWhole<Parted & { passages: unknown[] }>((cursor) => entity(s.db, AS_QUILL, { tag: PERSON(0xa05), list: 'passages', ...withCursor(cursor) }),
            (reply) => reply.passages);
        assert.deepEqual((rows as Array<{ passage: number; text: string }>).map((p) => [p.passage, p.text]), [[1, text], [2, `${PERSON(0xa05)} signed.`]]);
    } finally {
        await deleteDocument(doc);
    }
});

test('@lesson table lines: a line longer than a reply comes in parts between its table\'s other lines, each reply within its characters', async () => {
    const doc = documentId(22);
    await writeDocument({ id: doc, owner: WREN, published: true, records: [],
        passages: [{ page: 1, table: { no: 1, lines: [['Mark', 'Note'], ['M-1', prose(14_000)], ['M-2', 'a short note']] } }] });
    try {
        const { rows } = await readWhole<TableLinesReply>((cursor) => records(s.db, AS_QUILL, { type: 'table_line', where: { doc }, ...withCursor(cursor) }),
            (reply) => reply.rows);
        assert.deepEqual((rows as TableLinesReply['rows']).map((r) => [r.line, r.cells]), [[1, ['Mark', 'Note']], [2, ['M-1', prose(14_000)]], [3, ['M-2', 'a short note']]]);
    } finally {
        await deleteDocument(doc);
    }
});

test('@lesson records: a record changed between two of its parts is given again from its first part, said restarted, never joined to its old text', async () => {
    const ids = await writeAlone(PROJECT, [longFinding('a changing finding', PERSON(0xa06))]);
    try {
        const call = { type: 'finding', where: { field: { topic: 'a changing finding' } } };
        const first = await answered<RecordsReply>(records(s.db, AS_QUILL, call));
        assert.equal(first.part?.from, 0);
        await s.sql`UPDATE core.memories SET extracted_fields = pg_catalog.jsonb_set(extracted_fields, '{finding}', to_jsonb(${`A rewritten finding: ${prose(15_000)}`}::text))
            WHERE project_id = ${PROJECT} AND memory_id = ${ids[0]!}`;
        const again = await answered<RecordsReply>(records(s.db, AS_QUILL, { ...call, cursor: first.next_cursor }));
        assert.deepEqual([again.part?.from, again.part?.restarted], [0, true]);
        // The changed row's first characters, as a first read gives them, the flag that says so taking its room.
        const fresh = await answered<RecordsReply>(records(s.db, AS_QUILL, call));
        assert.ok(again.part!.text.length > 0 && fresh.part!.text.startsWith(again.part!.text), 'the changed row\'s text from its first character');
        assert.equal(again.part!.characters, fresh.part!.characters);
        assert.notEqual(again.part!.characters, first.part!.characters);
    } finally {
        await deleteRecords(ids);
    }
});

test('@lesson records: a record erased between two of its parts is named gone, its parts void, and the rows after it come as they would', async () => {
    const ids = await writeAlone(PROJECT, [longFinding('a vanishing finding', PERSON(0xa09)), { type: 'finding', statement: `${PERSON(0xa09)} filed a short one.`,
        fields: { topic: 'a vanishing finding', finding: 'short' }, participants: [[PERSON(0xa09), 'claimant']] }]);
    try {
        const call = { type: 'finding', where: { field: { topic: 'a vanishing finding' } } };
        // The short one, wherever the units' key order puts it, comes whole; the long one in parts.
        const before: string[] = [];
        let first = await answered<RecordsReply>(records(s.db, AS_QUILL, call));
        while (first.part === undefined) {
            before.push(...first.rows.flatMap(recordsOfRow));
            first = await answered<RecordsReply>(records(s.db, AS_QUILL, { ...call, cursor: first.next_cursor }));
        }
        assert.equal(first.part.from, 0);
        await deleteRecords(ids.slice(0, 1));
        const after = await answered<RecordsReply>(records(s.db, AS_QUILL, { ...call, cursor: first.next_cursor }));
        assert.deepEqual([after.part_gone, [...before, ...after.rows.flatMap(recordsOfRow)], after.complete], [first.part.row, [ids[1]], true]);
        assert.ok(weight(after) <= REPLY_CHARACTERS);
    } finally {
        await deleteRecords(ids);
    }
});

test('@lesson a refusal that echoes a call\'s text longer than a reply is cut to the reply\'s characters, and says so; a type of that length is echoed by no refusal', async () => {
    const said = await records(s.db, AS_QUILL, { type: 'agreement', [`quarry${'q'.repeat(24_000)}`]: 1 } as never);
    assert.ok(weight(said) <= REPLY_CHARACTERS, `a refusal of ${weight(said)} characters`);
    assert.match((said as { error: string }).error, /^unknown key "quarry.*\(cut to a reply's characters\)$/);
    const type = await records(s.db, AS_QUILL, { type: `zz_${'quarry'.repeat(4_000)}` });
    assert.ok(weight(type) <= REPLY_CHARACTERS && !JSON.stringify(type).includes('quarry'), JSON.stringify(type).slice(0, 200));
});

/** A read of the tools through a client that commits `write` after the first statement `when` names, before that statement's rows come back. */
async function beside<T>(when: (statement: string) => boolean, write: () => Promise<unknown>, read: (db: ScratchDatabase['db']) => Promise<T>) {
    let written = false;
    const client = interleavedClient(s, async (statement) => {
        if (written || !when(statement)) return;
        written = true;
        await write();
    });
    try {
        const reply = await read(client.db);
        assert.ok(written, 'a row was written beside the read');
        return reply;
    } finally {
        await client.close();
    }
}
/** A reply consistent with its count: a page said complete holds every row its total counts, or names where the rest starts. */
const consistent = (reply: { total?: number; returned: number; complete: boolean; next_cursor?: unknown }) =>
    assert.ok(reply.complete ? (reply.total === undefined || reply.total === reply.returned) && reply.next_cursor === undefined : reply.next_cursor !== undefined,
        JSON.stringify({ ...reply, rows: undefined, records: undefined }));
const readsRecords = (statement: string) => statement.includes('"core"."memories"') && statement.includes('"content"');
const ALONE_READ: StoreRead = { reader: subject(QUILL), scope: { projectId: ALONE, clusterIds: [SPACE] } };

test('@lesson records: a record written between the statements of one read cannot make a page complete with a total it did not read', async () => {
    const written: string[] = [];
    try {
        const page = await beside(readsRecords, async () => written.push(...await writeAlone(ALONE, [{ type: 'finding', statement: 'A finding written beside the read.',
            fields: { topic: 'topic 1', finding: 'beside' }, participants: [[PERSON(501), 'claimant']] }])),
        (db) => answered<RecordsReply>(records(db, ALONE_READ, { type: 'finding', where: { field: { topic: 'topic 1' } } })));
        consistent(page);
    } finally {
        await deleteRecords(written);
    }
});

test('@lesson entity: a record written between the statements of one read of an identity\'s records cannot make a page complete with a total it did not read', async () => {
    const written: string[] = [];
    try {
        const page = await beside(readsRecords, async () => written.push(...await writeAlone(ALONE, [{ type: 'finding', statement: `${PERSON(501)} claimed once more.`,
            fields: { topic: 'beside', finding: 'beside' }, participants: [[PERSON(501), 'claimant']] }])),
        (db) => answered<{ total: number; returned: number; complete: boolean }>(entity(db, ALONE_READ, { tag: PERSON(501), list: 'records' })));
        consistent(page);
    } finally {
        await deleteRecords(written);
    }
});

test('@lesson table lines: a table written between the statements of one read cannot make a page complete with a total it did not read', async () => {
    const doc = documentId(23);
    try {
        const page = await beside((statement) => statement.includes('"core"."table_lines"') && statement.includes('"cells"'),
            () => writeDocument({ id: doc, owner: WREN, published: true, records: [], passages: [{ page: 1, table: { no: 1, lines: [['Mark'], ['M-9']] } }] }),
            (db) => answered<TableLinesReply>(records(db, AS_QUILL, { type: 'table_line' })));
        consistent(page);
    } finally {
        await deleteDocument(doc);
    }
});

test('@lesson entity: a passage written between the statements of one read of an identity\'s passages cannot make a page complete with a total it did not read', async () => {
    const doc = documentId(25);
    try {
        const page = await beside((statement) => statement.includes('"core"."passages"') && statement.includes('"text"'),
            () => writeDocument({ id: doc, owner: WREN, published: true, records: [], passages: [{ page: 1, text: `${JOHN_SMITH} wrote beside the read.` }] }),
            (db) => answered<{ total: number; returned: number; complete: boolean }>(entity(db, AS_QUILL, { tag: JOHN_SMITH, list: 'passages' })));
        consistent(page);
    } finally {
        await deleteDocument(doc);
    }
});

test('@lesson graph: records written between the statements of a step never cut an identity at a record its rows did not read, nor fail the read', async () => {
    const who = PERSON(0xa20);
    const written: string[] = [];
    try {
        const g = await beside((statement) => statement.includes('"core"."record_participants"') && statement.includes('"core"."memories"'),
            async () => written.push(...await writeAlone(PROJECT, Array.from({ length: GRAPH_CAP + 1 }, (_, k): RecordSpec => ({ type: 'event',
                statement: `${who} met the keeper, ${k}.`, fields: { name: `A meeting ${k}` }, participants: [[who, 'party']] })))),
            (db) => answered<GraphReply>(graph(db, AS_QUILL, { start: who })));
        assert.deepEqual([g.complete, g.hops[0]?.records, g.cut_at], [true, 0, undefined], 'the step read whole as it stood before the write');
    } finally {
        await deleteRecords(written);
    }
});

/** A clock whose day is `day`, as the tools read their today. */
const clock = (day: string): ToolOptions => ({ now: () => Date.parse(`${day}T12:00:00Z`) });

test('@lesson records: a role stated with no last day holds to the caller\'s today and never past it: in a day before and on it, "no" after it', async () => {
    const asked = (day: string, today: string) => answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'person_role', where: { participant: PERSON(19), role_in: day } },
        clock(today)));
    // The director since June 2021, its last day open; the chair to 2021; the adviser of no period, counted apart whatever the day.
    for (const day of ['2026-06-01', '2026-11-19']) assert.deepEqual((await asked(day, '2026-11-19')).rows.map(recordOfRow), [W.roles.director], day);
    const after = await asked('2026-11-20', '2026-11-19');
    assert.deepEqual([after.total, after.no_role_period], [0, 1], 'after today, none; the role of no period unknown, as before');
    assert.match(after.period_note ?? '', /read up to today, 2026-11-19/);
    assert.deepEqual((await asked('2026-11-20', '2030-01-01')).rows.map(recordOfRow), [W.roles.director], 'a later today reaches the day');
});

test('@lesson records: an event stated with no last day reads to the caller\'s today in "event_in"', async () => {
    const who = PERSON(0xa07);
    const events = await writeAlone(PROJECT, [{ type: 'event', statement: `${who} keeps the quarry.`, fields: { name: 'The keeping' }, participants: [[who, 'keeper']],
        event: ['2019-01-01', null] }]);
    try {
        const read = (day: string, today: string) => answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'event', where: { participant: who, event_in: day } }, clock(today)));
        assert.deepEqual((await read('2026-11-19', '2026-11-19')).rows.map(recordOfRow), events, 'on today');
        const after = await read('2026-11-20', '2026-11-19');
        assert.deepEqual([after.total, after.undated], [0, 0], 'after today, none, and none unknown');
        assert.deepEqual((await read('2026-11-20', '2030-01-01')).rows.map(recordOfRow), events, 'a later today');
    } finally {
        await deleteRecords(events);
    }
});

test('@lesson graph: "at" reads a period stated with no last day to the caller\'s today, a role\'s and an event\'s: in a day on it, in none after', async () => {
    const at = (start: string, day: string, today: string) => answered<GraphReply>(graph(s.db, AS_QUILL, { start, at: day }, clock(today)));
    assert.deepEqual(shownIds(await at(PERSON(19), '2026-11-19', '2026-11-19')), [W.roles.director]);
    const after = await at(PERSON(19), '2026-11-20', '2026-11-19');
    assert.deepEqual([shownIds(after), after.undated], [[], 1], 'after today, none kept; the role of no period counted apart, as before');
    assert.deepEqual(shownIds(await at(PERSON(19), '2026-11-20', '2030-01-01')), [W.roles.director]);
    const who = PERSON(0xa08);
    const ids = await writeAlone(PROJECT, [{ type: 'event', statement: `${who} keeps the quarry too.`, fields: { name: 'The keeping' }, participants: [[who, 'keeper']],
        event: ['2019-01-01', null] }]);
    try {
        assert.deepEqual(shownIds(await at(who, '2026-11-20', '2026-11-19')), []);
        assert.deepEqual(shownIds(await at(who, '2026-11-20', '2030-01-01')), ids);
    } finally {
        await deleteRecords(ids);
    }
});

// @lesson -- each read tells who asks the set it hands the store (ToolOptions.onRead), by which an answer's ledger keys a set
// (answer/reads.ts, setKeyOf): every spelling a tool's parser reads alike hands the store one set -- a document or a list of it,
// repeated, an empty "where" or none, an identity padded, a number or its text, a day or its pair, a page by a passage on it or by its
// number, a graph's depth left out or 1 --; two cell conditions on one column are handed as two, never the last; a refused call tells none.
test('@lesson every read tells the set it hands the store, as its parser gave it: one set whatever spelling the parser reads alike, every condition handed', async () => {
    type Run = (options: ToolOptions) => Promise<unknown>;
    const told = async (run: Run) => { const sets: ReadSet[] = []; await run({ ...clock('2026-11-19'), onRead: (set) => { sets.push(set); } }); return sets; };
    const keyOf = async (run: Run) => { const sets = await told(run); assert.equal(sets.length, 1); return setKeyOf(sets[0]!); };
    const agreements = (where?: Record<string, unknown>): Run => (o) => records(s.db, AS_QUILL, { type: 'agreement', ...(where === undefined ? {} : { where }) }, o);
    const lines = (where: Record<string, unknown>): Run => (o) => records(s.db, AS_QUILL, { type: 'table_line', where }, o);
    const pairs: Array<[string, Run, Run]> = [
        ['a document or a list of it, repeated', agreements({ doc: D1 }), agreements({ doc: [D1, D1] })],
        ['an empty "where" or none', agreements({}), agreements()],
        ['an identity padded', agreements({ participant: BUYER }), agreements({ participant: ` ${BUYER} ` })],
        ['a role padded, in another case', agreements({ participant: BUYER, role: 'Buyer' }), agreements({ participant: BUYER, role: ' buyer ' })],
        ['a number or its text', agreements({ field: { object: 12 } }), agreements({ field: { object: '12' } })],
        ['a day or its pair', agreements({ event_in: '2023-03-15' }), agreements({ event_in: ['2023-03-15', '2023-03-15'] })],
        ['a page of table lines or a list of it', lines({ page: 2 }), lines({ page: [2, 2] })],
        ['a cell\'s text as a number or a text', lines({ cell: { Lot: 7 } }), lines({ cell: { ' lot ': '7' } })],
        ['a page by a passage on it or by its number', (o) => readPage(s.db, AS_QUILL, { doc: D1, passage: 2 }, o), (o) => readPage(s.db, AS_QUILL, { doc: D1, page: 2 }, o)],
        ['a graph\'s depth left out or 1', (o) => graph(s.db, AS_QUILL, { start: BUYER }, o), (o) => graph(s.db, AS_QUILL, { start: ` ${BUYER}`, depth: 1 }, o)],
        ['an identity\'s list, its tag padded', (o) => entity(s.db, AS_QUILL, { tag: BUYER, list: 'records' }, o), (o) => entity(s.db, AS_QUILL, { tag: ` ${BUYER}`, list: 'records' }, o)],
    ];
    for (const [what, first, then] of pairs) assert.equal(await keyOf(first), await keyOf(then), what);
    const both = await told(lines({ cell: { Code: 'Amber', ' code ': ['Amber', 'Birch'] } }));
    assert.deepEqual(both.map((set) => set.conditions.cells), [[{ column: 'Code', texts: ['Amber'] }, { column: ' code ', texts: ['Amber', 'Birch'] }]], 'both conditions handed');
    assert.notEqual(setKeyOf(both[0]!), await keyOf(lines({ cell: { Code: ['Amber', 'Birch'] } })), 'two conditions on one column, another set from the one alone');
    assert.notEqual(await keyOf(agreements({ doc: D1 })), await keyOf(agreements({ doc: D2 })), 'another document, another set');
    assert.deepEqual(await told(agreements({ no_such_filter: 1 })), [], 'a refused call tells no set');
});

// @lesson -- a tool that tells the store's conditions but one: a read of the type's records by a participant and a field's value, read
// whole, makes the set of the participant's records alone whole, and an answer resting on a record of the wider set is complete. Every
// condition each read hands the store keys its set: two calls of a tool apart in one condition alone are two sets.
test('@lesson every condition a read hands the store keys its set: two calls of one tool apart in one condition alone, two sets, for each condition of each tool', async () => {
    type Run = (options: ToolOptions) => Promise<unknown>;
    const keyOf = async (run: Run, day = '2026-11-19') => {
        const sets: ReadSet[] = [];
        await run({ ...clock(day), onRead: (set) => { sets.push(set); } });
        assert.equal(sets.length, 1, 'one set told');
        return setKeyOf(sets[0]!);
    };
    const agreements = (where: Record<string, unknown>, type = 'agreement'): Run => (o) => records(s.db, AS_QUILL, { type, where }, o);
    const lines = (where: Record<string, unknown>): Run => (o) => records(s.db, AS_QUILL, { type: 'table_line', where }, o);
    const page = (doc: string, n: number): Run => (o) => readPage(s.db, AS_QUILL, { doc, page: n }, o);
    const identity = (call: Record<string, unknown>): Run => (o) => entity(s.db, AS_QUILL, call, o);
    const hops = (call: Record<string, unknown>): Run => (o) => graph(s.db, AS_QUILL, call, o);
    const apart: Array<[string, Run, Run]> = [
        ['a type', agreements({}), agreements({}, 'event')],
        ['a document', agreements({ doc: D1 }), agreements({ doc: D2 })],
        ['a participant', agreements({ participant: BUYER }), agreements({ participant: supplier(1) })],
        ['a mention', agreements({ mentions: BUYER }), agreements({ mentions: supplier(1) })],
        ['a role', agreements({ participant: BUYER, role: 'buyer' }), agreements({ participant: BUYER, role: 'supplier' })],
        ['a field\'s value', agreements({ field: { object: 'Lot 1' } }), agreements({ field: { object: 'Lot 2' } })],
        ['a field\'s name', agreements({ field: { object: 'Lot 1' } }), agreements({ field: { date: 'Lot 1' } })],
        ['a part of a field', agreements({ contains: { object: 'Lot' } }), agreements({ contains: { object: 'Lot 1' } })],
        ['an event\'s period', agreements({ event_in: '2023-03-15' }), agreements({ event_in: '2023-04-15' })],
        ['a document\'s period', agreements({ document_in: '2023-03-15' }), agreements({ document_in: '2024-03-15' })],
        ['a role\'s period', agreements({ participant: BUYER, role_in: '2023-03-15' }), agreements({ participant: BUYER, role_in: '2023-04-15' })],
        ['the lines\' document', lines({ doc: D1 }), lines({ doc: D2 })],
        ['the lines\' page', lines({ page: 1 }), lines({ page: 2 })],
        ['the lines\' table', lines({ table: 1 }), lines({ table: 2 })],
        ['the words each line holds', lines({ contains: 'Lot' }), lines({ contains: 'Buyer' })],
        ['the words one of which it holds', lines({ contains_any: ['Lot'] }), lines({ contains_any: ['Buyer'] })],
        ['a cell\'s column', lines({ cell: { Lot: 'Lot 1' } }), lines({ cell: { Buyer: 'Lot 1' } })],
        ['a cell\'s text', lines({ cell: { Lot: 'Lot 1' } }), lines({ cell: { Lot: 'Lot 2' } })],
        ['a page\'s document', page(D1, 1), page(D2, 1)],
        ['a page\'s number', page(D1, 1), page(D1, 2)],
        ['an identity', identity({ tag: BUYER }), identity({ tag: supplier(1) })],
        ['an identity\'s list', identity({ tag: BUYER, list: 'records' }), identity({ tag: BUYER, list: 'passages' })],
        ['an identity\'s summary or its list', identity({ tag: BUYER }), identity({ tag: BUYER, list: 'records' })],
        ['a graph\'s start', hops({ start: BUYER }), hops({ start: supplier(1) })],
        ['a graph\'s depth', hops({ start: BUYER, depth: 1 }), hops({ start: BUYER, depth: 2 })],
        ['a graph\'s roles', hops({ start: BUYER, roles: ['buyer'] }), hops({ start: BUYER, roles: ['supplier'] })],
        ['a graph\'s period', hops({ start: BUYER, at: '2023-03-15' }), hops({ start: BUYER, at: '2023-04-15' })],
    ];
    for (const [what, first, then] of apart) assert.notEqual(await keyOf(first), await keyOf(then), what);
    // The caller's today, which a period's open end is read to: the same call on two days, two sets.
    assert.notEqual(await keyOf(agreements({ event_in: '2023-03-15' }), '2026-11-19'), await keyOf(agreements({ event_in: '2023-03-15' }), '2026-11-20'), 'a record\'s period on two days');
    assert.notEqual(await keyOf(hops({ start: BUYER, at: '2023-03-15' }), '2026-11-19'), await keyOf(hops({ start: BUYER, at: '2023-03-15' }), '2026-11-20'), 'a graph\'s period on two days');
});

// @lesson -- a tool that tells one condition under another's name, or a part of one: a read by mentions keyed as a read by participant,
// a part of a field as the field equal to it, a page as a table, an identity's passages as its candidates, the first of two fields or
// days alone; a narrower read, read whole, then completes a wider set read in part. Each condition keys its set by its own name and whole.
test('@lesson two calls of one tool whose conditions hold one value under two names, or differ in a part of one condition alone, are two sets', async () => {
    type Run = (options: ToolOptions) => Promise<unknown>;
    const keyOf = async (run: Run, day = '2026-11-19') => {
        const sets: ReadSet[] = [];
        await run({ ...clock(day), onRead: (set) => { sets.push(set); } });
        assert.equal(sets.length, 1, 'one set told');
        return setKeyOf(sets[0]!);
    };
    const agreements = (where: Record<string, unknown>): Run => (o) => records(s.db, AS_QUILL, { type: 'agreement', where }, o);
    const lines = (where: Record<string, unknown>): Run => (o) => records(s.db, AS_QUILL, { type: 'table_line', where }, o);
    const identity = (call: Record<string, unknown>): Run => (o) => entity(s.db, AS_QUILL, call, o);
    const hops = (call: Record<string, unknown>): Run => (o) => graph(s.db, AS_QUILL, call, o);
    const DAY = '2023-03-15';
    const apart: Array<[string, Run, Run]> = [
        ['a participant or a mention', agreements({ participant: BUYER }), agreements({ mentions: BUYER })],
        ['a field equal or holding the text', agreements({ field: { object: 'Lot 1' } }), agreements({ contains: { object: 'Lot 1' } })],
        ['the field a part is in', agreements({ contains: { object: 'Lot' } }), agreements({ contains: { date: 'Lot' } })],
        ['an event\'s period or a document\'s', agreements({ event_in: DAY }), agreements({ document_in: DAY })],
        ['an event\'s period or a role\'s', agreements({ participant: BUYER, event_in: DAY }), agreements({ participant: BUYER, role_in: DAY })],
        ['a document\'s period or a role\'s', agreements({ participant: BUYER, document_in: DAY }), agreements({ participant: BUYER, role_in: DAY })],
        ['a second document', agreements({ doc: [D1, D2] }), agreements({ doc: [D1] })],
        ['a second field', agreements({ field: { object: 'Lot 1', date: DAY } }), agreements({ field: { object: 'Lot 1', date: '2023-03-16' } })],
        ['a second part', agreements({ contains: { object: 'Lot', date: '2023' } }), agreements({ contains: { object: 'Lot', date: '2024' } })],
        ['a period\'s first day', agreements({ event_in: ['2023-03-14', '2023-03-20'] }), agreements({ event_in: [DAY, '2023-03-20'] })],
        ['a period\'s last day', agreements({ event_in: [DAY, '2023-03-20'] }), agreements({ event_in: [DAY, '2023-03-21'] })],
        ['words each line holds or one of them', lines({ contains: ['Lot'] }), lines({ contains_any: ['Lot'] })],
        ['a page or a table', lines({ page: 1 }), lines({ table: 1 })],
        ['the lines\' second document', lines({ doc: [D1, D2] }), lines({ doc: [D1] })],
        ['a second page', lines({ page: [1, 2] }), lines({ page: [1] })],
        ['a second table', lines({ table: [1, 2] }), lines({ table: [1] })],
        ['a second word each line holds', lines({ contains: ['Lot', 'Buyer'] }), lines({ contains: ['Lot', 'Supplier'] })],
        ['a second word one of which it holds', lines({ contains_any: ['Lot', 'Buyer'] }), lines({ contains_any: ['Lot', 'Supplier'] })],
        ['a second cell', lines({ cell: { Lot: 'Lot 1', Buyer: 'Quill' } }), lines({ cell: { Lot: 'Lot 1', Buyer: 'Wren' } })],
        ['a cell\'s second text', lines({ cell: { Lot: ['Lot 1', 'Lot 2'] } }), lines({ cell: { Lot: ['Lot 1', 'Lot 3'] } })],
        ['an identity\'s summary or its passages', identity({ tag: BUYER }), identity({ tag: BUYER, list: 'passages' })],
        ['a person\'s summary or its candidates', identity({ tag: PERSON(1) }), identity({ tag: PERSON(1), list: 'candidates' })],
        ['a person\'s records or its candidates', identity({ tag: PERSON(1), list: 'records' }), identity({ tag: PERSON(1), list: 'candidates' })],
        ['a person\'s passages or its candidates', identity({ tag: PERSON(1), list: 'passages' }), identity({ tag: PERSON(1), list: 'candidates' })],
        ['a graph\'s second role', hops({ start: BUYER, roles: ['buyer', 'supplier'] }), hops({ start: BUYER, roles: ['buyer'] })],
        ['a graph period\'s first day', hops({ start: BUYER, at: ['2023-03-14', '2023-03-20'] }), hops({ start: BUYER, at: [DAY, '2023-03-20'] })],
        ['a graph period\'s last day', hops({ start: BUYER, at: [DAY, '2023-03-20'] }), hops({ start: BUYER, at: [DAY, '2023-03-21'] })],
    ];
    for (const [what, first, then] of apart) assert.notEqual(await keyOf(first), await keyOf(then), what);
    // The caller's today, which each period's open end is read to: a document's and a role's period on two days, two sets.
    for (const [what, where] of [['a document\'s period', { document_in: DAY }], ['a role\'s period', { participant: BUYER, role_in: DAY }]] as const) {
        assert.notEqual(await keyOf(agreements(where), '2026-11-19'), await keyOf(agreements(where), '2026-11-20'), `${what} on two days`);
    }
});

// ------------------------------------------------------------------------------------------------------------- a tag's class

/** Each tag an identity of the project, as the registry holds one, and a generation published with `classes`, each under its smallest id. */
async function publishedClasses(classes: ReadonlyArray<readonly string[]>): Promise<number> {
    for (const t of new Set(classes.flat())) {
        const id = t.slice(-17, -1);
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment)
            VALUES (${PROJECT}, ${id}, 'name', ${t.slice(1, -18)}, ${id.repeat(4)}) ON CONFLICT DO NOTHING`;
    }
    const links = classes.flatMap((c) => { const members = c.map((t) => t.slice(-17, -1)).sort(); return members.slice(1).map((id) => ({ id, root: members[0]! })); });
    return s.db.transaction((tx) => publishGeneration(tx, PROJECT, links));
}
const atGeneration = (generation: number): StoreRead & { readonly generation: number } => ({ ...AS_QUILL, generation });
const recordIds = (rows: ReadonlyArray<{ readonly id: readonly [string, string] }>) => rows.map((r) => idOf(r.id)).sort();
/** The records a page of units names, each once, sorted. */
const unitRecords = (rows: readonly UnitRow[]) => rows.flatMap(recordsOfRow).sort();

// @lesson -- red with a tool's statement reading the tag asked alone at a generation that links it (storeReads.ts, askedClass), with the
// class's identities reached from the start as others (tools.ts, graph), and with another of the class named as a candidate or a form
// otherwise than at no generation (tools.ts, candidatesOf and formsOf).
test('@lesson records, entity and graph read the class of the tag they are asked at the answer\'s generation: each what it reads of every tag of the class, whole; at none published, or one that links it to none, the tag alone', async () => {
    // Three persons whose names share a word two by two, the first and the third through the second alone.
    const [ASH, BIRCH, ROWAN] = [PERSON(610), PERSON(611), PERSON(612)];
    await writeDocument({ id: documentId(7), owner: WREN, published: true, records: [], forms: [[MARY_SMITH, 'MSmith'], [JOHN_DOE, 'JD'], [supplier(2), 'JD']], passages: [{ page: 1, text: `${ASH}, ${BIRCH} and ${ROWAN} met.`, lookup: [
        { key: lookupKey('ash'), anchor: ASH, component: 'surname' }, { key: lookupKey('ash'), anchor: BIRCH, component: 'first' },
        { key: lookupKey('birch'), anchor: BIRCH, component: 'surname' }, { key: lookupKey('birch'), anchor: ROWAN, component: 'surname' }] }] });
    // An organization of one form of its own, and a form a step on, in a class with another of eight forms that sort before them.
    const [OWN, OTHER, ON] = [ORG(600), ORG(601), ORG(602)];
    const eight = ['Aa', 'Ab', 'Ac', 'Ad', 'Ae', 'Af', 'Ag', 'Ah'];
    await writeDocument({ id: documentId(8), owner: WREN, published: true, records: [], passages: [{ page: 1, text: `${OWN} and ${OTHER}.` }],
        forms: [[OWN, 'zt'], [ON, 'zt'], ...eight.map((word) => [OTHER, word] as const)] });
    const g = await publishedClasses([[LONG, SHORT], [JOHN_SMITH, MARY_SMITH], [JOHN_DOE, supplier(2)], [ASH, BIRCH], [OWN, OTHER]]);
    const byParticipant = async (read: StoreRead, t: string) => answered<RecordsReply>(records(s.db, read, { type: 'event', where: { participant: t } }));
    const [ofLong, ofShort, ofClass] = [await byParticipant(AS_QUILL, LONG), await byParticipant(AS_QUILL, SHORT), await byParticipant(atGeneration(g), LONG)];
    assert.deepEqual([unitRecords(ofClass.rows), ofClass.total], [[...unitRecords(ofLong.rows), ...unitRecords(ofShort.rows)].sort(), (ofLong.total ?? 0) + (ofShort.total ?? 0)], 'records');
    const listed = async (read: StoreRead, t: string, list: 'records' | 'passages') => answered<Reply>(entity(s.db, read, { tag: t, list }));
    for (const [list, one, other] of [['records', LONG, SHORT], ['passages', JOHN_DOE, supplier(2)]] as const) {
        const [mine, theirs, both] = [await listed(AS_QUILL, one, list), await listed(AS_QUILL, other, list), await listed(atGeneration(g), one, list)];
        const keys = (reply: Reply) => ((reply[list] as Array<Record<string, unknown>>).map((row) => JSON.stringify(list === 'records' ? row.id : [row.document, row.passage]))).sort();
        assert.deepEqual([keys(both), keys(both).length > keys(mine).length], [[...new Set([...keys(mine), ...keys(theirs)])].sort(), true], `entity, list ${list}`);
    }
    const roles = ((await listed(atGeneration(g), LONG, 'records')).records as Array<{ roles: string[] }>).map((r) => r.roles);
    assert.ok(roles.length > 0 && roles.every((r) => r.includes('party')), 'each record\'s roles, of the tag of the class it lists');
    // A candidate or a form of the class is named as at no generation, so that what a reply names to read with is never fewer after a link.
    const john = await answered<EntityReply>(entity(s.db, atGeneration(g), { tag: JOHN_SMITH }));
    assert.deepEqual([john.likely_same_entity?.map((c) => c.tag), john.shares_one_word?.map((c) => c.tag)], [[MARY_SMITH], [JOHN_DOE]], 'his candidates, hers among them');
    assert.deepEqual([(await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: JOHN_SMITH }))).written_as_one_with, john.written_as_one_with], [undefined, [{ word: 'MSmith' }]],
        'a form of another of his class');
    const named = (reply: EntityReply) => [reply.likely_same_entity?.map((c) => c.tag), reply.shares_one_word?.map((c) => c.tag)];
    assert.deepEqual([named(await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: ASH }))), named(await answered<EntityReply>(entity(s.db, atGeneration(g), { tag: ASH })))],
        [[undefined, [BIRCH]], [[ROWAN], [BIRCH]]], 'a candidate through the name of another of its class, and that other as at no generation');
    const formsNamed = async (read: StoreRead) => (await answered<EntityReply>(entity(s.db, read, { tag: JOHN_DOE }))).written_as_one_with?.map((f) => ('tag' in f ? f.tag : f.word));
    assert.deepEqual([await formsNamed(AS_QUILL), await formsNamed(atGeneration(g))], [['JD', supplier(2)], ['JD', supplier(2)]],
        'another of his class a step on through a form of his own, named as at no generation');
    const shown = async (read: StoreRead) => {
        const reply = await answered<EntityReply>(entity(s.db, read, { tag: OWN }));
        return [reply.written_as_one_with?.map((f) => ('tag' in f ? f.tag : f.word)), reply.written_as_one_with_total];
    };
    assert.deepEqual([await shown(AS_QUILL), await shown(atGeneration(g))], [[[ON, 'zt'], undefined], [[ON, 'zt', ...eight.slice(0, 6)], 10]],
        'the forms named at no generation shown first, in their order, then those of the class');
    const long = await answered<EntityReply>(entity(s.db, atGeneration(g), { tag: LONG }));
    assert.deepEqual(long.written_as_one_with?.map((f) => (f as { tag?: string }).tag), [SHORT], 'its form of its own class, as at no generation');
    assert.deepEqual([long.places.find((p) => p.document === D3)?.records, long.roles], [3, [{ role: 'party', records: 3 }]], 'its places and its roles, of its class\'s records');
    const reached = await answered<GraphReply>(graph(s.db, atGeneration(g), { start: LONG }));
    assert.deepEqual([reached.hops[0]!.records, reached.entities_reached], [3, 3], 'the class\'s three records, three identities reached past it');
    // A tag of another class than its id was saved under is no tag of the id's class: read as itself, as at no generation.
    const mistyped = `[EMAIL_${LONG.slice(-17, -1)}]`;
    assert.deepEqual([(await answered<EntityReply>(entity(s.db, atGeneration(g), { tag: mistyped }))).found, (await byParticipant(atGeneration(g), mistyped)).total], [false, 0]);
    assert.ok(reached.hops[0]!.shown.every((edge) => JSON.stringify(edge.via) === JSON.stringify([LONG])), 'each record reached through the tag asked');
    const none = await publishedClasses([]);
    assert.deepEqual(unitRecords((await byParticipant(atGeneration(none), LONG)).rows), unitRecords(ofLong.rows), 'a generation that links it to none');
    assert.deepEqual((await answered<GraphReply>(graph(s.db, atGeneration(none), { start: LONG }))).hops[0]!.records, 1);
});

// @lesson -- red with a tool reading a name under the type of the tag it is asked by alone (storeReads.ts, askedClass, askedClassCte, sameText, someHoldsOne;
// nameTags.ts): a statement's lines, written before a context gave the shop its type, answer no question that names it; red with a unit's statements found
// by its names' own type alone (TAGS_OF_E): of a fair that a record states under each, half is told.
test('@lesson each tool reads a name\'s rows under each type they write it by, whichever of them it is asked by, at no generation and at one that links it to nothing; a tag of another class, its own rows alone', async () => {
    const id = hex(0x7a5, 16);
    const [asPlace, asPerson, asFirm] = [`[LOCATION_${id}]`, `[PERSON_${id}]`, `[ORGANIZATION_${id}]`];
    const doc = documentId(0xe1);
    const paid = (as: string, day: string): RecordSpec => ({ type: 'agreement', passage: 1, statement: `${as} was paid.`, fields: { parties: [as], object: `Card, ${as}`, date: day }, participants: [[as, 'supplier']], event: [day, day] });
    await writeDocument({ id: doc, owner: WREN, published: true, passages: [{ page: 1, text: `${asFirm} sells quills.` },
        { page: 2, table: { no: 1, lines: [['Day', 'Shop'], ['1', asPlace], ['2', asPerson], ['3', `Card ${asPlace}`], ['4', supplier(1)]] } }], records: [paid(asPlace, '2023-11-01'), paid(asFirm, '2023-11-02')] });
    await publishedClasses([[asFirm]]);
    const other = documentId(0xe2);
    const fair = (as: string): RecordSpec => ({ type: 'event', passage: 1, statement: `${as} held the quill fair.`, fields: { name: 'the quill fair' }, participants: [[as, 'party']], unit: { name: 'the quill fair' } });
    const [asked] = await writeDocument({ id: other, owner: WREN, published: true, passages: [{ page: 1, text: `${asFirm} held the quill fair.` }], records: [fair(asFirm)] });
    const [beside] = await writeDocument({ id: documentId(0xe3), owner: WREN, published: true, passages: [{ page: 1, text: `${asPlace} held the quill fair.` }], records: [fair(asPlace)] });
    const g = await publishedClasses([[LONG, SHORT]]);
    const read = async (from: StoreRead, tag: string) => {
        const where = async (call: Record<string, unknown>) => (await answered<Reply>(records(s.db, from, { type: 'agreement', where: { doc, ...call } }))).total;
        const lines = async (call: Record<string, unknown>) => (await answered<Reply>(records(s.db, from, { type: 'table_line', where: { doc, ...call } }))).total;
        const summary = await answered<EntityReply>(entity(s.db, from, { tag }));
        return [await where({ participant: tag }), await where({ mentions: tag }), await where({ field: { object: `Card, ${tag}` } }), await where({ contains: { object: tag } }),
            await lines({ contains: tag }), await lines({ contains_any: [tag] }), await lines({ cell: { Shop: tag } }),
            summary.found, summary.places.find((p) => p.document === doc)?.records, (await answered<Reply>(entity(s.db, from, { tag, list: 'records' }))).total,
            (await answered<Reply>(entity(s.db, from, { tag, list: 'passages' }))).total, (await answered<GraphReply>(graph(s.db, from, { start: tag }))).hops[0]?.records];
    };
    try {
        for (const from of [AS_QUILL, atGeneration(g)]) {
            for (const tag of [asPlace, asPerson, asFirm]) assert.deepEqual(await read(from, tag), [2, 2, 2, 2, 3, 3, 3, true, 2, 4, 4, 4], `${tag} at ${String((from as { generation?: number }).generation ?? 0)}`);
            assert.deepEqual((await read(from, `[EMAIL_${id}]`)).slice(0, 8), [0, 0, 0, 0, 0, 0, 0, false], 'another class');
            // Asked beside another's class, as an identity's candidates are, or with none, each name its own places.
            for (const places of [readPassagePlaces, readRecordPlaces]) for (const tag of [asPlace, asPerson]) for (const named of [{ classOf: LONG }, {}]) {
                const { rows } = await places(s.db, { ...from, tags: [LONG, tag], ...named });
                assert.deepEqual(rows.filter((row) => row.tag === tag).map((row) => row.documentId).sort(), [doc, other, documentId(0xe3)].sort(), `${places.name}, ${tag}, ${JSON.stringify(named)}`);
            }
            const { rows } = await answered<RecordsReply>(records(s.db, from, { type: 'event', where: { doc: other } }));
            assert.deepEqual(rows.map((row) => recordsOfRow(row).sort()), [[asked, beside]], 'a unit chosen by the record that writes the name under one type, the other\'s told with it');
        }
    } finally {
        for (const one of [doc, other, documentId(0xe3)]) await deleteDocument(one);
    }
});

// @lesson -- red with a part looked for in what a row stores (storeReads.ts, holds): `698` meets the digits of an identifier's tag, `ada` those of any,
// and rows come back that show no such thing; red with one that holds a tag looked for outside the tags, a card's digits, which its row shows, not found, or
// a part found across what stands on two sides of a tag; and red with a bracket of a text's own, `[ada]`, taken for a tag.
test('@lesson a part asked of a field, of a table\'s lines or of a cell is looked for in what the row shows, outside its tags; one that holds a tag, in what it stores', async () => {
    const doc = documentId(0xef), [code, value, card] = ['[IDENTIFIER_0a698ada00000000]', `[AMOUNT_${'face'.repeat(4)}_12]`, '[CARD_*4698]'];
    const objects = [`Lamp ${code}`, `${value} for a lamp`, `Lamp 698, by ${code}`, `Paid by ${card}`, 'Lamp of Ada', '[REDACTED]', `Lamp${code}post`, `Bay 6${code}98`];
    const said = (object: string, k: number): RecordSpec => ({ type: 'agreement', passage: 1, statement: `Agreed, ${k}.`, fields: { parties: [BUYER], object, date: `2023-12-0${k + 1}` },
        participants: [[BUYER, 'buyer']], event: [`2023-12-0${k + 1}`, `2023-12-0${k + 1}`] });
    const ids = await writeDocument({ id: doc, owner: WREN, published: true, records: objects.map(said), passages: [{ page: 1, text: 'The lamps.' },
        { page: 2, table: { no: 1, lines: [['Lamp'], ...objects.map((object) => [object])] } }] });
    try {
        const found = async (part: string) => {
            const { rows } = await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'agreement', where: { doc, contains: { object: part } } }));
            const lines = async (where: Record<string, unknown>) => (await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { doc, ...where } }))).rows.map((row) => row.line - 2).filter((line) => line >= 0);
            const all = [rows.map((row) => ids.indexOf(recordOfRow(row))).sort(), await lines({ contains: part }), await lines({ contains_any: ['no such word', part] }), await lines({ cell: { Lamp: part } })];
            assert.deepEqual(all, all.map(() => all[0]), `${part}: a field, a line's words, one of several, a cell`);
            return all[0];
        };
        for (const [part, held] of [['698', [2, 3]], ['ada', [4]], ['ADA', [4]], ['face', []], ['person', []], ['identifier', []], ['_12', []], ['red', [5]], ['card', []], ['*4698', [3]], ['[', [5]], [']', [3, 5]], ['lamppost', []],
            ['lamp', [0, 1, 2, 4, 6]], ['for a lamp', [1]], [code, [0, 2, 6, 7]], [`Lamp ${code}`, [0]], [value, [1]], [card, [3]], ['[REDACTED]', [5]]] as const) assert.deepEqual(await found(part), held, part);
        // Drawn: texts of tags, of brackets like them and of words, each part a stretch of one of them, whatever it cuts; asked alone and beside another.
        const next = seeded(698), pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)]!;
        const pieces = [code, value, card, '[REDACTED]', `[PERSON_${'ada0'.repeat(4)}]`, `[EMAIL_${'6980'.repeat(4)}]`, '⟦REF_698]', '⟦PERSON_698]', '⟦CARD_*46]', '[12]', '[ada]', '[Ada 698]', '[', ']', 'Ada', 'face', '698', 'person', 'card 4698', 'Lamp', ', ', ' '];
        const texts = Array.from({ length: 240 }, () => Array.from({ length: 1 + Math.floor(next() * 5) }, () => pick(pieces)).join(pick(['', ' '])));
        const parts = Array.from({ length: 260 }, () => { const text = pick(texts), from = Math.floor(next() * text.length); return text.slice(from, from + 1 + Math.floor(next() * pick([3, 9, 30]))); }).map((part) => pick([part, part.toUpperCase(), part.toLowerCase()]));
        const shown = (text: string) => parseTags(text).reduceRight((left, tag) => `${left.slice(0, tag.start)}${tag.kind === 'card' ? `*${tag.last4}]` : '\u0001'}${left.slice(tag.end)}`, text);
        const holds = (text: string, part: string) => (parseTags(part).length > 0 ? text : shown(text)).toLowerCase().includes(part.toLowerCase());
        await s.sql.begin(async (tx) => { await tx`SET LOCAL session_replication_role = replica`; await tx`INSERT INTO core.table_lines ${tx(['', ...texts].map((text, i) => ({ project_id: PROJECT, document_id: doc, table_no: 2, line_no: i + 1, page: 2, ordinal: 2, cells: [text] })))}`; });
        const lines = async (filter: LineFilter) => (await readTableLines(s.db, { ...AS_QUILL, documentIds: [doc], tables: [2], ...filter, take: { rows: texts.length + 1 } })).rows.map((row) => row.lineNo - 2).filter((line) => line >= 0);
        const outside = { some: 0, inATag: 0 };
        for (const part of parts) {
            const expected = texts.flatMap((text, i) => (holds(text, part) ? [i] : []));
            assert.deepEqual([await lines({ containsAll: [part] }), await lines({ containsAny: ['no such word', part] })], [expected, expected], JSON.stringify(part));
            outside.some += +(expected.length > 0); outside.inATag += +texts.some((text, i) => text.toLowerCase().includes(part.toLowerCase()) && !expected.includes(i));
        }
        assert.ok(outside.some > 150 && outside.inATag > 60, `the control: ${JSON.stringify(outside)}`);
    } finally { await deleteDocument(doc); }
});

/** A name's tags under two of its types, as a card's line and a sentence may write it. */
const twoTagsOf = (n: number) => [`[LOCATION_${hex(n, 16)}]`, `[ORGANIZATION_${hex(n, 16)}]`] as const;

// @lesson -- red with a column asked under the one type a call writes its name by (storeReads.ts, isColumn, columnAt): the memory answers that
// no table has it, and a computation reads no value of it.
test('@lesson a column that a table\'s first line names by a name\'s tag is reached under any of its types: by a cell asked, and as a computation\'s value, unit and label', async () => {
    const [asPlace, asFirm] = twoTagsOf(0x7b1);
    const doc = documentId(0xe4);
    await writeDocument({ id: doc, owner: WREN, published: true, records: [], passages: [{ page: 1, table: { no: 1, lines: [['Stall', ` ${asPlace} `], ['3', '12'], ['4', '7']] } }] });
    try {
        for (const column of [asPlace, asFirm]) {
            const reply = await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { doc, cell: { [column]: '12' } } }));
            assert.deepEqual([reply.rows.map((row) => row.line), reply.tables_with_no_such_column], [[2], undefined], column);
            const read = async (value: string, unit: string, label: string) => (await readLinesAsRows(s.db, { ...AS_QUILL, day: TODAY, documentIds: [doc], value: { names: ['Price', value] }, unit: { names: [unit] },
                labels: [{ names: [label] }] })).rows.map((row) => [row.value, row.unit, row.labels]);
            assert.deepEqual(await read(column, 'Stall', column), [['12', '3', ['12']], ['7', '4', ['7']]], column);
            assert.deepEqual(await read('Stall', column, 'Stall'), [['3', '12', ['3']], ['4', '7', ['4']]], column);
        }
    } finally { await deleteDocument(doc); }
});

// @lesson -- red with the leftmost taken of two columns that write one name by two of its tags (storeReads.ts, columnAt): the rent of the firm is summed for the place's; red with a
// condition on a cell that reads both of them (cellHolds): a line is found by the text of the column that was not asked.
test('@lesson of two columns that a table\'s first line names by one name\'s two tags, the one that writes the very tag asked is read, as a value, a unit, a label and a condition\'s cell; by a third tag, the first of them, and either\'s text finds a line', async () => {
    const [asPlace, asFirm] = twoTagsOf(0x7b9), asPerson = asPlace.replace('LOCATION', 'PERSON');
    const doc = documentId(0xf7);
    await writeDocument({ id: doc, owner: WREN, published: true, records: [], passages: [{ page: 1, table: { no: 1, lines: [['Stall', asPlace, asFirm, asFirm], ['3', '12', '10', '1'], ['4', '7', '8', '2']] } }] });
    try {
        const read = async (column: string) => (await readLinesAsRows(s.db, { ...AS_QUILL, day: TODAY, documentIds: [doc], value: { names: ['Price', column] }, unit: { names: [column] }, labels: [{ names: [column] }] })).rows
            .map((row) => [row.value, row.unit, row.labels]);
        const first = await readLinesAsRows(s.db, { ...AS_QUILL, day: TODAY, documentIds: [doc], value: { names: [asPerson, 'Stall'] } });
        assert.deepEqual(first.rows.map((row) => row.value), ['12', '7'], 'of two names asked, the first one\'s, by whichever tag, before the other\'s own column');
        const lines = async (column: string, text: string) => (await answered<TableLinesReply>(records(s.db, AS_QUILL, { type: 'table_line', where: { doc, cell: { [column]: text } } }))).rows.map((row) => row.line);
        for (const [column, cells] of [[asPlace, ['12', '7']], [asFirm, ['10', '8']], [asFirm.toLowerCase(), ['10', '8']], [asPerson, ['12', '7']]] as const) {
            assert.deepEqual(await read(column), cells.map((cell) => [cell, cell, [cell]]), column);
        }
        assert.deepEqual(await Promise.all((['7', '8', '2'] as const).map((text) => lines(asPlace, text))), [[3], [], [2]], 'the place\'s column: 12 holds a 2');
        assert.deepEqual(await Promise.all((['7', '8', '2'] as const).map((text) => lines(asFirm, text))), [[], [3], [3]], 'the firm\'s two');
        assert.deepEqual(await Promise.all((['7', '8', '2'] as const).map((text) => lines(asPerson, text))), [[3], [3], [2, 3]], 'neither writes it: either');
    } finally { await deleteDocument(doc); }
});

// @lesson -- red with a line's unit, or a value of one, keyed by the tag that its cell writes (storeReads.ts, readLinesAsRows): a firm written under
// two tags is two stalls, each taken, so that what one edition closed is summed beside what replaced it.
test('@lesson a computation reads the lines that write one name under two of its tags as one unit: the later edition\'s value alone, and two that say one thing one value', async () => {
    const [asPlace, asFirm] = twoTagsOf(0x7b2), [payerPlace, payerFirm] = twoTagsOf(0x7b3);
    const [before, after] = [documentId(0xe5), documentId(0xe6)];
    const edition = (id: string, year: number, ...lines: ReadonlyArray<readonly string[]>) => writeDocument({ id, owner: WREN, published: true, period: [`${year}-01-01`, `${year}-12-31`, `the year ${year}`],
        issued: `${year + 1}-01-20`, records: [], passages: [{ page: 1, table: { no: 1, lines: [['Stall', 'Rent', 'Payer'], ...lines] } }] });
    await edition(before, 2021, [`Stall of ${asPlace}`, '40', payerPlace]);
    await edition(after, 2022, [`Stall of ${asFirm}`, '55', payerFirm]);
    try {
        const read = async (value: string) => {
            const { rows, counts } = await readLinesAsRows(s.db, { ...AS_QUILL, day: TODAY, documentIds: [before, after], value: { names: [value] }, unit: { names: ['Stall'] } });
            return [rows.map((row) => [row.documentId, row.value]), (counts.statedTwice ?? []).length];
        };
        assert.deepEqual(await read('Rent'), [[[after, '55']], 0], 'the unit\'s later rent, once');
        assert.deepEqual((await read('Payer'))[1], 0, 'one payer, whichever tag each edition writes');
        // Two pages of no day, each alone: one value of a unit is no difference, whichever tag each writes it by; and a unit that one table states twice is told by the
        // lines that label it otherwise, not by a label under its other tag.
        const pages = [documentId(0xf1), documentId(0xf2)] as const;
        for (const [id, payer] of [[pages[0], payerPlace], [pages[1], payerFirm]] as const) {
            await writeDocument({ id, owner: WREN, published: true, records: [], passages: [{ page: 1, table: { no: 1, lines: [['Stall', 'Rent', 'Payer'], ['Quay 9', '30', payer], ...(id === pages[0] ? [['Quay 8', '20', payerPlace], ['Quay 8', '20', payerFirm]] : [])] } }] });
        }
        try {
            const { counts, rows } = await readLinesAsRows(s.db, { ...AS_QUILL, day: TODAY, documentIds: [...pages], value: { names: ['Payer'] }, unit: { names: ['Stall'] } });
            assert.deepEqual([(counts.statedTwice ?? []).length, rows.filter((row) => row.unit === 'Quay 9').length], [0, 1], 'one payer of the quay');
            const labelled = await readLinesAsRows(s.db, { ...AS_QUILL, day: TODAY, documentIds: [pages[0]], value: { names: ['Rent'] }, labels: [{ names: ['Payer'] }], unit: { names: ['Stall'] } });
            assert.deepEqual([labelled.rows.length, labelled.counts.labelledTwice ?? []], [2, []], 'one stall, one payer by two tags');
        } finally { for (const id of pages) await deleteDocument(id); }
    } finally { for (const id of [before, after]) await deleteDocument(id); }
});

// @lesson -- red with two values of a field told apart by a name's tag (storeReads.ts, frontOfUnit, its values in one writing): a fact that two
// writers state, each by a tag of the name, holds two values, and one restated under the other tag holds only since it was.
test('@lesson records: two statements of one fact, each under a tag of the name it gives, are one value in front: of two writers, not two that differ; of one, held since the first', async () => {
    const [asPlace, asFirm] = twoTagsOf(0x7b4), [harbour, dock] = [ORG(0x7b5), ORG(0x7b6)];
    const says = (id: string, owner: string, day: string, organization: string, value: string) => writeDocument({ id, owner, published: true, period: [day, day, 'the day it was said'],
        passages: [{ page: 1, text: `${organization} is audited by ${value}.` }], records: [{ type: 'organization_fact', passage: 1, statement: `${organization} is audited by ${value}.`,
            fields: { organization, attribute: 'auditor', value }, participants: [[organization, 'organization']], unit: { organization, attribute: 'auditor' } }] });
    const ids = [0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3].map(documentId) as [string, string, string, string, string, string], yard = ORG(0x7b7);
    const board = (tag: string) => `${PERSON(0x7b8)}, ${PERSON(0x7b9)}, ${PERSON(0x7ba)} and ${tag}`;
    await says(ids[0], WREN, '2026-01-10', harbour, asPlace);
    await says(ids[1], FERN, '2026-02-10', harbour, asFirm);
    await says(ids[2], WREN, '2026-01-10', dock, `Messrs ${asFirm}`);
    await says(ids[3], WREN, '2026-02-10', dock, `Messrs ${asPlace}`);
    await says(ids[4], WREN, '2026-01-10', yard, board(asFirm));
    await says(ids[5], FERN, '2026-02-10', yard, board(asPlace));
    try {
        const row = async (participant: string) => (await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'organization_fact', where: { participant } }))).rows[0]!;
        const [two, one] = [await row(harbour), await row(dock)];
        assert.deepEqual([two.front.value!.map((v) => [v.value, v.said_by.length]), two.undecided, two.challenged], [[[asFirm, 2]], undefined, undefined], 'two writers, one auditor, as the latest writes it');
        assert.deepEqual([one.front.value!.map((v) => [v.value, v.said_by.length]), one.since?.value, one.earlier], [[[`Messrs ${asPlace}`, 2]], '2026-01-10', undefined], 'one writer, the same auditor since the first');
        // A value of more names than a filter is asked under every type of: found as each of its statements writes it, though the front writes the latest.
        for (const tag of [asPlace, asFirm]) for (const where of [{ field: { value: board(tag) } }, { contains: { value: board(tag) } }, { field: { value: board(tag) }, held_in: ['2026-01-01', '2026-12-31'] }]) {
            assert.equal((await answered<RecordsReply>(records(s.db, AS_QUILL, { type: 'organization_fact', where: { ...where, participant: yard } }))).rows.length, 1, JSON.stringify(where));
        }
    } finally { for (const id of ids) await deleteDocument(id); }
});

// @lesson -- red with one of a name's two tags given wherever a read keeps one of them, the latest's, the least or the first listed (nameTags.ts, asShown; storeReads.ts: frontOfUnit's `given`, besideOf,
// readRoles, readWrittenAsOne, readLinesAsRows): whoever may be shown firms and not places reads neither, where the rows of each writing by itself would show them the firm. Red with a reader's kinds not
// asked where no row writes the registry's (StoreRead, `leaves`), or lost on the way to what holds now (`unfiltered`).
test('@lesson of a name that rows write under two tags a read gives the one that whoever is shown the name by either is shown it by, in each place where it gives one: the registry\'s type where a row writes it, else one of the reader\'s kinds', async () => {
    const names = [0xb00, 0xb01] as const, [x, y] = names, [place, firm, who] = ['LOCATION', 'ORGANIZATION', 'PERSON'].map((type) => (n: number) => tag(type, n)) as Array<(n: number) => string> as [(n: number) => string, (n: number) => string, (n: number) => string];
    const docs = Array.from({ length: 22 }, (_, k) => documentId(0x8000 + k)), day = (k: number) => [`2026-01-0${k}`, `2026-01-0${k}`, 'the day it was said'] as const;
    const audited = (subject: string, value: string): RecordSpec => ({ type: 'organization_fact', passage: 1, statement: 'It is audited.', fields: { organization: subject, attribute: 'auditor', value }, participants: [[subject, 'organization']], unit: { organization: subject, attribute: 'auditor' } });
    const met = (...of: readonly Participant[]): RecordSpec => ({ type: 'event', passage: 1, statement: 'They met.', fields: { name: 'They met.' }, participants: of });
    const [harbour, dock, host, guest, long, pier] = [0xb10, 0xb11, 0xb12, 0xb13, 0xb14, 0xb16].map(ORG) as [string, string, string, string, string, string];
    let at = 0;
    const page = (more: Partial<DocumentSpec>) => writeDocument({ id: docs[at++]!, owner: WREN, published: true, passages: [{ page: 1, text: 'Minutes.' }], records: [], ...more });
    // Each by the firm's tag first and by the place's after, or listed first: a value of two names, a correction's own, a role, who takes part and as what, a form, a stall and its label.
    await page({ records: [audited(harbour, `${firm(x)} and ${place(y)}`)], period: day(1) });
    await page({ records: [audited(harbour, `${place(x)} and ${firm(y)}`)], owner: FERN, period: day(2) });
    await page({ records: [audited(dock, ORG(0xb15))], period: day(1) });
    const [puts] = await page({ records: [audited(dock, firm(x))], period: day(2) });
    await page({ records: [audited(dock, place(x))], owner: FERN, period: day(3) });
    await s.sql`UPDATE core.memories SET asserts = 'corrects', mark_fields = ${s.sql.json({ value: ORG(0xb15) })}, tags = ARRAY(SELECT DISTINCT t COLLATE "C" FROM unnest(tags || ${[ORG(0xb15)]}::text[]) AS t ORDER BY 1),
        entity_anchors = ARRAY(SELECT DISTINCT t COLLATE "C" FROM unnest(entity_anchors || ${[ORG(0xb15)]}::text[]) AS t ORDER BY 1) WHERE project_id = ${PROJECT} AND memory_id = ${puts!}`;
    // A correction that names the value by its other tag finds it wrong all the same.
    await page({ records: [audited(pier, firm(x))], period: day(1) });
    const [mends] = await page({ records: [audited(pier, ORG(0xb17))], period: day(2) });
    await s.sql`UPDATE core.memories SET asserts = 'corrects', mark_fields = ${s.sql.json({ value: place(x) })}, tags = ARRAY(SELECT DISTINCT t COLLATE "C" FROM unnest(tags || ${[place(x)]}::text[]) AS t ORDER BY 1),
        entity_anchors = ARRAY(SELECT DISTINCT t COLLATE "C" FROM unnest(entity_anchors || ${[place(x)]}::text[]) AS t ORDER BY 1) WHERE project_id = ${PROJECT} AND memory_id = ${mends!}`;
    await page({ records: [met([host, `agent for ${firm(x)}`]), met([host, `agent for ${place(x)}`])] });
    await page({ records: [met([guest, `clerk of ${place(x)}`], [guest, `clerk of ${firm(x)}`], [place(x), 'party'], [firm(x), 'party'])] });
    for (const as of [place, firm]) await page({ forms: [[as(0xb14), as(x)]] });
    const lines = async (rents: readonly [string, string]) => { const ids = [docs[at]!, docs[at + 1]!]; for (const [k, as] of [firm, place].entries()) await page({ owner: k === 0 ? WREN : FERN, passages: [{ page: 1, table: { no: 1, lines: [['Stall', 'Rent'], [as(x), rents[k]!]] } }], period: day(k + 1) }); return ids; };
    const [once, twice] = [await lines(['17', '17']), await lines(['17', '18'])];
    // A stall whose keeper two writers give under each tag, beside a third's; and one that only a line that its writer said again writes by the firm's.
    const stalls = async (...stated: ReadonlyArray<readonly [owner: string, head: string, stall: string, cell: string]>) => { const ids: string[] = [];
        for (const [k, [owner, head, stall, cell]] of stated.entries()) { ids.push(docs[at]!); await page({ owner, passages: [{ page: 1, table: { no: 1, lines: [['Stall', head], [stall, cell]] } }], period: day(k + 1) }); } return ids; };
    const keepers = await stalls([WREN, 'Keeper', 'Stall 4', `${firm(x)} `], [FERN, 'Keeper', 'Stall 4', place(x)], [QUILL, 'Keeper', 'Stall 4', ORG(0xb18)]);
    const again = await stalls([WREN, 'Rent', firm(x), '17'], [WREN, 'Rent', place(x), '17'], [FERN, 'Rent', place(x), '18']);
    const now = () => Date.parse('2026-02-01T12:00:00Z');
    /** What each read gives of the names, in one writing of the rest. */
    const given = async (read: StoreRead) => {
        const front = async (subject: string) => (await answered<RecordsReply>(records(s.db, read, { type: 'organization_fact', where: { participant: subject } }, { now }))).rows[0]!.front.value!.map((v) => v.value);
        type Marked = { readonly document: string | null; readonly no_longer_holds?: ReadonlyArray<{ readonly now?: ReadonlyArray<{ readonly value: string }> }> };
        const holding = (rows: readonly Marked[]) => [...new Set(rows.filter((row) => (docs as ReadonlyArray<string | null>).includes(row.document)).flatMap((row) => row.no_longer_holds ?? []).flatMap((moved) => (moved.now ?? []).map((one) => one.value)))];
        const marks = holding((await answered<Reply>(entity(s.db, read, { tag: dock, list: 'records' }, { now, forModel: true }))).records as readonly Marked[]);
        const nearest = holding((await answered<RecordSearchReply>(recordSearch(s.db, read, { vector: vectorOf('It is audited.'), embeddingModel: EMBEDDING_SPACE_STAMP }, { now, forModel: true }))).records as unknown as readonly Marked[]);
        const own = await answered<EntityReply>(entity(s.db, read, { tag: host }, { now })), form = await answered<EntityReply>(entity(s.db, read, { tag: long }, { now }));
        const [met] = (await readCountedRecords(s.db, { ...read, typeName: 'event', participant: guest, participants: 12, rolesOf: guest })).rows;
        const read_ = async (documentIds: readonly string[], value = 'Rent') => readLinesAsRows(s.db, { ...read, day: '2026-02-01', documentIds, value: { names: [value] }, unit: { names: ['Stall'] }, labels: [{ names: ['Stall'] }] });
        const told = async (documentIds: readonly string[], value?: string) => (await read_(documentIds, value)).counts.statedTwice ?? [];
        return { value: await front(harbour), corrected: await front(dock), mended: await front(pier), marks, nearest, role: own.roles.map((r) => r.role), form: form.written_as_one_with!.map((f) => ('tag' in f ? f.tag : f.word)),
            takesPart: met!.participants!.map((one) => `${one.participant} ${one.role}`), itsRoles: met!.classRoles, label: (await read_(once)).rows.map((row) => row.labels), stall: [...await told(twice), ...await told(again)].map((unit) => unit.unit),
            keepers: (await told(keepers, 'Keeper')).map((unit) => [unit.valuesTotal, ...unit.values.map((line) => line.cell)]) };
    };
    const whole = (as: (n: number) => string) => ({ value: [`${as(x)} and ${as(y)}`], corrected: [as(x)], mended: [ORG(0xb17)], marks: [as(x)], nearest: [as(x), ORG(0xb17)], role: [`agent for ${as(x)}`], form: [as(x)], takesPart: [`${guest} clerk of ${as(x)}`, `${as(x)} party`], itsRoles: [`clerk of ${as(x)}`], label: [[as(x)]], stall: [as(x), as(x)], keepers: [[2, ORG(0xb18), as(x)]] });
    const held = async (type: string, partsOnly = false) => { for (const n of names) await s.sql`INSERT INTO core.entity_identity ${s.sql({ project_id: PROJECT, entity_id: hex(n, 16), entity_class: 'name', entity_type: type, commitment: hex(n, 16).repeat(4), parts_only: partsOnly, type_version: 2 })}
        ON CONFLICT (project_id, entity_id) DO UPDATE SET entity_type = EXCLUDED.entity_type, parts_only = EXCLUDED.parts_only`; };
    try {
        await held('ORGANIZATION');
        for (const leaves of [undefined, ['LOCATION'], ['ORGANIZATION']] as const) assert.deepEqual(await given({ ...AS_QUILL, ...(leaves === undefined ? {} : { leaves }) }), whole(firm), `a firm to the registry, ${leaves}`);
        await held('LOCATION');
        assert.deepEqual(await given({ ...AS_QUILL, leaves: ['ORGANIZATION'] }), whole(place), 'a place');
        // Held under a kind that no row writes: by the reader's own, whichever row is the latest, the first or the least.
        await held('PERSON');
        assert.deepEqual([await given({ ...AS_QUILL, leaves: ['PERSON', 'ORGANIZATION'] }), await given({ ...AS_QUILL, leaves: ['PERSON', 'LOCATION'] })], [whole(firm), whole(place)]);
        assert.ok(!JSON.stringify(await given(AS_QUILL)).includes(who(x)), 'never by a tag that no row writes');
    } finally { for (const id of docs) await deleteDocument(id); await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${PROJECT} AND entity_id = ANY(${names.map((n) => hex(n, 16))}::text[])`; }
});

// @lesson -- red with a list in the order of the tags that its names are given under (storeReads.ts, readRoles; tools.ts, formsOf, `least`): what a place's tag puts among the first, given by a
// person's, which comes after every firm's, is left out of a list that is cut. Red with a role's place by the records of its writings together: it goes before one of as many that comes before each of them.
test('@lesson a list that is cut keeps a role and a form at the place of the first of their writings, whichever tag they are given under, and lists the roles of the most records first', async () => {
    const x = 0xb31, clerk = ORG(0xb34), [place, person] = ['LOCATION', 'PERSON'].map((type) => tag(type, x)) as [string, string], [host, long] = [ORG(0xb32), ORG(0xb33)], docs = [documentId(0x8020), documentId(0x8021), documentId(0x8022), documentId(0x8023)] as const, keeper = ORG(0xb35);
    const met = (...roles: readonly string[]): RecordSpec => ({ type: 'event', passage: 1, statement: 'They met.', fields: { name: 'They met.' }, participants: roles.map((role) => [host, role] as const) });
    const firms = Array.from({ length: ROLES_LISTED + 2 }, (_, n) => ORG(0xb40 + n));
    await s.sql`INSERT INTO core.entity_identity ${s.sql({ project_id: PROJECT, entity_id: hex(x, 16), entity_class: 'name', entity_type: 'PERSON', commitment: hex(x, 16).repeat(4) })}`;
    await writeDocument({ id: docs[0], owner: WREN, published: true, passages: [{ page: 1, text: 'Minutes.' }], records: [met(`agent for ${place}`, `agent for ${person}`), ...firms.map((firm) => met(`agent for ${firm}`))],
        forms: [[tag('LOCATION', 0xb33), place], ...firms.slice(0, 9).map((firm) => [long, firm] as const)] });
    const each = (role: string) => ({ ...met(), participants: [[clerk, role] as const] });
    await writeDocument({ id: docs[2], owner: WREN, published: true, passages: [{ page: 1, text: 'Minutes.' }], records: [...['clerk', 'clerk'].map(each), ...firms.flatMap((firm) => [`agent for ${firm}`, `agent for ${firm.replace('ORGANIZATION', 'LOCATION')}`].map(each))] });
    await writeDocument({ id: docs[1], owner: WREN, published: true, passages: [{ page: 1, text: 'Minutes.' }], records: [], forms: [[tag('PERSON', 0xb33), person]] });
    try {
        const [{ roles, roles_total }, form] = [await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: host })), await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: long }))];
        assert.deepEqual([roles[0]!.role, roles.length < roles_total], [`agent for ${person}`, true]);
        assert.deepEqual([form.written_as_one_with![0], form.written_as_one_with_total], [{ ...form.written_as_one_with![0], tag: person }, 10]);
        // Thirty-two roles of two records each, one a writing, and the clerk's, of two in one: kept, and listed by its text among as many.
        const clerks = await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: clerk }));
        assert.deepEqual([clerks.roles.at(-1), clerks.roles.length, clerks.roles_total, new Set(clerks.roles.map((role) => role.records))], [{ role: 'clerk', records: 2 }, ROLES_LISTED, firms.length + 1, new Set([2])]);
        await writeDocument({ id: docs[3], owner: WREN, published: true, passages: [{ page: 1, text: 'Minutes.' }], records: ['clerk', 'clerk', 'clerk', `agent for ${place}`, `agent for ${place}`, `agent for ${person}`, `agent for ${person}`].map((role) => ({ ...met(), participants: [[keeper, role] as const] })) });
        assert.deepEqual((await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: keeper }))).roles, [{ role: `agent for ${person}`, records: 4 }, { role: 'clerk', records: 3 }], 'the most records first');
    } finally { for (const id of docs) await deleteDocument(id); await s.sql`DELETE FROM core.entity_identity WHERE project_id = ${PROJECT} AND entity_id = ${hex(x, 16)}`; }
});

// @lesson -- red with a path's next step reaching the records of a name under the one tag its last record listed it by (storeReads.ts, reachedAs), with
// that name met twice, once a tag (nextOf), or with the records of a form counted under its own tag alone (`formOf`).
test('@lesson graph: a path goes on through a name whose next record lists it under another of its tags, met once whichever they are; and a form\'s records are those of every tag of it', async () => {
    const doc = documentId(0xeb), [first, last, beside] = [ORG(0x7c0), PERSON(0x7c1), PERSON(0x7c2)];
    const [onePlace, oneFirm] = twoTagsOf(0x7c3), [twoPlace, twoFirm] = twoTagsOf(0x7c4), [formPlace, formFirm] = twoTagsOf(0x7c5);
    const link = (...who: readonly string[]): RecordSpec => ({ type: 'event', passage: 1, statement: `${who.join(' met ')}.`, fields: { name: who.join(' met ') }, participants: who.map((tag) => [tag, 'party'] as const) });
    const ids = await writeDocument({ id: doc, owner: WREN, published: true, forms: [[first, formFirm]], passages: [{ page: 1, text: 'The chain.' }],
        records: [link(first, onePlace), link(first, oneFirm, beside), link(oneFirm, twoPlace), link(twoFirm, last), link(formFirm, beside), link(formPlace, last)] });
    try {
        const path = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: first, depth: 3 }));
        const hops = path.hops.map((hop) => [hop.from, hop.shown.map((edge) => ids.indexOf(edge.record[1])).sort()]);
        // The first step's two records reach one name, by two tags, and the one beside it; from them the third record, and the form's with the one beside; then the last two.
        assert.deepEqual(hops, [[1, [0, 1]], [2, [2, 4]], [2, [3, 5]]]);
        assert.deepEqual(path.hops[1]!.shown.map((edge) => edge.via).sort(), [[oneFirm], [beside]].sort(), 'each record of the second step through one identity, by the tag that it lists');
        // A role held under the other tag is that identity's own, and a role that writes a name is asked by any of its tags.
        const own = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: first, depth: 2, roles: ['party'] }));
        assert.deepEqual(own.roles_held_by_the_entity_reached_through, { records: 4, of: 4 });
        assert.deepEqual(path.written_as_one_with, [{ tag: formFirm, records: 2, read_here: 2 }]);
    } finally { await deleteDocument(doc); }
});

// @lesson -- red with a step's cap one for a name whichever of its tags its records list it by (storeReads.ts, stepLinks' `via`): forty records under each, and the graph keeps sixty.
test('@lesson graph: the records that a step reaches through a name are cut by each of its tags apart, so that a name under two hides none that one alone would show', async () => {
    const doc = documentId(0xf1), start = ORG(0x7c8), [asPlace, asFirm] = twoTagsOf(0x7c9), each = GRAPH_CAP - 20;
    const link = (k: number, ...who: readonly string[]): RecordSpec => ({ type: 'event', passage: 1, statement: `Count ${k}.`, fields: { name: `Count ${k}` }, participants: who.map((tag) => [tag, 'party'] as const) });
    await writeDocument({ id: doc, owner: WREN, published: true, passages: [{ page: 1, text: 'The counts.' }],
        records: [link(0, start, asPlace), link(1, start, asFirm), ...Array.from({ length: 2 * each }, (_, k) => link(k + 2, k % 2 === 0 ? asPlace : asFirm))] });
    try {
        const path = await answered<GraphReply>(graph(s.db, AS_QUILL, { start, depth: 2 }));
        assert.deepEqual([path.hops.map((hop) => [hop.from, hop.records]), path.cut_at], [[[1, 2], [1, 2 * each]], undefined]);
    } finally { await deleteDocument(doc); }
});

// @lesson -- red with the records that an answer's rows rested on read again for a name by the one tag that its text writes (storeReads.ts, readAnswerMaterial's
// `besideRead`): of a record that writes the name by its other tag the masker is handed no writing, and whoever may read the name reads its tag, `not_held`.
test('@lesson an answer in clear reads again, of the records that its rows rested on, each that names somebody its text does, by whichever of the name\'s tags; and no other', async () => {
    const [asPlace, asFirm] = twoTagsOf(0x7d8), doc = documentId(0xf0);
    const kept = (who: string, k: number): RecordSpec => ({ type: 'event', passage: 1, statement: `${who} keeps gate ${k}.`, fields: { name: `gate ${k}` }, participants: [[who, 'keeper']] });
    const ids = await writeDocument({ id: doc, owner: WREN, published: true, passages: [{ page: 1, text: 'The gates.' }], records: [kept(asPlace, 1), kept(asFirm, 2), kept(ORG(0x7d9), 3)] });
    await searchWorld(s).member(PROJECT, SPACE, QUILL);
    const session = await sessionProof(s, QUILL, 'data', Date.parse('2042-01-01T12:00:00Z'));
    const [{ id }] = await s.sql<Array<{ id: string }>>`SELECT session_id AS id FROM core.authentication_sessions WHERE token_hash = ${session.tokenHash}` as unknown as [{ id: string }];
    const beside = async (...identities: readonly string[]) => [...(await readAnswerMaterial(s.db, AS_QUILL, { shown: [], restsOn: [], namespaces: [], results: [], cards: [], identities, written: [], documents: [], versions: [],
        supports: ids.map((record) => [SPACE, record] as const) }, { subject: QUILL, recipient: { kind: 'session', session: id }, want: 'answer', clear: [], at: session.at })).beside.keys()].map((key) => ids.indexOf(key.split(' ')[1]!)).sort();
    try {
        for (const tag of [asPlace, asFirm]) assert.deepEqual(await beside(tag), [0, 1], tag);
        assert.deepEqual([await beside(ORG(0x7d9)), await beside(`[EMAIL_${hex(0x7d8, 16)}]`), await beside()], [[2], [], []]);
    } finally { await deleteDocument(doc); }
});

// @lesson -- red with a pair a step on looked for under the one tag that the first writes (storeReads.ts, readWrittenAsOne, `near`), or a form named once for
// each of its tags (tools.ts, formsOf); with the roles that write a name grouped by its tag (readRoles), or a name a record lists by two tags shown twice (besideOf).
test('@lesson entity and records: the forms written as one go on through a name under another of its tags and name each once; a role that writes a name, and one who takes part twice, are one', async () => {
    const [keeperPlace, keeperFirm] = twoTagsOf(0x7d0), [formPlace, formFirm] = twoTagsOf(0x7d1), [startPlace, started] = twoTagsOf(0x7d2), [otherPlace, otherFirm] = twoTagsOf(0x7d3);
    const docs = [0xec, 0xed, 0xee].map(documentId) as [string, string, string];
    const kept = (role: string, day: string, ...who: readonly string[]): RecordSpec => ({ type: 'event', passage: 1, statement: `The count of ${day}.`, fields: { name: `The count of ${day}`, date: day },
        participants: [[started, role], ...who.map((tag) => [tag, 'keeper'] as const)] });
    await writeDocument({ id: docs[0], owner: WREN, published: true, forms: [[started, formFirm], [started, otherFirm]], passages: [{ page: 1, text: 'One.' }], records: [kept(`agent of ${keeperPlace}`, '2026-03-01', keeperPlace, keeperFirm)] });
    await writeDocument({ id: docs[1], owner: WREN, published: true, forms: [[formPlace, 'StQ']], passages: [{ page: 1, text: 'Two.' }], records: [kept(`agent of ${keeperFirm}`, '2026-03-02')] });
    await writeDocument({ id: docs[2], owner: WREN, published: true, forms: [[startPlace, otherPlace]], passages: [{ page: 1, text: 'Three.' }], records: [] });
    try {
        const reply = await answered<EntityReply>(entity(s.db, AS_QUILL, { tag: started }));
        assert.deepEqual(reply.written_as_one_with?.map((form) => ('tag' in form ? form.tag : form.word)), ['StQ', formPlace, otherPlace], 'the form a step on through its other tag, and one that two pages write by two, once');
        assert.deepEqual([reply.roles, reply.roles_total], [[{ role: `agent of ${keeperPlace}`, records: 2 }], 1], 'one role, of both records');
        for (const tag of [keeperPlace, keeperFirm]) assert.equal((await answered<GraphReply>(graph(s.db, AS_QUILL, { start: started, roles: [`agent of ${tag}`] }))).hops[0]!.records, 2, `a role asked by ${tag}`);
        const listed = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: started }));
        assert.deepEqual(listed.hops[0]!.shown.map((edge) => edge.participants.map((one) => [one.tag, one.role])).sort((a, b) => b.length - a.length)[0],
            [[started, `agent of ${keeperPlace}`], [keeperPlace, 'keeper']], 'who takes part, each once');
    } finally { for (const id of docs) await deleteDocument(id); }
});

// @lesson -- red with a participant's two rows of one role shown as one whatever their periods (storeReads.ts, besideOf): who was agent of two persons, both since erased, in 2019 and in
// 2021, is shown to have been in 2019 alone.
test('@lesson a participant whose two roles an erasure left alike is shown in each, with its period; a name listed under two of its tags in one role and one period, once', async () => {
    const [agent, [asPlace, asFirm]] = [PERSON(0x7ca), twoTagsOf(0x7cb)], [early, late] = [['2019-01-01', '2019-12-31'], ['2021-01-01', '2021-12-31']] as const;
    const [id] = await writeAlone(PROJECT, [{ type: 'person_role', statement: `${agent} was agent of two.`, fields: { holder: agent, role: 'agent' },
        participants: [[agent, `agent of ${PERSON(0x7cc)}`, early], [agent, `agent of ${PERSON(0x7cd)}`, late], [asPlace, 'office', early], [asFirm, 'office', early], [asFirm, 'office', late]] }]);
    try {
        await s.sql`UPDATE core.record_participants SET role = 'agent of [REDACTED]' WHERE project_id = ${PROJECT} AND memory_id = ${id!} AND ordinal <= 2`;
        const [row] = (await readCountedRecords(s.db, { ...AS_QUILL, typeName: 'person_role', participant: agent, participants: 12, rolesOf: agent })).rows;
        assert.deepEqual([row!.participants!.map((one) => [one.participant, one.role, one.rolePeriod?.slice(1, 5)]), row!.participantsOfRecord, row!.classRoles],
            [[[agent, 'agent of [REDACTED]', '2019'], [agent, 'agent of [REDACTED]', '2021'], [asPlace, 'office', '2019'], [asFirm, 'office', '2021']], 4, ['agent of [REDACTED]', 'agent of [REDACTED]']]);
    } finally { await s.sql`DELETE FROM core.memories WHERE project_id = ${PROJECT} AND memory_id = ${id!}`; }
});

// @lesson -- red with the classes read of every name that a release was admitted with (storeReads.ts, readAnswerMaterial, `releasedNames`): one that the levels keep since stays its tag, and
// the steps that ask for it, which tie nothing, are cut as the shown one's are. Red with two tags of one class told as two names: a row that writes the one would tie the other.
test('@lesson a release is told the identities of the classes of the names that its statement lets out, and of no other it was admitted with', async () => {
    const [let_out, also, kept, keptToo] = [PERSON(0x7e0), PERSON(0x7e1), ORG(0x7e2), ORG(0x7e3)], idOf = (tag: string) => tag.slice(-17, -1);
    const g = await publishedClasses([[let_out, also], [kept, keptToo]]);
    await s.sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by) VALUES (${PROJECT}, ${SPACE}, ${QUILL}, ${QUILL}) ON CONFLICT DO NOTHING`;
    const session = await sessionProof(s, QUILL, 'data', Date.parse('2042-02-01T12:00:00Z'));
    const [{ id }] = await s.sql<Array<{ id: string }>>`SELECT session_id AS id FROM core.authentication_sessions WHERE token_hash = ${session.tokenHash}` as unknown as [{ id: string }];
    const [{ incarnation }] = await s.sql<Array<{ incarnation: string }>>`SELECT incarnation_id::text AS incarnation FROM core.projects WHERE project_id = ${PROJECT}` as unknown as [{ incarnation: string }];
    await s.sql`INSERT INTO core.exit_switches (project_id, family, clear_policy, release_policy) VALUES (${PROJECT}, 'PERSON', 'on_request', 'on_request'), (${PROJECT}, 'ORGANIZATION', 'on_request', 'forbidden')`;
    try {
        const read = await readAnswerMaterial(s.db, AS_QUILL, { shown: [], restsOn: [], namespaces: [], results: [], cards: [], identities: [], written: [], documents: [], versions: [] },
            { subject: QUILL, recipient: { kind: 'session', session: id }, want: 'reason', clear: ['PERSON', 'ORGANIZATION'], at: session.at,
                release: { tags: [let_out, kept], destination: 'test-destination', retentionDays: 30, incarnation, generation: g } });
        assert.deepEqual([read.releasedTags, read.releasedNames], [[let_out], [{ tags: [let_out], identities: [idOf(let_out), idOf(also)] }]]);
    } finally { await s.sql`DELETE FROM core.exit_switches WHERE project_id = ${PROJECT}`; }
});

// @lesson -- red with the graph's cap counted by each tag of the start's class (storeReads.ts, stepLinks' via), and with a page of a
// class's records past the first read as the tag's alone.
test('@lesson a class\'s pages and bounds hold as a tag\'s: its records a page at a time, each once, its total the class\'s; the graph\'s cap cuts the class once, through the tag asked', async () => {
    const g = await publishedClasses([[HUB, SIXTY]]);
    const rows = async (read: StoreRead, t: string) => (await everyRecordsPage(read, { type: 'event', where: { participant: t } })).flatMap((p) => unitRecords(p.rows));
    const paged = await everyRecordsPage(atGeneration(g), { type: 'event', where: { participant: HUB } });
    const both = [...await rows(AS_QUILL, HUB), ...await rows(AS_QUILL, SIXTY)].sort();
    assert.deepEqual([paged.length > 1, paged.flatMap((p) => unitRecords(p.rows)).sort(), paged.map((p) => p.total)], [true, both, paged.map(() => both.length)]);
    const reached = await answered<GraphReply>(graph(s.db, atGeneration(g), { start: HUB }));
    assert.deepEqual([reached.complete, reached.cut_at?.map((c) => [c.entity, c.records])], [false, [[HUB, both.length]]], 'one cut, the class\'s');
    assert.ok(reached.how_to_read_the_rest !== undefined && reached.complete_scope.includes(String(CLASS_IDENTITIES_MOST)), 'and what bounds a class, said');
});

// @lesson -- red with the start's class read at a step past the first (storeReads.ts, readTraversal, each step's class): the class's
// records past the cap are reached again at the second step, through the tag asked, and cut again.
test('@lesson graph reads the start\'s class at its first step alone: a class past the cap is cut once, and no later step reaches its records through it', async () => {
    const g = await publishedClasses([[HUB, SIXTY]]);
    const total = (await answered<RecordsReply>(records(s.db, atGeneration(g), { type: 'event', where: { participant: HUB } }))).total;
    const reached = await answered<GraphReply>(graph(s.db, atGeneration(g), { start: HUB, depth: 2 }));
    assert.deepEqual([reached.cut_at?.map((c) => [c.entity, c.records]), reached.hops.map((h) => [h.depth, h.from, h.records])],
        [[[HUB, total]], [[1, 1, GRAPH_CAP], [2, GRAPH_CAP, 0]]]);
});

// @lesson -- red with a list's places filled in the words' order (storeReads.ts, unitFormOf): the stage keys a list as a set, sorted by its
// tags' text, so a class's other name may sort on the other side of a name the list holds; read as a set, the two lists are one unit's.
test('@lesson records: two records whose lists of participants one class fills are one unit, wherever the class\'s names sort in the list', async () => {
    const [low, mid, high] = [ORG(901), ORG(902), ORG(903)].sort() as [string, string, string];
    const g = await publishedClasses([[low, high]]);
    const ids = await writeAlone(PROJECT, [
        { type: 'event', statement: 'The quay meeting.', fields: { name: 'the quay meeting' }, participants: [[mid, 'party'], [low, 'party']], unit: { name: 'the quay meeting' } },
        { type: 'event', statement: 'The quay meeting again.', fields: { name: 'the quay meeting' }, participants: [[mid, 'party'], [high, 'party']],
            unit: { name: 'the quay meeting' } },
    ]);
    try {
        const page = await answered<RecordsReply>(records(s.db, atGeneration(g), { type: 'event', where: { participant: mid } }));
        assert.deepEqual(page.rows.map((r) => recordsOfRow(r).filter((id) => ids.includes(id)).sort()).filter((u) => u.length > 0), [[...ids].sort()]);
    } finally {
        await s.sql`DELETE FROM core.memories WHERE project_id = ${PROJECT} AND memory_id = ANY(${ids})`;
    }
});

// @lesson -- red with a tool's statement reading a generation gone as one that links nothing (storeReads.ts, askedClassCte's guard), and
// with the guard read by a scan's row alone (askedClass, `held`): a Space that holds no row answers empty from a generation gone.
test('@lesson a tool whose generation is gone past its bound is refused GB013, as the search is, whether its statements find rows or none', async () => {
    const EMPTY = 'space-empty';
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${EMPTY}, 'An empty Space') ON CONFLICT DO NOTHING`;
    const old = await publishedClasses([[LONG, SHORT]]);
    await publishedClasses([]);
    await publishedClasses([]);
    await s.sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${PROJECT}`;
    await publishedClasses([]);
    assert.equal((await s.sql`SELECT 1 FROM core.identity_generations WHERE project_id = ${PROJECT} AND generation = ${old}`).length, 0, 'the fixture: gone');
    const nobody = ORG(999);
    for (const [what, call] of [
        ['records', () => records(s.db, atGeneration(old), { type: 'event', where: { participant: LONG } })],
        ['records of a tag no row holds', () => records(s.db, atGeneration(old), { type: 'event', where: { participant: nobody } })],
        ['records of a type read whole, its units formed at the generation', () => records(s.db, atGeneration(old), { type: 'event' })],
        ['entity', () => entity(s.db, atGeneration(old), { tag: LONG })], ['entity of a tag no row holds', () => entity(s.db, atGeneration(old), { tag: nobody, list: 'passages' })],
        ['entity, its records', () => entity(s.db, atGeneration(old), { tag: LONG, list: 'records' })],
        ['entity, its candidates', () => entity(s.db, atGeneration(old), { tag: JOHN_SMITH, list: 'candidates' })],
        ['graph', () => graph(s.db, atGeneration(old), { start: LONG })], ['graph of a tag no row holds', () => graph(s.db, atGeneration(old), { start: nobody })],
        ['records of a Space that holds none', () => records(s.db, { ...atGeneration(old), scope: { projectId: PROJECT, clusterIds: [EMPTY] } }, { type: 'event', where: { participant: LONG } })],
        ['entity of a Space that holds none', () => entity(s.db, { ...atGeneration(old), scope: { projectId: PROJECT, clusterIds: [EMPTY] } }, { tag: LONG, list: 'passages' })],
    ] as const) {
        await assert.rejects(call(), (error: unknown) => failureCode(error) === 'GB013', what);
    }
});

test('each statement of a tool that reads a class reads it by index: each identity\'s root by identity_roots\' key, its class by identity_roots_root_idx, each other identity\'s tag by entity_identity\'s key, each by its generation', async () => {
    const g = await publishedClasses([[LONG, SHORT], [JOHN_SMITH, MARY_SMITH]]);
    await s.sql`ANALYZE core.identity_roots, core.identity_generations, core.entity_identity`;
    const read = atGeneration(g);
    const statements: ReadonlyArray<readonly [string, (db: Executor) => Promise<unknown>]> = [
        ['records', (db) => readCountedRecords(db, { ...read, typeName: 'event', participant: LONG, take: { rows: 25 } })],
        ['records, and what is read beside them', (db) => readCountedRecords(db, { ...read, typeName: 'event', mentions: LONG, rolesOf: LONG,
            participants: PARTICIPANTS_SHOWN, standingsAt: '2026-12-11', documents: true, take: { rows: 25 } })],
        ['passages', (db) => readCountedPassages(db, { ...read, tag: LONG, take: { rows: 10 } })],
        ['roles', (db) => readRoles(db, { ...read, participant: LONG })],
        ['name pairs', (db) => readNamePairs(db, { ...read, tag: JOHN_SMITH })],
        ['forms', (db) => readWrittenAsOne(db, { ...read, forms: [LONG], classOf: LONG })],
        ['passage places', (db) => readPassagePlaces(db, { ...read, tags: [LONG], classOf: LONG })],
        ['record places', (db) => readRecordPlaces(db, { ...read, tags: [LONG], classOf: LONG })],
        ['a graph\'s traversal, its participants, its forms and its places', (db) => readTraversal(db, { ...read, start: LONG, depth: 2, forms: [SHORT], cap: GRAPH_CAP,
            participants: PARTICIPANTS_SHOWN, standingsAt: '2026-12-11' })],
        ['a unit\'s history', (db) => readUnitHistory(db, { ...read, day: '2026-12-11', record: [SPACE, W.long[0]!], rows: 25 })],
    ];
    type Node = { 'Node Type'?: string; 'Relation Name'?: string; 'Index Name'?: string; 'Index Cond'?: string; Plans?: Node[] };
    const nodes = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(nodes)];
    for (const [what, run] of statements) {
        const all = nodes(await planOf(s, await sentBy(s, run)) as Node);
        const read = all.filter((n) => n['Index Name']?.startsWith('identity_roots') === true);
        assert.deepEqual([...new Set(read.map((n) => JSON.stringify([n['Index Name'], /generation = /.test(String(n['Index Cond'])), /(entity_id|root_id) = /.exec(String(n['Index Cond']))?.[1]])))].sort(),
            [JSON.stringify(['identity_roots_pk', true, 'entity_id']), JSON.stringify(['identity_roots_root_idx', true, 'root_id'])], what);
        assert.ok(!all.some((n) => n['Relation Name'] === 'identity_roots' && n['Node Type'] === 'Seq Scan'), `${what}: no scan of the generations' rows`);
        assert.ok(all.some((n) => n['Relation Name'] === 'entity_identity' && n['Index Name'] === 'entity_identity_pk'), `${what}: the types by the registry's key`);
    }
});

// @lesson -- red with a graph's class read in a statement of its own (storeReads.ts, askedClass), which no route's count holds.
test('@lesson graph costs at a class\'s generation the statements it costs at none, of the same forms: its class read in the statements it has', async (t) => {
    const g = await publishedClasses([[LONG, SHORT], [HUB, SIXTY], [CHAIN[0]!, PERSON(16)]]);
    for (const [start, depth] of [[LONG, 1], [HUB, 1], [CHAIN[0]!, 3]] as const) {
        const none = await sentAllBy(s, (db) => graph(db, AS_QUILL, { start, depth }));
        const ofClass = await sentAllBy(s, (db) => graph(db, atGeneration(g), { start, depth }));
        t.diagnostic(`graph from ${start}, depth ${depth}: ${none.length} statements at no generation, ${ofClass.length} at a class's`);
        assert.equal(ofClass.length, none.length, `${start}, depth ${depth}`);
        assert.ok(ofClass.some((statement) => /asked_class/u.test(statement.sql)), 'its class read');
    }
});

// @lesson -- red with a step of the graph, the participants of its records, its forms' records or a start's places read in a statement
// of their own (tools.ts, graph): a step and its participants cost two, a form's records one, a tag no record lists two for its places.
test('@lesson graph reads the forms written as one with its start, then its traversal in one statement, whatever its depth: alone, through a class at depths 1 to 3, and where the class\'s form is a tag', async (t) => {
    // A tag no record lists, in a class with an identity whose records lead three steps on; another, in a class whose other identity is
    // written as one with a tag, which has a record of its own.
    const [bare, member, second, third, fourth] = [PERSON(0xc00), PERSON(0xc01), PERSON(0xc02), PERSON(0xc03), PERSON(0xc04)];
    const [named, formed, form, met] = [PERSON(0xc10), ORG(0xc11), ORG(0xc12), PERSON(0xc13)];
    await writeDocument({ id: documentId(0xc0), owner: WREN, published: true, passages: [{ page: 1, text: `${bare} and ${named} were named.` }], forms: [[formed, form]],
        records: [[member, second], [second, third], [third, fourth], [form, met]].map(([one, other], k): RecordSpec => ({ type: 'event', statement: `A meeting of the class, ${k}.`,
            fields: { name: `A meeting of the class ${k}` }, participants: [[one!, 'party'], [other!, 'party']], event: ['2023-04-01', '2023-04-01'] })) });
    try {
        const g = await publishedClasses([[bare, member], [named, formed]]);
        const cost = async (read: StoreRead, start: string, depth: number) => (await sentAllBy(s, (db) => graph(db, read, { start, depth }))).length;
        const costs = {
            alone: [await cost(AS_QUILL, bare, 1), await cost(AS_QUILL, bare, 2), await cost(AS_QUILL, bare, 3)],
            throughTheClass: [await cost(atGeneration(g), bare, 1), await cost(atGeneration(g), bare, 2), await cost(atGeneration(g), bare, 3)],
            aFormThatIsATag: [await cost(AS_QUILL, named, 1), await cost(atGeneration(g), named, 1)],
        };
        t.diagnostic(`statements of the graph: ${JSON.stringify(costs)}`);
        assert.deepEqual(costs, { alone: [2, 2, 2], throughTheClass: [2, 2, 2], aFormThatIsATag: [2, 2] });
        // The rows the costs are of: the class's three steps, and the class's form, read beside its traversal.
        const reached = await answered<GraphReply>(graph(s.db, atGeneration(g), { start: bare, depth: 3 }));
        assert.deepEqual([reached.hops.map((h) => h.records), reached.entities_reached, reached.no_relation], [[1, 1, 1], 3, undefined]);
        const ofForm = await answered<GraphReply>(graph(s.db, atGeneration(g), { start: named }));
        assert.deepEqual([ofForm.written_as_one_with, ofForm.hops[0]!.records, ofForm.no_relation !== undefined], [[{ tag: form, records: 1, read_here: 0 }], 0, true]);
    } finally {
        await deleteDocument(documentId(0xc0));
    }
});

/** A node of a statement's plan as it ran, with how many times it ran: a node never run ran none. */
type Ran = { readonly 'Node Type'?: string; readonly 'CTE Name'?: string; readonly 'Relation Name'?: string; readonly 'Actual Loops'?: number; readonly Plans?: readonly Ran[] };
const ranNodes = (node: Ran): Ran[] => [node, ...(node.Plans ?? []).flatMap(ranNodes)];
async function ranPlanOf(statement: { readonly sql: string; readonly params: readonly unknown[] }): Promise<Ran> {
    const [row] = await s.sql.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, SUMMARY OFF, FORMAT JSON) ${statement.sql}`, [...statement.params] as never[]);
    return (row!['QUERY PLAN'] as Array<{ Plan: Ran }>)[0]!.Plan;
}

// @lesson -- red with the second step of a person's names read in a statement of its own (tools.ts, candidatesOf), or read whatever the
// first found (storeReads.ts, readNamePairs, its gate on her keys): a person with no key of hers would read every passage of the Spaces.
test('@lesson a person\'s names and those that share her keys are read in one statement; where she has no key, its second step reads no passage', async () => {
    const [nameless, linked] = [PERSON(730), PERSON(731)];
    const g = await publishedClasses([[linked, JOHN_SMITH]]);
    for (const [what, read, asked, keyed] of [['her own names', AS_QUILL, JOHN_SMITH, true], ['no name of hers', AS_QUILL, nameless, false],
        ['her class\'s names, none of her own', atGeneration(g), linked, true]] as const) {
        const sent = await sentAllBy(s, (db) => entity(db, read, { tag: asked, list: 'candidates' }));
        assert.equal(sent.length, 1, `${what}: one statement`);
        // The second step is the branch of the steps' union after the first's, which reads `named`: where it found no key, it reads no passage.
        const union = ranNodes(await ranPlanOf(sent[0]!)).find((n) => n['Node Type'] === 'Append' && ranNodes(n.Plans![0]!).some((m) => m['CTE Name'] === 'named'))!;
        const branch = ranNodes(union.Plans![1]!);
        const reads = branch.filter((n) => n['Relation Name'] === 'passages').map((n) => n['Actual Loops'] ?? 0);
        assert.ok(reads.length > 0 && (keyed ? reads.some((loops) => loops > 0) : reads.every((loops) => loops === 0)), `${what}: ${JSON.stringify(reads)}`);
    }
});

// @lesson -- red with another of a person's class read in the second step of her names under a key not of her own (storeReads.ts,
// pairsOfKeys): each passage of that other's names read twice, which a class of many such passages pays in pages.
test('@lesson the second step of a person\'s names reads another of her class only under a key of her own: each passage of her class\'s names once', async () => {
    const [bare, named, sharer] = [PERSON(750), PERSON(751), PERSON(752)];
    const key = lookupKey('quillon');
    await writeDocument({ id: documentId(42), owner: WREN, published: true, records: [], passages: [
        ...Array.from({ length: 250 }, (_, i) => ({ page: i + 1, text: `${named} wrote the entry.`, lookup: [{ key, anchor: named, component: 'surname' as const }] })),
        { page: 251, text: `${sharer} read the entry.`, lookup: [{ key, anchor: sharer, component: 'surname' as const }] }] });
    const g = await publishedClasses([[bare, named]]);
    const pairs = async (read: StoreRead, tag: string) => (await readNamePairs(s.db, { ...read, tag, take: { rows: 1000 } })).rows
        .map((r) => [r.step, (r.pairs ?? []).map((p) => p.anchor)] as const);
    const ofClass = await pairs(atGeneration(g), bare);
    assert.deepEqual([ofClass.filter(([step]) => step === 1).length, ofClass.filter(([step]) => step === 2)], [250, [[2, [sharer]]]], 'her class\'s names once, the other person under their key');
    // What a reply names: the other person, a candidate; at the cost of the class's other identity's names asked alone, the same rows.
    assert.deepEqual((await answered<Reply>(entity(s.db, atGeneration(g), { tag: bare, list: 'candidates' }))).candidates, [{ tag: sharer, shares: 'surname', sign: 'likely the same entity' }]);
    const [alone, through] = [await sentAllBy(s, (db) => entity(db, AS_QUILL, { tag: named, list: 'candidates' })),
        await sentAllBy(s, (db) => entity(db, atGeneration(g), { tag: bare, list: 'candidates' }))];
    assert.equal(through.length, alone.length, 'her class\'s names cost what they cost asked alone');
});

// @lesson -- red with the forms a step on reached through a pair the rule does not read (storeReads.ts, readWrittenAsOne, `sides`).
test('@lesson the forms a step on are reached through a pair the reader may read: a pair of a document she may not read leads her to none', async () => {
    const [hidden, near] = [ORG(720), ORG(721)];
    await writeDocument({ id: documentId(40), owner: WREN, published: false, records: [], passages: [{ page: 1, text: `${hidden} and ${near}.` }], forms: [[hidden, near]] });
    await writeDocument({ id: documentId(41), owner: WREN, published: true, records: [], passages: [{ page: 1, text: `${near} again.` }], forms: [[near, 'NR']] });
    const pairs = async (read: StoreRead) => (await readWrittenAsOne(s.db, { ...read, forms: [hidden], take: { rows: 100 } })).rows.map((r) => [r.longForm, r.shortForm]);
    assert.deepEqual(await pairs(AS_QUILL), [], 'none: the pair that leads to them is of a document she may not read');
    assert.deepEqual(await pairs({ ...AS_QUILL, reader: subject(WREN) }), [[hidden, near], [near, 'NR']], 'the control: its writer reads both, a step on');
});

// @lesson -- red with a reply's fragments told of what it read and left out, or untold of what it shows (tools.ts, ToolOptions.onShown and
// pageOf's `shown`): a page cut by its characters, the nearest records that fit, a role, a form written as one, a table's first line or a
// type a refusal names, each told otherwise than shown; or with one told by where it is written and not by who wrote it (written.ts, Fragment) -- which a
// chat's turn reads to say whether its model was shown an agent's text.
test('@lesson each tool tells the writer of every fragment its reply shows -- a row whole or in parts, a role, a form written as one, a table\'s first line, a type a refusal names -- once the reply is written, and of none it leaves out', async () => {
    const told = async <R>(run: (options: ToolOptions) => Promise<unknown>) => {
        const fragments: Fragment[] = [];
        const reply = await answeredOrRefused<R>(run({ forModel: true, onShown: (some) => { fragments.push(...some); } }));
        // Who wrote what it shows, each writer once; and how many fragments it tells.
        return { reply, writers: [...new Set(fragments.map(writerIn).map((w) => JSON.stringify([w.ownerKind, w.ownerId, w.speaker])))].sort().map((w) => JSON.parse(w) as unknown), many: fragments.length };
    };
    const [AGENT_OF_QUILL, WREN_HERSELF] = [['subject', QUILL, 'agent'], ['subject', WREN, 'person']];
    const [steward, guest] = [ORG(33), PERSON(34)];
    // A document her agent wrote: a passage that names the steward, the word its documents write as one with it, its record and a type it created.
    await writeDocument({ id: documentId(60), owner: QUILL, published: true, passages: [{ page: 1, text: `${steward} keeps the quill.` }], forms: [[steward, 'Quillmark']],
        records: [{ type: 'event', statement: `${steward} kept the quill for ${guest}.`, fields: { name: 'the keeping' }, participants: [[steward, 'steward'], [guest, 'guest']] }] });
    await s.sql`UPDATE core.documents SET speaker = 'agent' WHERE project_id = ${PROJECT} AND document_id = ${documentId(60)}`;
    await s.db.insert(recordTypes).values({ ...BASE_VOCABULARY.find((t) => t.typeName === 'event')!, projectId: PROJECT, typeName: 'quill_event', origin: 'auto', standard: null,
        createdByKind: 'subject', createdBy: QUILL, createdByDocument: documentId(60), createdByClass: 'person_agent' });
    const summary = await told<EntityReply>((options) => entity(s.db, AS_QUILL, { tag: steward }, options));
    assert.deepEqual([summary.reply.roles.map((r) => r.role), summary.reply.written_as_one_with], [['steward'], [{ word: 'Quillmark' }]], 'the control: its role and its word shown');
    assert.deepEqual([summary.writers, summary.many], [[AGENT_OF_QUILL], 4], 'a summary: the role by a record of it and its writer, the word by its page and its writer');
    const path = await told<GraphReply>((options) => graph(s.db, AS_QUILL, { start: steward }, options));
    assert.equal(path.reply.hops[0]!.shown.length, 1);
    assert.deepEqual([path.writers, path.many], [[AGENT_OF_QUILL], 3], 'a graph: its edge\'s record, the word');
    for (const list of ['records', 'passages']) {
        const listed = await told((options) => entity(s.db, AS_QUILL, { tag: steward, list }, options));
        assert.deepEqual([listed.writers, listed.many], [[AGENT_OF_QUILL], 1], `an identity's ${list}`);
    }
    const page = await told<PageReply>((options) => readPage(s.db, AS_QUILL, { doc: D1, page: 2 }, options));
    assert.deepEqual([page.writers, page.many], [[WREN_HERSELF], page.reply.passages.length], 'a page: its document\'s writer, by each passage');
    const past = await told<PageReply>((options) => readPage(s.db, AS_QUILL, { doc: D1, page: 2, cursor: [99] }, options));
    assert.deepEqual([past.reply.passages, past.many], [[], 0], 'a page past its last passage shows none of it');
    const tagged = await told<EntityReply>((options) => entity(s.db, AS_QUILL, { tag: LONG }, options));
    assert.deepEqual([tagged.reply.written_as_one_with?.map((f) => ('tag' in f ? f.tag : f.word)), tagged.writers], [[SHORT], [WREN_HERSELF]],
        'a form that is a tag: by the page that writes the two as one');
    // A role that two write, one of them an agent: by one record of it, and by both.
    await writeDocument({ id: documentId(62), owner: WREN, published: true, passages: [{ page: 1, text: `${steward} once more.` }],
        records: [{ type: 'event', statement: `${steward} kept it again.`, fields: { name: 'the second keeping' }, participants: [[steward, 'steward']] }] });
    const both = await told<EntityReply>((options) => entity(s.db, AS_QUILL, { tag: steward }, options));
    assert.deepEqual([both.reply.roles, both.writers], [[{ role: 'steward', records: 2 }], [AGENT_OF_QUILL, WREN_HERSELF]], 'a role of two writers: both');
    const lines = await told<TableLinesReply>((options) => records(s.db, AS_QUILL, { type: 'table_line', where: { cell: { value: [AMOUNT(2), AMOUNT(3), AMOUNT(6)] } } }, options));
    assert.deepEqual([lines.reply.rows.length, lines.reply.their_first_lines?.length], [3, 1], 'the control: three lines, the first line of a table of no such column');
    assert.equal(lines.many, 2 * 3 + 1, 'table lines: each line and its table\'s first, then the first line');
    const wideTable = documentId(61);
    await writeDocument({ id: wideTable, owner: WREN, published: true, records: [],
        passages: [{ page: 1, table: { no: 1, lines: Array.from({ length: 50 }, (_, k) => [`Row ${k}`, `${'a told cell, '.repeat(20)}${k}`]) } }] });
    const cutLines = await told<TableLinesReply>((options) => records(s.db, AS_QUILL, { type: 'table_line', where: { doc: wideTable } }, options));
    assert.ok(!cutLines.reply.complete && cutLines.reply.rows.length < 50, 'the control: a page of lines cut by its characters');
    assert.equal(cutLines.many, 2 * cutLines.reply.rows.length, 'table lines: those shown alone');
    const longPage = documentId(63);
    await writeDocument({ id: longPage, owner: WREN, published: true, records: [], passages: Array.from({ length: 9 }, (_, k) => ({ page: 1, text: `${'a told page, '.repeat(200)}${k}` })) });
    const cutPage = await told<PageReply>((options) => readPage(s.db, AS_QUILL, { doc: longPage, page: 1 }, options));
    assert.ok(!cutPage.reply.complete && cutPage.reply.passages.length > 0 && cutPage.reply.passages.length < 9, 'the control: a page cut by its characters');
    assert.equal(cutPage.many, cutPage.reply.passages.length, 'a page: its passages shown alone');
    const roles = await told<RecordsReply>((options) => records(s.db, AS_QUILL, { type: 'agreement', where: { participant: supplier(3), role: 'suppliers' } }, options));
    assert.deepEqual([roles.reply.rows.length, roles.reply.roles_written?.map((r) => r.role), roles.writers], [0, ['supplier'], [WREN_HERSELF]], 'roles: their records\' writers');
    const refusedType = await told((options) => records(s.db, AS_QUILL, { type: 'mirela_vostok' }, options));
    assert.deepEqual([refusedType.writers, refusedType.many], [[AGENT_OF_QUILL], 1], 'a refusal naming the catalog\'s types: the writers that created them, the base vocabulary none');
    const refusedField = await told((options) => records(s.db, AS_QUILL, { type: 'quill_event', where: { field: { mirela: 'x' } } }, options));
    assert.deepEqual([refusedField.writers, refusedField.many], [[AGENT_OF_QUILL], 1], 'a refusal listing a type\'s fields: its creators');
    // Wide records: a page shows a few of them, the nearest records that fit too; a long one comes in parts, the first part told.
    const wide = await writeAlone(PROJECT, Array.from({ length: 9 }, (_, k) => ({
        type: 'finding', statement: 'A told finding.', fields: { topic: 'told', finding: `${'z'.repeat(2500)} ${k}` }, participants: [[PERSON(900 + k), 'claimant']],
    })));
    const [long] = await writeAlone(PROJECT, [longFinding('a told long finding', PERSON(0xa09))]);
    try {
        const cut = await told<RecordsReply>((options) => records(s.db, AS_QUILL, { type: 'finding', where: { field: { topic: 'told' } } }, options));
        assert.ok(cut.reply.rows.length > 0 && cut.reply.rows.length < 9 && !cut.reply.complete, `the control: a page cut at ${cut.reply.rows.length}`);
        // Each unit by its one record, and by the statement that says its words.
        assert.equal(cut.many, 2 * cut.reply.rows.length, 'records: the rows shown alone');
        const parted = await told<RecordsReply>((options) => records(s.db, AS_QUILL, { type: 'finding', where: { field: { topic: 'a told long finding' } } }, options));
        assert.deepEqual([parted.reply.rows.length, parted.reply.part?.from, parted.writers], [0, 0, [['subject', WREN, 'agent']]], 'a row\'s first part: its writer');
        const nearest = await told<RecordSearchReply>((options) => recordSearch(s.db, AS_QUILL, { vector: vectorOf('A told finding.'), embeddingModel: EMBEDDING_SPACE_STAMP }, options));
        assert.ok((nearest.reply.not_shown ?? 0) > 0, 'the control: some left out');
        assert.equal(nearest.many, nearest.reply.records.length, 'the nearest records: those shown alone');
    } finally {
        await deleteRecords([...wide, long!]);
    }
});

// @lesson -- red with who wrote a role and where worked out for a client's read, which is told of neither (tools.ts, saidFor; storeReads.ts, readRoles).
test('@lesson a role\'s writers and where one writes it are asked of the store for a reply that tells them, and for no client\'s: the same roles either way', async () => {
    const read = { ...AS_QUILL, participant: TWO_ROLES };
    const [told, untold] = [await readRoles(s.db, { ...read, saidIn: true }), await readRoles(s.db, read)];
    assert.ok(told.roles.length > 1 && told.roles.every((r) => r.writers.length > 0 && r.saidIn !== null), 'the control: asked, each role with both');
    assert.deepEqual(untold, { ...told, roles: told.roles.map((r) => ({ ...r, writers: [], saidIn: null })) });
    const calls: ReadonlyArray<readonly [what: string, call: (db: Executor, options: ToolOptions) => Promise<unknown>]> = [['an identity\'s summary', (db, o) => entity(db, AS_QUILL, { tag: TWO_ROLES }, o)],
        ['the roles its records write, where none has the one asked', (db, o) => records(db, AS_QUILL, { type: 'event', where: { participant: TWO_ROLES, role: 'nobody at all' } }, o)]];
    for (const [what, call] of calls) {
        /** The statements that read the roles, those that ask who wrote them, and those that ask where. */
        const asks = async (options: ToolOptions) => {
            const sent = (await sentAllBy(s, async (db) => assert.ok(!('error' in (await call(db, options) as object)), what))).map(({ sql }) => sql).filter((sql) => sql.includes('pg_catalog.min("core"."record_participants"."role")'));
            return [sent.length, sent.filter((sql) => sql.includes('jsonb_agg(DISTINCT')).length, sent.filter((sql) => sql.includes('min(ARRAY[')).length];
        };
        assert.deepEqual([await asks({}), await asks({ forModel: true, onShown: () => {} })], [[1, 0, 0], [1, 1, 1]], what);
    }
});

/** The texts a reply holds, however deep, but what it names beside a count alone: where an identity stands (`places`), the tables no record holds the lines of. */
const textsOf = (value: unknown): string[] => (typeof value === 'string' ? [value] : value === null || typeof value !== 'object' ? []
    : Object.entries(value).flatMap(([key, one]) => (key === 'places' || key === 'table_lines_no_record_holds' ? [] : textsOf(one))));
/** Each three words running of a text. */
const threes = (text: string): string[] => { const words = text.split(/\s+/u); return words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`); };

/**
 * A model's reply held to what it is told of (ToolOptions.onShown), over the project's whole memory: `told`, each document told, at its version and in a write its passages, its brief or its
 * records were masked in; `shown`, those it shows, named by their id or a record's, or of `mine` and known by a word of their own (`mine`, by document); and `untold`, what it is told of no
 * document that says it: three words running of a document's, a version its reads are said to have seen (onVersions).
 */
async function shownAndTold(mine: ReadonlyMap<string, readonly string[]>, run: (options: ToolOptions) => Promise<unknown>) {
    const told = new Map<string, Set<string | null>>();
    const seen = new Set<string>();
    const reply = await run({ forModel: true, onVersions: (versions) => { for (const [document] of versions) seen.add(document); }, onShown: (fragments) => {
        for (const [document, version, write] of placesIn(fragments)) {
            assert.equal(version, 1, 'at the version read');
            told.set(document, (told.get(document) ?? new Set()).add(write));
        }
    } });
    assert.deepEqual(reply, await run({ forModel: true }), 'its reply the same, told or not');
    const writes = new Map<string, Set<string>>();
    const recordsOf = new Map<string, string>();
    const saying = new Map<string, Set<string>>();
    for (const row of await s.sql<Array<{ id: string; ns: string | null; record: string | null; words: unknown }>>`SELECT document_id AS id, tier3_ns AS ns, NULL AS record, pg_catalog.to_jsonb(text) AS words
            FROM core.passages WHERE project_id = ${PROJECT}
        UNION ALL SELECT document_id, tier3_ns, memory_id, pg_catalog.jsonb_build_array(content, extracted_fields) FROM core.memories WHERE project_id = ${PROJECT} AND document_id IS NOT NULL
        UNION ALL SELECT document_id, brief_ns, NULL, 'null' FROM core.documents WHERE project_id = ${PROJECT}`) {
        if (row.ns !== null) writes.set(row.id, (writes.get(row.id) ?? new Set()).add(row.ns));
        if (row.record !== null) recordsOf.set(row.record, row.id);
        for (const text of textsOf(row.words)) for (const three of threes(text)) saying.set(three, (saying.get(three) ?? new Set()).add(row.id));
    }
    for (const [document, by] of told) for (const write of by) assert.ok(write !== null && writes.get(document)?.has(write) === true, `${document} told in a write of its own, not ${String(write)}`);
    const [text, texts] = [JSON.stringify(reply), textsOf(reply)];
    const named = texts.flatMap((one) => [...one.match(/doc_[0-9a-f]{32}/gu) ?? [], ...(recordsOf.has(one) ? [recordsOf.get(one)!] : [])]);
    const untold = [...[...seen].filter((id) => !told.has(id)), ...texts.flatMap(threes).filter((three) => saying.has(three) && ![...saying.get(three)!].some((id) => told.has(id)))];
    const known = [...mine].flatMap(([document, words]) => (words.some((word) => text.includes(word)) ? [document] : [])).sort();
    return { reply, text, untold: [...new Set(untold)], known, shown: [...new Set([...known, ...named])].sort(), told: [...told.keys()].sort(),
        writes: (document: string) => [...told.get(document) ?? []].sort() };
}

// @lesson -- red with a reply that shows a document's words and tells nothing of it (tools.ts, each tool's `onShown`), a form, a role, a candidate, a table's
// first line or an identity a graph was cut at among them: an answer that gives them outlives the document; or with a reply told of a document it read and
// shows nothing of -- a row past its room, a form past those it lists, a line of a table left out --: an answer that goes with words it was never shown.
test('@lesson a model\'s reply is told of each document whose words it shows, by the version and the write they come from, whichever tool shows them -- a passage, a record, a role, a form written as one and a step on, a candidate, a table\'s line and its first, a record a graph is cut after --, and of no other', async () => {
    const [START, NEAR_IT, HER, SHARES, FIRST_NAME, OF_MANY, NAMESAKE] = [ORG(0x700), ORG(0x701), PERSON(0x702), PERSON(0x703), PERSON(0x704), ORG(0x705), PERSON(0x706)];
    const [TWIN, ASKED, THIRD, FIRST_OF_TWIN] = [PERSON(0x750), PERSON(0x751), PERSON(0x752), PERSON(0x753)];
    const id = (n: number) => documentId(0x700 + n);
    const surname = lookupKey('okkerby');
    const [wendeline, isolde] = [lookupKey('wendeline'), lookupKey('isolde')];
    const name = (anchor: string, first: string) => [{ key: surname, anchor, component: 'surname' as const }, { key: first, anchor, component: 'first' as const }];
    const doc = (n: number, words: readonly string[], spec: Partial<DocumentSpec>): [DocumentSpec, readonly string[]] =>
        [{ id: id(n), owner: WREN, published: true, passages: [{ page: 1, text: 'Nothing of note.' }], records: [], ...spec }, words];
    const keeping = (word: string, role: string, more: Partial<RecordSpec> = {}): RecordSpec => ({ type: 'finding', statement: `The ${word} keeping.`, fields: { topic: 'the keeping', finding: `${word} it is` }, participants: [[START, role]], ...more });
    const docs = [
        doc(1, ['vermilion', 'sluice warden'], { passages: [{ page: 1, text: `${START} painted the winch vermilion.` }], records: [keeping('vermilion', 'sluice warden')] }),
        doc(2, ['VRML'], { passages: [{ page: 1, text: `${START} (VRML).` }], forms: [[START, 'VRML']] }),
        // The same two written as one again: the first page that writes them says it for a reply.
        doc(14, [], { passages: [{ page: 1, text: `${START} (VRML).` }], forms: [[START, 'VRML']] }),
        // Written as one on the page's second passage, the first naming the two apart; and with a space no line breaks at between a name and its short form.
        doc(3, [NEAR_IT], { passages: [{ page: 1, text: `${START} and ${NEAR_IT} again.` }, { page: 1, text: `${START} (${NEAR_IT}).` }], forms: [[START, NEAR_IT]] }),
        doc(4, ['NRML'], { passages: [{ page: 1, text: `${NEAR_IT}\u00a0( NRML ).` }], forms: [[NEAR_IT, 'NRML']] }),
        doc(5, ['Lampkeeper'], { passages: [{ page: 1, table: { no: 1, lines: [['Berth', 'Lampkeeper'], ['first', 'the elder']] } }] }),
        // A table of two passages, its first line on the one, the rest on the other.
        doc(6, ['Tollward', 'ketch'], { passages: [{ page: 1, table: { no: 1, lines: [['Tollward', 'Toll'], ['barge', '17'], ['ketch', '23']] } }, { page: 1, text: 'barge | 17\nketch | 23' }] }),
        doc(7, [HER, 'wended'], { passages: [{ page: 1, text: `${HER} wended.`, lookup: name(HER, wendeline) }] }),
        doc(8, [SHARES], { passages: [{ page: 1, text: `${SHARES} waited.`, lookup: name(SHARES, isolde) }] }),
        doc(9, [FIRST_NAME], { passages: [{ page: 1, text: `${FIRST_NAME} waited.`, lookup: [{ key: wendeline, anchor: FIRST_NAME, component: 'first' }] }] }),
        // Words no reply below shows: another role's, a form past a step on, a person who shares no word.
        doc(10, ['cerulean'], { passages: [{ page: 1, text: 'The winch is cerulean no more.' }] }),
        // Two passages of more than half a reply each, and a record of more than a reply.
        doc(11, ['ochre'], { passages: [{ page: 1, text: `${START} ${'ochre and '.repeat(700)}` }] }),
        doc(12, ['umber'], { passages: [{ page: 1, text: `${START} ${'umber and '.repeat(700)}` }] }),
        // More words written as one with a house than a reply lists, more persons of a surname, and more who share a first name.
        ...Array.from({ length: 9 }, (_, k) => { const word = `FRM${String.fromCharCode(65 + k)}`; return doc(0x20 + k, [word], { passages: [{ page: 1, text: `${OF_MANY} (${word}).` }], forms: [[OF_MANY, word]] }); }),
        // A word a step on, through a name the list has no room for: the page that writes the two names as one leads to it.
        doc(0x2a, ['AAAB'], { passages: [{ page: 1, text: `${OF_MANY} (${ORG(0x707)}).` }], forms: [[OF_MANY, ORG(0x707)]] }),
        doc(0x2b, ['AAAB'], { passages: [{ page: 1, text: `${ORG(0x707)} (AAAB).` }], forms: [[ORG(0x707), 'AAAB']] }),
        doc(0x30, [NAMESAKE, 'fernsby'], { passages: [{ page: 1, text: `${NAMESAKE} stood by, of the fernsby.`, lookup: [{ key: lookupKey('fernsby'), anchor: NAMESAKE, component: 'surname' }, { key: lookupKey('leocadia'), anchor: NAMESAKE, component: 'first' }] }] }),
        ...Array.from({ length: 9 }, (_, k) => doc(0x31 + k, [PERSON(0x730 + k)], { passages: [{ page: 1, text: `${PERSON(0x730 + k)} stood by.`, lookup: [{ key: lookupKey('fernsby'), anchor: PERSON(0x730 + k), component: 'surname' }] }] })),
        ...Array.from({ length: 5 }, (_, k) => doc(0x41 + k, [PERSON(0x740 + k)], { passages: [{ page: 1, text: `${PERSON(0x740 + k)} stood by.`, lookup: [{ key: lookupKey('leocadia'), anchor: PERSON(0x740 + k), component: 'first' }] }] })),
        // Two persons of one class, the page of the one asked after her twin's, a third who shares their surname, and a fourth who shares a first name with the twin alone.
        ...[TWIN, ASKED, THIRD, FIRST_OF_TWIN].map((person, k) => doc(0x50 + k, [person], { passages: [{ page: 1, text: `${person} stood by.`, lookup: [
            ...(person === FIRST_OF_TWIN ? [] : [{ key: lookupKey('thorncote'), anchor: person, component: 'surname' as const }]),
            ...(person === FIRST_OF_TWIN || person === TWIN ? [{ key: lookupKey('briallen'), anchor: person, component: 'first' as const }] : [])] }] })),
        doc(13, ['a sienna', 'night warden'], { records: [keeping('a sienna', 'night warden', { fields: { topic: 'the long keeping', finding: 'a sienna hue, '.repeat(1_000) } })] }),
    ];
    for (const [spec] of docs) await writeDocument(spec);
    await s.sql`UPDATE core.table_lines SET ordinal = 2 WHERE project_id = ${PROJECT} AND document_id = ${id(6)} AND line_no > 1`;
    // Each passage in a write of its own, as its page's.
    for (const row of await s.sql<Array<{ document_id: string; ordinal: number }>>`SELECT document_id, ordinal FROM core.passages WHERE project_id = ${PROJECT} AND document_id = ANY(${docs.map(([spec]) => spec.id)})`) {
        const ns = createHash('sha256').update(`${row.document_id}/${row.ordinal}`).digest('hex').slice(0, 16);
        await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: PROJECT, ns, owner_kind: 'family', cluster_id: SPACE, memory_id: row.document_id.slice(4), masked_by: 'TEST' })}`;
        await s.sql`UPDATE core.passages SET tier3_ns = ${ns} WHERE project_id = ${PROJECT} AND document_id = ${row.document_id} AND ordinal = ${row.ordinal}`;
    }
    const twins = atGeneration(await publishedClasses([[TWIN, ASKED]]));
    const mine = new Map(docs.map(([spec, words]) => [spec.id, words]));
    const run = (call: (options: ToolOptions) => Promise<unknown>) => shownAndTold(mine, call);
    const vector = vectorOf('The vermilion keeping.');
    const cases: ReadonlyArray<readonly [name: string, call: (options: ToolOptions) => Promise<unknown>, shown: readonly number[]]> = [
        ['an identity\'s summary: its roles, its forms and a step on', (o) => entity(s.db, AS_QUILL, { tag: START }, o), [1, 2, 3, 4, 13]],
        ['a person\'s summary: who shares a word of her name, and hers', (o) => entity(s.db, AS_QUILL, { tag: HER }, o), [7, 8, 9]],
        ['the same of a class: another of it by the words of the one asked, any other by the first of the class', (o) => entity(s.db, twins, { tag: ASKED }, o), [0x50, 0x51, 0x52, 0x53]],
        ['the list of who does', (o) => entity(s.db, AS_QUILL, { tag: HER, list: 'candidates' }, o), [7, 8, 9]],
        ['the forms a summary lists, of more', (o) => entity(s.db, AS_QUILL, { tag: OF_MANY }, o), [0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x2a, 0x2b]],
        ['the forms a graph lists, of more', (o) => graph(s.db, AS_QUILL, { start: OF_MANY }, o), [0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x2a, 0x2b]],
        ['those a summary lists who share a surname, and a first name, of more', (o) => entity(s.db, AS_QUILL, { tag: NAMESAKE }, o), [0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x41, 0x42, 0x43, 0x44]],
        ['an identity\'s passages, those that fit', (o) => entity(s.db, AS_QUILL, { tag: START, list: 'passages' }, o), [1, 2, 3, 11]],
        ['an identity\'s records', (o) => entity(s.db, AS_QUILL, { tag: START, list: 'records' }, o), [1, 13]],
        ['a graph: its edges and the forms', (o) => graph(s.db, AS_QUILL, { start: START }, o), [1, 2, 3, 4, 13]],
        ['a type\'s units, and the roles its records write', (o) => records(s.db, AS_QUILL, { type: 'finding', where: { participant: START, role: 'SLUICE warden' } }, o), [1, 13]],
        ['a unit no reply holds, its first part', (o) => records(s.db, AS_QUILL, { type: 'finding', where: { field: { topic: 'the long keeping' } } }, o), [13]],
        ['table lines, and the first line of a table that names no such column', (o) => records(s.db, AS_QUILL, { type: 'table_line', where: { doc: [id(5), id(6)], cell: { toll: '23' } } }, o), [5, 6]],
        ['table lines of a table, another\'s left out', (o) => records(s.db, AS_QUILL, { type: 'table_line', where: { doc: [id(5), id(6)], contains: 'ketch' } }, o), [6]],
        ['a page', (o) => readPage(s.db, AS_QUILL, { doc: id(1), page: 1 }, o), [1]],
        ['a page of a table', (o) => readPage(s.db, AS_QUILL, { doc: id(6), page: 1 }, o), [6]],
        ['the nearest records, but one no reply holds', (o) => recordSearch(s.db, AS_QUILL, { vector, embeddingModel: EMBEDDING_SPACE_STAMP }, o), [1]],
    ];
    const passageWrite = (n: number, ordinal: number) => createHash('sha256').update(`${id(n)}/${ordinal}`).digest('hex').slice(0, 16);
    const written = (of: string) => cases.find(([what]) => what === of)![1];
    assert.deepEqual((await run(written('an identity\'s summary: its roles, its forms and a step on'))).writes(id(3)), [passageWrite(3, 2)], 'a form by the passage that writes the two as one, not by one that names both');
    assert.deepEqual((await run(written('table lines of a table, another\'s left out'))).writes(id(6)), [passageWrite(6, 1), passageWrite(6, 2)].sort(), 'a line by its passage, and its table\'s first by its own');
    for (const [what, call, expected] of cases) {
        const { known, shown, told, untold, text } = await run(call);
        assert.deepEqual(known, expected.map(id), `the control: ${what}: ${text.slice(0, 1500)}`);
        // A person's candidates rest on her own passages too, which hold the word they share: named by her tag alone.
        assert.deepEqual([told, untold], [shown, []], what);
    }
    // A graph cut at an identity names the record it is cut after, one of those it kept, though it has no room to show it; and nothing of the one past it.
    const MANY = ORG(0x720);
    const many = await writeAlone(PROJECT, Array.from({ length: GRAPH_CAP + 1 }, (_, k) => ({ type: 'event', statement: `Call ${k}, ${'at low water, '.repeat(40)}`, fields: { name: `call ${k}` }, participants: [[MANY, 'caller']] })));
    try {
        const documentsOf = new Map((await s.sql<Array<{ record: string; document: string }>>`SELECT memory_id AS record, document_id AS document FROM core.memories WHERE project_id = ${PROJECT}
            AND memory_id = ANY(${many})`).map((r) => [r.record, r.document]));
        const told = new Set<string>();
        const reply = await answered<GraphReply>(graph(s.db, AS_QUILL, { start: MANY }, { forModel: true, onShown: (fragments) => { for (const [document] of placesIn(fragments)) told.add(document); } }));
        const edges = reply.hops[0]!.shown.map((edge) => edge.record[1]);
        const after = reply.cut_at![0]!.after[1];
        assert.ok(edges.length > 0 && !edges.includes(after), `the control: ${edges.length} records shown, the one it is cut after none of them`);
        assert.deepEqual([...told].sort(), [...edges, after].map((record) => documentsOf.get(record)!).sort(), 'the records shown and the one it is cut after');
    } finally {
        await deleteRecords(many);
    }
});

/** A tool's reply, a refusal among them, as its tool types it. */
const answeredOrRefused = async <R>(reply: Promise<unknown>): Promise<R> => (await reply) as R;
