// The computation's tool (private.ts) on stores written as the stages write them, with a double of the masker's compute
// (testing/computeDouble.ts): every key read or refused by its name before any row or value; public numbers answered in clear, the
// masker never called; the lines of tables as rows against an invented register in two editions; the writes the masker is handed,
// under the read rule and in the read's Spaces; the masker's call, its answer into the ledger and the reply its handle, kind and size;
// the masker's refusal, its absence or an answer of another size thrown, never a reply; the writes a call names and its body held to
// public counts, past them refused before a write is read or the masker called; and two worlds of other values under the same tags
// answered byte for byte alike, the instrument's controls seeing a channel that carries a selection. And the agent's reads through its
// own tools, each set the conditions its tool handed the store. Every value is invented. Needs a server.

import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spacePublicationOf, type MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import {
    MAX_COMPUTE_WRITES, ROW_ID_MOST_UNITS, ROW_LABEL_MOST_UNITS, type AgentToolName, type CompletionStep, type PlanComputeRequest, type SealedResult, type WireWrap,
} from '../../../../packages/masker-wire/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { DICTIONARY_BLOB_MAX_BYTES } from '../schema/masking-registry.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { LINES_AS_ROWS_MOST, readLinesAsRows, type StoreRead } from '../repositories/storeReads.ts';
import { createScratchDatabase, type ScratchDatabase } from '../repositories/testing/scratchDatabase.ts';
import { sentAllBy, sentBy } from '../repositories/testing/vectorPlans.ts';
import { IDENTITY_TAG_ANYWHERE } from '../schema/columns.ts';
import { recordTypes } from '../schema/index.ts';
import { entity, todayOf, type ReadSet } from '../search/tools.ts';
import { placesIn, writerIn, type Writer } from '../search/written.ts';
import { runAgent, type AgentAnswer, type AgentInput } from './agent.ts';
import type { PlanDeps, PrivateDeps, ResultLedger } from './contract.ts';
import type { Complete } from './direct.ts';
import { COMPUTE_MOST, planTool, privateTool } from './private.ts';
import { setKeyOf } from './reads.ts';
import { summariesOf } from './serve.ts';
import { computeDouble, openedByTheDouble, type ComputeDouble } from './testing/computeDouble.ts';
import { chosenReplies, firstDifference, repliesOf, type Tool } from './testing/interference.ts';
import { agentTools, type SearchVectors } from './tools.ts';

let s: ScratchDatabase;
const PROJECT = 'prj-private';
const SPACE = 'space-private';
const ELSEWHERE = 'space-elsewhere';
const WREN = 'wren';
const FERN = 'fern';
const QUILL = 'quill';
const subject = (id: string): MemoryReader => ({ kind: 'subject', subject: id });
/** The vectors the agent's tools are handed in a project's lessons, none asked: a search would fail. */
const vectorsOf = (projectId: string): SearchVectors => ({
    embed: async () => { throw new Error('no vector is asked'); }, embeddingModel: 'TEST-embedding', project: { id: projectId, incarnation: '00112233-4455-6677-8899-aabbccddeeff' },
    registryGeneration: 0,
});
/** The member who reads: every row published to the Space, none of another writer's own, none of another Space. */
const AS_QUILL: StoreRead = { reader: subject(QUILL), scope: { projectId: PROJECT, clusterIds: [SPACE] } };

const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
const documentId = (n: number) => `doc_${hex(n, 32)}`;
const namespace = (n: number) => `ab${hex(n, 14)}`;
const AMOUNT = (ns: string, k: number) => `[AMOUNT_${ns}_${k}]`;
const BUYER = `[ORGANIZATION_${hex(1, 16)}]`;
const RN = 'c0ffee00c0ffee00';
const handle = (n: number) => `[RESULT_${RN}_${n}]`;

/** The namespaces of the world: each page's write, the brief's, a record's, the question's, and the writes no reader here may read. */
const NS = {
    y2023: namespace(1), y2024: namespace(2), notes: namespace(3), brief: namespace(4), record: namespace(5), fern: namespace(6),
    elsewhere: namespace(7), cross: namespace(8), question: namespace(9),
};
/** The brief's write of the edition of 2024, which no call here names. */
const BRIEF_2024 = namespace(10);
const A23 = (k: number) => AMOUNT(NS.y2023, k);
const A24 = (k: number) => AMOUNT(NS.y2024, k);
const D = { y2023: documentId(1), y2024: documentId(2), notes: documentId(3), long: documentId(4), fern: documentId(5), elsewhere: documentId(6), cross: documentId(7) };

/** The register of 2023: its fifth line of another shape, its sixth of no value, its seventh a unit the edition of 2024 states again. */
const TABLE_2023 = [['Lot', 'Buyer', 'Value'], ['Lot 1', BUYER, A23(1)], ['Lot 2', BUYER, `(${A23(2)})`], ['Lot 3', BUYER, '1,250'], ['Lot 4', BUYER],
    ['Lot 5', BUYER, ''], ['Lot 8', BUYER, A23(3)]];
/** The edition of 2024, which names the value's column otherwise. */
const TABLE_2024 = [['Lot', 'Buyer', 'Amount'], ['Lot 8', BUYER, A24(1)], ['Lot 9', BUYER, 'n/a'], ['Lot 10', BUYER, `-${A24(2)}`]];
/** A table of no such column. */
const TABLE_NOTES = [['Item', 'Note'], ['Item A', 'see the annex']];
/** A table one line past what a computation reads, each value a plain 1. */
const TABLE_LONG = [['Line', 'Count'], ...Array.from({ length: COMPUTE_MOST + 1 }, (_, i) => [`line ${i + 2}`, '1'])];

/** The wraps of the Space: epochs 0 and 1 retired, 2 in service under two kids; and the other Space's. */
const KID = (c: string) => `${c.repeat(42)}A`;
const wrapRow = (space: string, purpose: 2 | 4, counter: number, kid: string) => ({ purpose, space, counter, kid, blob: Buffer.alloc(60, counter + purpose).toString('base64url') });
const WRAPS = [wrapRow(SPACE, 4, 0, KID('k')), wrapRow(SPACE, 4, 1, KID('k')), wrapRow(SPACE, 2, 2, KID('k')), wrapRow(SPACE, 2, 2, KID('m')), wrapRow(ELSEWHERE, 2, 0, KID('k'))];
const SEALING: WireWrap[] = WRAPS.filter((w) => w.space === SPACE && w.counter === 2) as WireWrap[];
/** A dictionary's piece of gbc/1's shape under an epoch: 65 bytes unless told, the version byte, the epoch in bytes 1 to 4, its number last. */
const piece = (epoch: number, n: number, bytes = 65) => { const b = Buffer.alloc(bytes); b[0] = 1; b.writeUInt32BE(epoch, 1); b[bytes - 1] = n; return b; };
/** Each namespace's write: its Space, its pieces' epochs. */
const WRITES: Record<string, { space: string; epochs: number[] }> = {
    [NS.y2023]: { space: SPACE, epochs: [0, 0] }, [NS.y2024]: { space: SPACE, epochs: [1] }, [NS.notes]: { space: SPACE, epochs: [1] },
    [NS.brief]: { space: SPACE, epochs: [1] }, [NS.record]: { space: SPACE, epochs: [1] }, [NS.fern]: { space: SPACE, epochs: [1] },
    [NS.elsewhere]: { space: ELSEWHERE, epochs: [0] }, [NS.cross]: { space: ELSEWHERE, epochs: [0] },
};
const family = (ns: string) => createHash('sha256').update(ns).digest('hex').slice(0, 32);

const TAGS = new RegExp(IDENTITY_TAG_ANYWHERE, 'g');
const tagsIn = (...texts: string[]) => [...new Set(texts.flatMap((t) => t.match(TAGS) ?? []))].sort();
const digest = 'c'.repeat(64);

type DocumentSpec = {
    readonly id: string; readonly owner: string; readonly space: string; readonly published: boolean; readonly period?: readonly [string, string, string]; readonly issued?: string;
    readonly briefNs?: string; readonly table: ReadonlyArray<readonly string[]>; readonly ns: string | null; readonly record?: { readonly ns: string; readonly id: string };
    /** A second table on the page, after the first. */
    readonly second?: ReadonlyArray<readonly string[]>;
};

/** A document at its third stage, as its stages write it: its receipt, then one transaction that moves its row and writes its rows. */
async function writeDocument(spec: DocumentSpec): Promise<void> {
    const fingerprint = createHash('sha256').update(spec.id).digest('hex');
    const publication = spec.published ? spacePublicationOf({ projectId: PROJECT, clusterId: spec.space, ownerId: spec.owner, memoryId: spec.id, sourceDigest: digest }) : null;
    await s.sql`INSERT INTO core.documents ${s.sql({ project_id: PROJECT, cluster_id: spec.space, document_id: spec.id, owner_kind: 'subject', owner_id: spec.owner,
        source_doc: `pdf_${spec.id.slice(-16)}`, received_version: 1 })}`;
    const text = spec.table.map((cells) => cells.join(' | ')).join('\n');
    await s.sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = received_ticket, speaker = 'person', source = 'document', source_fingerprint = ${fingerprint}, erasure_mark = ${[1, 3, 0]}, records_mark = 0,
                     coverage = ${tx.json({ 1: { lines: spec.table.length, numbered: 0, recorded: 0 } })}, space_publication = ${publication === null ? null : tx.json(publication)},
                     records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                     brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })},
                     brief = ${spec.period === undefined && spec.issued === undefined && spec.briefNs === undefined ? null : tx.json({ title: 'A register', kind: 'register' })},
                     brief_ns = ${spec.period === undefined && spec.issued === undefined && spec.briefNs === undefined ? null : spec.briefNs ?? BRIEF_2024},
                     document_period = ${spec.period === undefined ? null : `[${spec.period[0]},${spec.period[1]}]`}, document_period_label = ${spec.period?.[2] ?? null},
                     issued = ${spec.issued ?? null}
                 WHERE project_id = ${PROJECT} AND document_id = ${spec.id}`;
        await tx`INSERT INTO core.passages ${tx({ project_id: PROJECT, document_id: spec.id, version: 1, ordinal: 1, page: 1, text: text.slice(0, 20_000), is_table: true,
            tags: tagsIn(text), tier3_ns: spec.ns, space_key: createHash('md5').update(`${PROJECT}/${spec.space}`).digest('hex') })}`;
        await tx`INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                 SELECT ${PROJECT}, ${spec.id}, 1, l.n::int, 1, 1, ARRAY(SELECT pg_catalog.jsonb_array_elements_text(l.cells))
                 FROM pg_catalog.jsonb_array_elements(${tx.json(spec.table as never)}) WITH ORDINALITY AS l(cells, n)`;
        if (spec.second !== undefined) {
            await tx`INSERT INTO core.table_lines (project_id, document_id, table_no, line_no, page, ordinal, cells)
                     SELECT ${PROJECT}, ${spec.id}, 2, l.n::int, 1, 1, ARRAY(SELECT pg_catalog.jsonb_array_elements_text(l.cells))
                     FROM pg_catalog.jsonb_array_elements(${tx.json(spec.second as never)}) WITH ORDINALITY AS l(cells, n)`;
        }
        if (spec.record !== undefined) {
            await tx`INSERT INTO core.memories ${tx({
                project_id: PROJECT, cluster_id: spec.space, memory_id: spec.record.id, owner_kind: 'subject', owner_id: spec.owner, memory_type: 'agreement', type_version: 1,
                content: `Lot 1 was awarded for ${A23(1)}.`, extracted_fields: tx.json({ object: 'Lot 1' }), tags: [], entity_anchors: [], tier3_ns: spec.record.ns,
                space_publication: spec.published ? tx.json(spacePublicationOf({ projectId: PROJECT, clusterId: spec.space, ownerId: spec.owner, memoryId: spec.record.id, sourceDigest: digest })) : null,
                document_id: spec.id, document_version: 1, source_fingerprint: fingerprint, passage_ordinal: 1, erasure_mark: 0,
            })}`;
        }
    });
}

before(async () => {
    s = await createScratchDatabase();
    for (const user of [WREN, FERN, QUILL]) await s.sql`INSERT INTO core.users (subject) VALUES (${user})`;
    await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${WREN}, 'Private')`;
    for (const space of [SPACE, ELSEWHERE]) await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${space}, 'A Space')`;
    await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: PROJECT })));
    // Every write's namespace and its dictionary, the brief's of the edition of 2024 among them.
    const all = { ...WRITES, [BRIEF_2024]: { space: SPACE, epochs: [1] } };
    await s.sql.begin(async (tx) => {
        for (const [ns, write] of Object.entries(all)) {
            await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: PROJECT, ns, owner_kind: 'family', cluster_id: write.space, memory_id: family(ns), masked_by: 'TEST' })}`;
            for (const [i, epoch] of write.epochs.entries()) {
                await tx`INSERT INTO core.family_tier3_dictionaries ${tx({ project_id: PROJECT, ns, piece: i + 1, piece_count: write.epochs.length, cluster_id: write.space,
                    memory_id: family(ns), ciphertext: piece(epoch, i + 1) })}`;
            }
        }
        for (const w of WRAPS) {
            await tx`INSERT INTO core.enclave_wraps ${tx({ project_id: PROJECT, purpose: w.purpose, cluster_id: w.space, scope: w.space, counter: w.counter, key_id: w.kid,
                ciphertext: Buffer.from(w.blob, 'base64url') })}`;
        }
    });
    // The register's two editions, published to the Space; the record of the first names a write of its own, its brief another.
    await writeDocument({ id: D.y2023, owner: WREN, space: SPACE, published: true, period: ['2023-01-01', '2023-12-31', 'the year 2023'], issued: '2024-01-20', briefNs: NS.brief,
        table: TABLE_2023, ns: NS.y2023, record: { ns: NS.record, id: hex(0x5001, 32) } });
    await writeDocument({ id: D.y2024, owner: WREN, space: SPACE, published: true, period: ['2024-01-01', '2024-12-31', 'the year 2024'], issued: '2025-01-20', table: TABLE_2024, ns: NS.y2024 });
    await writeDocument({ id: D.notes, owner: WREN, space: SPACE, published: true, table: TABLE_NOTES, ns: NS.notes });
    await writeDocument({ id: D.long, owner: WREN, space: SPACE, published: true, table: TABLE_LONG, ns: null });
    // Another writer's own document, never published, and a document of another Space: neither the reader's.
    await writeDocument({ id: D.fern, owner: FERN, space: SPACE, published: false, table: [['Lot', 'Value'], ['Lot 1', AMOUNT(NS.fern, 1)]], ns: NS.fern });
    await writeDocument({ id: D.elsewhere, owner: WREN, space: ELSEWHERE, published: true, table: [['Lot', 'Value'], ['Lot 1', AMOUNT(NS.elsewhere, 1)]], ns: NS.elsewhere });
    // A document the reader reads whose page names a write of another Space: its dictionary is no Space's of the read.
    await writeDocument({ id: D.cross, owner: WREN, space: SPACE, published: true, table: [['Lot', 'Value'], ['Lot 1', AMOUNT(NS.cross, 1)]], ns: NS.cross });
});
after(async () => { await s?.drop(); });

/** A request's ledger, as the agent keeps one: the results by handle, the next one's number. */
function ledgerOf(): ResultLedger {
    const results = new Map<string, SealedResult>();
    return { results, writes: new Map(), documents: new Map(), lines: new Map(), next: () => results.size + 1 };
}

/** The database, every statement method it is asked for counted: a call that reads no row asks for none. */
function watched(): { db: PrivateDeps['db']; asked: () => number } {
    let asked = 0;
    const db = new Proxy(s.db, {
        get(target, key, receiver) {
            const value = Reflect.get(target, key, receiver) as unknown;
            if (typeof value === 'function' && ['select', 'selectDistinct', 'selectDistinctOn', 'with', 'execute', 'insert', 'update', 'delete'].includes(String(key))) asked += 1;
            return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
        },
    });
    return { db, asked: () => asked };
}

/** The day the lessons' lines are read on, past every period they cover; one inside the second edition's year, and one before it. */
const NOW = Date.parse('2027-06-01T12:00:00Z');
const DURING_2026 = Date.parse('2026-06-01T12:00:00Z');
const BEFORE_2026 = Date.parse('2025-06-01T12:00:00Z');
/** An instant's day in UTC, the form a request's day takes. */
const utcDay = (at: number) => new Date(at).toISOString().slice(0, 10);

function depsOf(masker: Pick<MaskerChannel, 'compute'>, over: Partial<PrivateDeps> = {}): PrivateDeps {
    return {
        db: s.db, read: AS_QUILL, day: utcDay(NOW), workspace: PROJECT, continuation: 'cap.header.body.tag', questionNamespace: NS.question,
        sealing: { currentEpoch: 2, epochKeys: SEALING }, masker, signal: new AbortController().signal, traceId: 'f'.repeat(32), budgetMs: () => 5_000.7, ...over,
    };
}

type Reply = Record<string, unknown>;
async function answered(reply: Promise<unknown>): Promise<Reply> {
    const got = (await reply) as Reply;
    assert.equal(got.error, undefined, `refused: ${String(got.error)}`);
    return got;
}
async function refusal(reply: Promise<unknown>): Promise<string> {
    const got = (await reply) as Reply;
    assert.equal(typeof got.error, 'string', `answered where a refusal was due: ${JSON.stringify(got).slice(0, 400)}`);
    assert.deepEqual(Object.keys(got), ['error']);
    return got.error as string;
}
const listed = (...rows: Array<[string, string, unknown]>) => rows.map(([id, label, value]) => ({ id, label, value }));

// ------------------------------------------------------------------------------------------------------------- the call's form

test('@lesson a key no operation reads is refused by its name: a key of the lines named as rows beside "rows" goes inside them; "of" is no key, wherever it is written', async () => {
    const masker = computeDouble(RN);
    // A rows result the request holds: a call that named it under "of" would be answered, were "of" read as its rows.
    const ledger = ledgerOf();
    ledger.results.set(handle(1), { handle: handle(1), kind: 'rows', of: 3, families: [], sealed: Buffer.from('{"rows":[]}').toString('base64url') });
    const tool = (call: unknown) => privateTool(depsOf(masker), ledger, call);
    assert.match(await refusal(tool({ op: 'sum', rows: { doc: D.y2023, value: 'Value' }, distinct: 'Lot' })), /^"distinct" is a key of the lines named as rows: it goes inside "rows"/);
    assert.match(await refusal(tool({ op: 'match', left: [], right: [], value: 'Value' })), /^"value" is a key of the lines named as rows: it goes inside "left" or "right"/);
    // "of", the size a reply says of a result, written where a call names rows, as the rows, in table lines as rows and in a listed row.
    for (const call of [{ op: 'count', of: handle(1) }, { op: 'count', rows: [], of: 3 }, { op: 'sum', rows: { doc: D.y2023, value: 'Value', of: 4 } },
        { op: 'max', rows: [{ id: 'a', label: 'A', value: '1', of: 1 }] }]) {
        assert.match(await refusal(tool(call)), /^"of" is no key of a call/, JSON.stringify(call));
    }
    assert.match(await refusal(tool({ op: 'sum', values: ['1'], rows: [] })), /^"sum" takes "values" or "rows", never both/);
    assert.match(await refusal(tool({ op: 'mean' })), /^"mean" takes "values", a list of operands, or "rows": one of them/);
    assert.match(await refusal(tool({ op: 'count', values: ['1'] })), /^unknown key "values": "count" takes "op", "rows"/);
    assert.match(await refusal(tool({ op: 'difference', values: ['1'], rows: [] })), /^unknown key "rows": "difference" takes "op", "values"/);
    assert.match(await refusal(tool({ op: 'filter', rows: [], cmp: 'gt' })), /^"filter" takes "op", "rows", "cmp", "threshold": "threshold" is missing/);
    assert.match(await refusal(tool({ op: 'median', values: ['1'] })), /^"op" takes one of "sum", "mean"/);
    assert.match(await refusal(tool({ op: 'sum', rows: { doc: D.y2023, value: 'Value', colum: 'x' } })), /^unknown key "colum" in the lines of "rows": a table's lines take "doc", /);
    assert.match(await refusal(tool({ op: 'sum', rows: [{ id: 'a', label: 'A', value: '1', note: 'x' }] })), /^unknown key "note" in a row of "rows": a row takes "id", "label", "value"/);
    assert.match(await refusal(tool({ op: 'sum', rows: [{ id: 'a', value: '1' }] })), /^a row of "rows" takes "id", "label", "value": "label" is missing/);
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with a refusal quoting the handle or the tag a call wrote (private.ts, resultOf and operandOf): a refusal names where it stands.
test('@lesson an operand is an amount\'s tag (a "-" before it), a plain number or a number\'s handle the ledger holds; an address\'s or a date\'s tag is read by no operation; each refused by where it stands, never as written', async () => {
    const masker = computeDouble(RN);
    const ledger = ledgerOf();
    ledger.results.set(handle(1), { handle: handle(1), kind: 'rows', of: 3, families: [], sealed: 'AA' });
    ledger.results.set(handle(2), { handle: handle(2), kind: 'boolean', of: 2, families: [], sealed: 'AA' });
    ledger.results.set(handle(3), { handle: handle(3), kind: 'number', of: 1, families: [], sealed: 'AA' });
    const tool = (call: unknown) => privateTool(depsOf(masker), ledger, call);
    for (const tag of [`[ADDRESS_${NS.y2023}_1]`, `-[DOB_${NS.y2023}_2]`]) {
        assert.equal(await refusal(tool({ op: 'sum', values: ['1', tag] })), '"values" at place 1, from 0, is an address\'s or a date\'s tag: no operation reads one', tag);
        assert.equal(await refusal(tool({ op: 'filter', rows: [{ id: 'a', label: 'A', value: '1' }, { id: 'b', label: 'B', value: tag }], cmp: 'gt', threshold: '1' })),
            '"value" of a row of "rows" at place 1, from 0, is an address\'s or a date\'s tag: no operation reads one', tag);
    }
    for (const operand of [BUYER, '12 apples', '1e3', 1e21, Number.NaN, null, { value: 1 }, `--${A23(1)}`, ` ${A23(1)}`, `-${handle(3)}`]) {
        assert.match(await refusal(tool({ op: 'sum', values: [operand] })), /^"values" takes (an operand|a plain number written in decimal digits)/, JSON.stringify(operand));
    }
    assert.equal(await refusal(tool({ op: 'sum', values: [handle(9)] })), '"values" at place 0, from 0, names no result of this request');
    assert.equal(await refusal(tool({ op: 'sum', values: ['1', handle(1)] })), '"values" at place 1, from 0, names a result of kind "rows": "values" takes one of kind "number"');
    assert.equal(await refusal(tool({ op: 'filter', rows: handle(3), cmp: 'gt', threshold: '1' })), '"rows" names a result of kind "number": "rows" takes one of kind "rows"');
    assert.match(await refusal(tool({ op: 'choose', condition: handle(3), when_true: handle(1), when_false: handle(1) })), /"condition" takes one of kind "boolean"$/);
    assert.match(await refusal(tool({ op: 'choose', condition: handle(2), when_true: handle(1), when_false: handle(3) })), /take results of one kind: "rows" and "number"$/);
    assert.match(await refusal(tool({ op: 'ratio', values: ['1'] })), /^"ratio" takes two operands in "values"$/);
    assert.match(await refusal(tool({ op: 'abs', values: ['1', '2'] })), /^"abs" takes one operand in "values"$/);
    assert.match(await refusal(tool({ op: 'top', rows: [], n: COMPUTE_MOST + 1 })), /^"n" takes a whole number from 1 to 2,000$/);
    assert.match(await refusal(tool({ op: 'sort', rows: [], order: 'up' })), /^"order" takes one of "asc", "desc"$/);
    assert.match(await refusal(tool({ op: 'compare', a: '1', cmp: 'above', b: '2' })), /^"cmp" takes one of "gt", "gte", "lt", "lte", "eq", "ne"$/);
    assert.match(await refusal(tool({ op: 'max', rows: listed(['a', 'A', '1'], ['a', 'B', '2']) })), /^the id "a" stands twice in "rows"/);
    assert.match(await refusal(tool({ op: 'max', rows: listed(['x'.repeat(121), 'A', '1']) })), /^a row's "id" in "rows" takes a text of 1 to 120 characters$/);
    assert.match(await refusal(tool({ op: 'max', rows: listed(['a', 'y'.repeat(401), '1']) })), /^a row's "label" in "rows" takes a text of 0 to 400 characters$/);
    assert.match(await refusal(tool({ op: 'max', rows: Array.from({ length: COMPUTE_MOST + 1 }, (_, i) => ({ id: `r${i}`, label: '', value: '1' })) })), /^"rows" lists at most 2,000 rows$/);
    assert.equal(masker.requests.length, 0);
});

test('@lesson the call is read whole before any row: a form refused after a document the reader may not read names the form, no statement asked for', async () => {
    const masker = computeDouble(RN);
    const { db, asked } = watched();
    const tool = (call: unknown) => privateTool(depsOf(masker, { db }), ledgerOf(), call);
    assert.match(await refusal(tool({ op: 'top', rows: { doc: D.fern, value: 'Value' }, n: 0 })), /^"n" takes a whole number/);
    assert.match(await refusal(tool({ op: 'filter', rows: { doc: D.fern, value: 'Value' }, cmp: 'gt', threshold: `[DOB_${NS.y2023}_1]` })), /date's tag/);
    assert.match(await refusal(tool({ op: 'sum', rows: { doc: D.fern, value: 0 } })), /^"value" takes a column's name/);
    assert.equal(asked(), 0, 'no statement before the form is read whole');
    // The form read, the document is the census's to refuse, by its name, before any line is read.
    const shut = await refusal(tool({ op: 'sum', rows: { doc: D.fern, value: 'Value' } }));
    assert.ok(/^"doc" names no document this reader may read/u.test(shut) && !shut.includes(D.fern), shut);
    assert.match(await refusal(tool({ op: 'sum', rows: { doc: D.y2023, page: 'one', value: 'Value' } })), /^"page" takes a whole number/);
    assert.equal(masker.requests.length, 0);
});

// ------------------------------------------------------------------------------------------------------------- public stays public

test('@lesson public stays public: arithmetic over plain numbers alone is answered here in clear, and so is any operation on them, the masker never called', async () => {
    const masker = computeDouble(RN);
    const ledger = ledgerOf();
    const tool = (call: unknown) => privateTool(depsOf(masker), ledger, call);
    assert.deepEqual(await answered(tool({ op: 'sum', values: [1, '2,500', 3.5] })), { value: 2504.5, public: true });
    assert.deepEqual(await answered(tool({ op: 'difference', values: ['10', 2, 3] })), { value: 5, public: true });
    assert.deepEqual(await answered(tool({ op: 'percent_change', values: ['200', '250'] })), { value: 25, public: true });
    assert.deepEqual(await answered(tool({ op: 'percent_change', values: ['-200', '-100'] })), { value: 50, public: true }, 'a rise from a base below zero, as the masker reads one');
    assert.deepEqual(await answered(tool({ op: 'abs', values: ['-7'] })), { value: 7, public: true });
    assert.deepEqual(await answered(tool({ op: 'ratio', values: [1, 0] })), { value: null, public: true, undefined_because: 'a division by zero' });
    assert.deepEqual(await answered(tool({ op: 'mean', rows: [] })), { value: null, public: true, undefined_because: 'the mean of no value' });
    assert.deepEqual(await answered(tool({ op: 'compare', a: '2', cmp: 'lt', b: 3 })), { value: true, public: true });
    const rows = listed(['a', 'A', '100'], ['b', 'B', '900'], ['c', 'C', '900']);
    assert.deepEqual(await answered(tool({ op: 'filter', rows, cmp: 'gte', threshold: 500 })), { rows: rows.slice(1), public: true });
    assert.deepEqual(await answered(tool({ op: 'argmax', rows })), { rows: [rows[1]], public: true });
    assert.deepEqual(await answered(tool({ op: 'bottom', rows, n: 2 })), { rows: [rows[0], rows[1]], public: true });
    assert.deepEqual(await answered(tool({ op: 'sort', rows, order: 'desc' })), { rows: [rows[1], rows[2], rows[0]], public: true });
    assert.deepEqual(await answered(tool({ op: 'match', left: rows, right: listed(['z', 'Z', '900']) })), { rows: rows.slice(1), public: true });
    // The count of a list the model wrote is its length, whatever its values hold.
    assert.deepEqual(await answered(tool({ op: 'count', rows: listed(['a', 'A', A23(1)], ['b', 'B', '3']) })), { value: 2, public: true });
    assert.equal(masker.requests.length, 0, 'no masker call for a public operation');
    assert.equal(ledger.results.size, 0);
});

test('@lesson a selection or a match of no rows is answered in clear, none whatever a value holds: the masker, which reads no such plan, never asked', async () => {
    const masker = computeDouble(RN);
    const tool = (call: unknown) => privateTool(depsOf(masker), ledgerOf(), call);
    assert.deepEqual(await answered(tool({ op: 'filter', rows: [], cmp: 'gt', threshold: A23(1) })), { rows: [], public: true });
    assert.deepEqual(await answered(tool({ op: 'match', left: listed(['a', 'A', A23(1)]), right: [] })), { rows: [], public: true });
    const none = await answered(tool({ op: 'top', rows: { doc: D.notes, value: -1 }, n: 1 }));
    assert.deepEqual([none.rows, none.public, ((none.lines as Reply).rows as Reply).lines_without_a_value], [[], true, 1]);
    assert.equal(masker.requests.length, 0);
});

test('@lesson the count of table lines as rows with no value is the number of lines the public filter passes, in clear; with a value, of those whose cell holds one', async () => {
    const masker = computeDouble(RN);
    const tool = (call: unknown) => privateTool(depsOf(masker), ledgerOf(), call);
    const lines = await answered(tool({ op: 'count', rows: { doc: D.y2023 } }));
    assert.equal(lines.value, 5, 'the lines past the first of the table\'s shape');
    assert.deepEqual(lines.public, true);
    assert.deepEqual((lines.lines as Reply).rows, { lines_taken: 5, lines_of_another_shape: 1, lines_note: (((lines.lines as Reply).rows) as Reply).lines_note });
    const valued = await answered(tool({ op: 'count', rows: { doc: D.y2023, value: 'Value' } }));
    assert.equal(valued.value, 4, 'the lines whose value\'s cell holds an amount\'s tag or a plain number');
    assert.deepEqual(await answered(tool({ op: 'count', rows: { doc: [D.y2023, D.y2024], value: ['Value', 'Amount'], distinct: 'Lot' } })).then((r) => r.value), 5);
    assert.equal(masker.requests.length, 0);
});

// ------------------------------------------------------------------------------------------------------------- the rows of table lines

/** The rows the masker was handed for the last call, by their ids and values. */
const handed = (masker: ComputeDouble) => {
    const plan = masker.requests.at(-1)!.plan as unknown as { rows: { listed: Array<{ id: string; label: string; value: string }> } };
    return plan.rows.listed;
};

test('@lesson the rows of table lines: the value\'s column by its name, its lines out where a table names no such column, a line of another shape said, a cell of no value left out', async () => {
    const masker = computeDouble(RN);
    const reply = await answered(privateTool(depsOf(masker), ledgerOf(), { op: 'sum', rows: { doc: [D.y2023, D.y2024], value: 'value' } }));
    assert.deepEqual(handed(masker), [
        { id: `${D.y2023}/1/2`, label: 'Lot 1', value: A23(1) }, { id: `${D.y2023}/1/3`, label: 'Lot 2', value: `-${A23(2)}` },
        { id: `${D.y2023}/1/4`, label: 'Lot 3', value: '1,250' }, { id: `${D.y2023}/1/7`, label: 'Lot 8', value: A23(3) },
    ], 'a cell in brackets around a tag reads as its negative; the table of 2024 names no "Value"');
    assert.deepEqual(reply, {
        result: handle(1), kind: 'number', of: 4,
        lines: { rows: {
            lines_taken: 4, lines_without_a_value: 1, tables_with_no_such_column: 1, their_first_lines: [['Lot', 'Buyer', 'Amount']], lines_of_another_shape: 1,
            first_cells_taken: [A23(1), `(${A23(2)})`, '1,250', A23(3)], lines_note: ((reply.lines as Reply).rows as Reply).lines_note,
        } },
        note: 'you never see what a result holds: cite its handle where its content belongs',
    });
});

test('@lesson the rows of table lines: the value\'s column by two names for two editions, and by its place, the same lines; labels by their columns', async () => {
    const masker = computeDouble(RN);
    const tool = (call: unknown) => privateTool(depsOf(masker), ledgerOf(), call);
    const both = [
        { id: `${D.y2023}/1/2`, label: 'Lot 1', value: A23(1) }, { id: `${D.y2023}/1/3`, label: 'Lot 2', value: `-${A23(2)}` },
        { id: `${D.y2023}/1/4`, label: 'Lot 3', value: '1,250' }, { id: `${D.y2023}/1/7`, label: 'Lot 8', value: A23(3) },
        { id: `${D.y2024}/1/2`, label: 'Lot 8', value: A24(1) }, { id: `${D.y2024}/1/4`, label: 'Lot 10', value: `-${A24(2)}` },
    ];
    const byNames = await answered(tool({ op: 'sum', rows: { doc: [D.y2023, D.y2024], value: ['Value', 'Amount'] } }));
    assert.deepEqual(handed(masker), both);
    assert.equal(((byNames.lines as Reply).rows as Reply).lines_without_a_value, 2);
    assert.equal(((byNames.lines as Reply).rows as Reply).tables_with_no_such_column, undefined);
    for (const value of [-1, 2]) {
        await answered(tool({ op: 'sum', rows: { doc: [D.y2023, D.y2024], value } }));
        assert.deepEqual(handed(masker), both, `by its place ${value}`);
    }
    await answered(tool({ op: 'sum', rows: { doc: D.y2024, value: 'Amount', label: ['Buyer', 'Lot', 'Nothing'] } }));
    assert.deepEqual(handed(masker).map((row) => row.label), [`${BUYER} | Lot 8`, `${BUYER} | Lot 10`]);
    await answered(tool({ op: 'sum', rows: { doc: D.y2024, value: 'Amount', label: 'Nothing' } }));
    assert.deepEqual(handed(masker).map((row) => row.label), ['Lot 8', 'Lot 10'], 'the line\'s first cell where no label column is named in its table');
    await answered(tool({ op: 'sum', rows: { doc: D.y2023, value: 'Value', from: 3, to: 7, skip: [4] } }));
    assert.deepEqual(handed(masker).map((row) => row.id), [`${D.y2023}/1/3`, `${D.y2023}/1/7`]);
    await answered(tool({ op: 'sum', rows: { doc: D.y2023, value: 'Value', lines: [2, 7] } }));
    assert.deepEqual(handed(masker).map((row) => row.id), [`${D.y2023}/1/2`, `${D.y2023}/1/7`]);
    assert.match(await refusal(tool({ op: 'sum', rows: { doc: D.y2023, value: 'Value', lines: [2], from: 2 } })), /take "lines" or "from" and "to", never both$/);
    assert.match(await refusal(tool({ op: 'sum', rows: { doc: D.y2023, value: 'Value', from: 5, to: 3 } })), /^"from" is past "to"/);
});

test('@lesson a unit two editions list is counted once, in the value of the edition of the later year once that year has passed; the lines of a unit left out are counted', async () => {
    const masker = computeDouble(RN);
    const reply = await answered(privateTool(depsOf(masker), ledgerOf(), { op: 'sum', rows: { doc: [D.y2023, D.y2024], value: ['Value', 'Amount'], distinct: 'lot' } }));
    assert.deepEqual(handed(masker).map((row) => [row.label, row.value]), [['Lot 1', A23(1)], ['Lot 2', `-${A23(2)}`], ['Lot 3', '1,250'], ['Lot 8', A24(1)], ['Lot 10', `-${A24(2)}`]],
        'Lot 8 of 2024, not of 2023');
    const said = (reply.lines as Reply).rows as Reply;
    assert.deepEqual([said.lines_taken, said.day, said.lines_repeating_a_unit, said.lines_without_a_value], [5, '2027-06-01', 1, 2]);
    // A unit's column a table does not name: the table is one of no such column, its lines out.
    const named = await answered(privateTool(depsOf(masker), ledgerOf(), { op: 'sum', rows: { value: -1, distinct: 'Lot', doc: [D.y2024, D.notes] } }));
    assert.deepEqual(((named.lines as Reply).rows as Reply).their_first_lines, [['Item', 'Note']]);
});

/**
 * A Space of its own for a unit two documents state, each document written in the order it is listed, its receipt: the same two editions
 * of no day received twice, their ids minted one way and the other; two of one year; the edition of a later year received before the
 * earlier one, and one issued before the earlier year's edition.
 */
const EDITIONS = 'space-editions';
const AS_EDITIONS: StoreRead = { reader: subject(QUILL), scope: { projectId: PROJECT, clusterIds: [EDITIONS] } };
const RECEIVED = {
    once: [documentId(0x301), documentId(0x300)], again: [documentId(0x310), documentId(0x311)], dated: [documentId(0x321), documentId(0x320)],
    later: [documentId(0x330), documentId(0x331)], crossed: [documentId(0x3d0), documentId(0x3d1)], tiedOnce: [documentId(0x341), documentId(0x340)], tiedAgain: [documentId(0x350), documentId(0x351)],
    alone: [documentId(0x360)], many: [documentId(0x371), documentId(0x370)], six: Array.from({ length: 6 }, (_, k) => documentId(0x38f - k)),
    unread: [documentId(0x391), documentId(0x390)], cased: [documentId(0x3a1), documentId(0x3a0)], padded: [documentId(0x3b1), documentId(0x3b0)],
    hidden: [documentId(0x3e1), documentId(0x3e0)], versions: [documentId(0x3f1), documentId(0x3f0)], issued: [documentId(0x3f2)],
    mandate: [documentId(0x3f4), documentId(0x3f3)], unmandated: [documentId(0x3f6), documentId(0x3f5)], fifty: [documentId(0x3f7)],
    twoTables: [documentId(0x3c0)],
    // The lines' order by their versions' commits: two documents a later receipt of the first's, never committed, would put after the
    // second; two whose lines pass a computation's 2,000, the first's alone 2,001; two giving a lot one value under two buyers, and two under one.
    uncommitted: [documentId(0x4a1), documentId(0x4a0)], past: [documentId(0x4b1), documentId(0x4b0)], labelled: [documentId(0x4c1), documentId(0x4c0)],
    oneLabel: [documentId(0x4d1), documentId(0x4d0)], superseded: [documentId(0x4e1), documentId(0x4e0)],
} as const;
/** A document stating one lot twice; two editions stating five lots each, each lot otherwise. */
const ALONE = [['Lot', 'Value'], ['Lot 7', '1'], ['Lot 7', '2']];
const MANY = (k: number) => [['Lot', 'Value'], ...['A', 'B', 'C', 'D', 'E'].map((lot, i) => [`Lot ${lot}`, String(10 * k + i)])];
/** A lot each of two documents values alike, no unit asked: the tie a selection breaks by the order its rows come in. */
const TIED = [['Lot', 'Value'], ['Lot 4', '7']];
const FIRST_EDITION = [['Lot', 'Value'], ['Lot 7', '100'], ['Lot 9', '5']];
const SECOND_EDITION = [['Lot', 'Value'], ['Lot 7', '7']];
let editions: Promise<void> | null = null;

function editionsSpace(): Promise<void> {
    editions ??= (async () => {
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${EDITIONS}, 'Editions')`;
        const write = (id: string, table: string[][], period?: readonly [string, string, string], issued?: string) => writeDocument({
            id, owner: WREN, space: EDITIONS, published: true, table, ns: null, ...(period === undefined ? {} : { period }), ...(issued === undefined ? {} : { issued }),
        });
        for (const [first, second] of [RECEIVED.once, RECEIVED.again]) { await write(first, FIRST_EDITION); await write(second, SECOND_EDITION); }
        const year = ['2025-01-01', '2025-12-31', 'the year 2025'] as const;
        const nextYear = ['2026-01-01', '2026-12-31', 'the year 2026'] as const;
        await write(RECEIVED.dated[0], FIRST_EDITION, year, '2026-01-15');
        await write(RECEIVED.dated[1], SECOND_EDITION, year, '2026-01-15');
        await write(RECEIVED.later[0], FIRST_EDITION, nextYear, '2027-01-15');
        await write(RECEIVED.later[1], SECOND_EDITION, year, '2026-01-15');
        await write(RECEIVED.crossed[0], FIRST_EDITION, nextYear, '2026-01-15');
        await write(RECEIVED.crossed[1], SECOND_EDITION, year, '2027-01-15');
        for (const [first, second] of [RECEIVED.tiedOnce, RECEIVED.tiedAgain]) { await write(first, TIED); await write(second, TIED); }
        await write(RECEIVED.alone[0], ALONE);
        await write(RECEIVED.many[0], MANY(1));
        await write(RECEIVED.many[1], MANY(2));
        for (const [k, id] of RECEIVED.six.entries()) await write(id, [['Lot', 'Value'], ['Lot 1', String(k + 1)]]);
        // The second edition another writer's own, never published: no reader but its writer reads it; and a lot of their own, so stated.
        await write(RECEIVED.unread[0], FIRST_EDITION);
        await writeDocument({ id: RECEIVED.unread[1], owner: FERN, space: EDITIONS, published: false, table: SECOND_EDITION, ns: null });
        await write(RECEIVED.hidden[0], [['Lot', 'Value'], ['Lot 70', '100']]);
        await writeDocument({ id: RECEIVED.hidden[1], owner: FERN, space: EDITIONS, published: false, table: [['Lot', 'Value'], ['Lot 70', '7']], ns: null });
        // One lot in another case and other spaces; one value, spaces around it aside; one document stating a lot in two tables.
        await write(RECEIVED.cased[0], [['Lot', 'Value'], ['Lot 7', '3']]);
        await write(RECEIVED.cased[1], [['Lot', 'Value'], ['  LOT 7 ', '4']]);
        await write(RECEIVED.padded[0], [['Lot', 'Value'], ['Lot 5', ' 7 ']]);
        await write(RECEIVED.padded[1], [['Lot', 'Value'], ['Lot 5', '  7']]);
        await writeDocument({ id: RECEIVED.twoTables[0], owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value'], ['Lot 0', '1'], ['Lot 7', '3']],
            second: [['Lot', 'Value'], ['Lot 7', '4']], ns: null });
        for (const id of RECEIVED.uncommitted) await write(id, [['Lot', 'Value'], ['Lot 40', '5']]);
        await write(RECEIVED.past[0], [['N', 'Count'], ...Array.from({ length: 2_001 }, (_, k) => [`Row ${k}`, '1'])]);
        await write(RECEIVED.past[1], [['N', 'Count'], ['Row 0', '1']]);
        await write(RECEIVED.labelled[0], [['Lot', 'Value', 'Buyer'], ['Lot 60', '7', 'Quarry Hall']]);
        await write(RECEIVED.labelled[1], [['Lot', 'Value', 'Buyer'], ['Lot 60', '7', 'Ardent Mill']]);
        for (const id of RECEIVED.oneLabel) await write(id, [['Lot', 'Value', 'Buyer'], ['Lot 61', '7', 'Quarry Hall']]);
        // A lot valued 7 under one buyer in the later year, 3 under another in the year before: one value, the other superseded.
        await write(RECEIVED.superseded[0], [['Lot', 'Value', 'Buyer'], ['Lot 62', '7', 'South']], nextYear, '2027-01-15');
        await write(RECEIVED.superseded[1], [['Lot', 'Value', 'Buyer'], ['Lot 62', '3', 'North']], year, '2026-01-15');
        // One lot two documents value alike, the version a reader sees of the first received after the second's; a document issued in 2027,
        // of no period; and of a lot of two writers, the later year published by another writer, under the project's mandate and not.
        await write(RECEIVED.versions[0], [['Lot', 'Value'], ['Lot 77', '7']]);
        await write(RECEIVED.versions[1], [['Lot', 'Value'], ['Lot 77', ' 7']]);
        // The first one's version a reader sees received after the second's page: its ticket the newest.
        await s.sql`UPDATE core.documents SET version_ticket = (SELECT pg_catalog.max(d.received_ticket) + 1 FROM core.documents d)
                    WHERE project_id = ${PROJECT} AND document_id = ${RECEIVED.versions[0]}`;
        await write(RECEIVED.issued[0], [['Lot', 'Value'], ['Lot 88', '5']], undefined, '2027-03-01');
        // A lot valued by a document of no day, which no edition's day orders against.
        await write(RECEIVED.fifty[0], [['Lot', 'Value'], ['Lot 7', '50']]);
        for (const [[first, second], administered] of [[RECEIVED.mandate, true], [RECEIVED.unmandated, false]] as const) {
            await write(first, [['Lot', 'Value'], ['Lot 90', '1']], year, '2026-01-15');
            await writeDocument({ id: second, owner: FERN, space: EDITIONS, published: true, table: [['Lot', 'Value'], ['Lot 90', '2']], ns: null, period: nextYear, issued: '2027-01-15' });
            await s.sql`UPDATE core.documents SET administered = ${administered} WHERE project_id = ${PROJECT} AND document_id = ${second}`;
        }
    })();
    return editions;
}

// @lesson -- red with a unit's line taken by its document's day and receipt alone (storeReads.ts, readLinesAsRows): of two documents'
// plain values of Lot 7, one taken, 12, where neither is proved over the other; and red with a value closed by the day a document says it
// was issued rather than by the period it covers: the edition issued later, of the earlier year, standing, 12.
test('@lesson of a unit two documents state with plain values -- of no day, of one year -- none is taken; the edition of a later year closes the earlier year\'s value once its year has passed, whatever day each was issued, both standing while it runs and the later one held from its year alone', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const read = async (docs: readonly string[], now = NOW) => (await answered(privateTool(depsOf(masker, { read: AS_EDITIONS, day: utcDay(now) }), ledgerOf(),
        { op: 'sum', rows: { doc: [...docs], value: 'Value', distinct: 'Lot' } })));
    const sum = async (docs: readonly string[], now = NOW) => (await read(docs, now)).value;
    // Lot 9 of the first edition alone: Lot 7, stated twice, gives no line.
    assert.equal(await sum(RECEIVED.once), 5, 'two documents of no day, received once');
    assert.equal(await sum(RECEIVED.again), 5, 'received again, the ids minted the other way');
    assert.equal(await sum(RECEIVED.dated), 5, 'two editions of one year, issued on one day');
    // The edition of 2026, past its year: its Lot 7 closes the edition of 2025's, received or issued in any order; Lot 9 its own.
    assert.equal(await sum(RECEIVED.later), 105, 'the edition of 2026, received first');
    assert.equal(await sum(RECEIVED.crossed), 105, 'the edition of 2026, issued before the edition of 2025');
    assert.equal(await sum(RECEIVED.later, DURING_2026), 5, 'while 2026 runs, both values of Lot 7 stand');
    const before = (await read(RECEIVED.later, BEFORE_2026)).lines as Record<string, Reply>;
    assert.deepEqual([(await sum(RECEIVED.later, BEFORE_2026)), before.rows!.lines_taken, before.rows!.lines_of_a_later_day, before.rows!.lines_repeating_a_unit],
        [7, 1, 1, 1], 'before 2026, the edition of 2025 holds Lot 7, and Lot 9 holds from 2026 alone');
    // An opened plan's step reads its lines on the plan's day.
    const planned = async (now: number) => ((await planTool({
        db: s.db, read: AS_EDITIONS, workspace: PROJECT, computation: { continuation: 'cap.header.body.tag', results: RN }, currentEpoch: 2,
        masker: { planCompute: async () => { throw new Error('no value is computed here'); } }, signal: new AbortController().signal, budgetMs: () => 5_000, now: () => now,
    }, { steps: [{ op: 'sum', rows: { doc: [...RECEIVED.later], value: 'Value', distinct: 'Lot' } }] })).reply as { steps: readonly Reply[] }).steps[0]!.value;
    assert.deepEqual([await planned(NOW), await planned(DURING_2026)], [105, 5], 'a plan\'s step, on the plan\'s day');
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with a computation's lines read on another day than its request's (private.ts, the lines' day), or with a plan's steps
// each reading the clock as it runs (private.ts, planTool's day): past midnight, the next day's.
test('@lesson a computation reads its lines on its request\'s day, and every step of a plan on the one day the plan took: past midnight, the edition of 2026 still runs', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const [beforeMidnight, afterMidnight] = [Date.parse('2026-12-31T23:59:55Z'), Date.parse('2027-01-01T00:00:05Z')];
    const later = { op: 'sum', rows: { doc: [...RECEIVED.later], value: 'Value', distinct: 'Lot' } };
    const dayOf = (reply: Reply) => ((reply.lines as Reply).rows as Reply).day;
    const once = await answered(privateTool(depsOf(masker, { read: AS_EDITIONS, day: '2026-12-31' }), ledgerOf(), later));
    assert.deepEqual([once.value, dayOf(once)], [5, '2026-12-31'], 'the request\'s day');
    // The clock passes midnight once the plan's first step has read its lines, the plan's first statement.
    let now = beforeMidnight;
    let statements = 0;
    const db = new Proxy(s.db, {
        get(target, key, receiver) {
            const value = Reflect.get(target, key, receiver) as unknown;
            if (key === 'with' && ++statements === 1) queueMicrotask(() => { now = afterMidnight; });
            return typeof value === 'function' ? (value as (...args: unknown[]) => unknown).bind(target) : value;
        },
    });
    const { reply } = await planTool({
        db, read: AS_EDITIONS, workspace: PROJECT, computation: { continuation: 'cap.header.body.tag', results: RN }, currentEpoch: 2,
        masker: { planCompute: async () => { throw new Error('no value is computed here'); } }, signal: new AbortController().signal, budgetMs: () => 5_000, now: () => now,
    }, { steps: [later, later] });
    assert.equal(now, afterMidnight, 'the control: the clock passed midnight during the plan');
    assert.deepEqual((reply as { steps: readonly Reply[] }).steps.map((step) => [step.value, dayOf(step)]), [[5, '2026-12-31'], [5, '2026-12-31']], 'each step on the plan\'s day');
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with a unit's lines ranked after their cells' conditions (storeReads.ts, readLinesAsRows, matched): the line a filter
// keeps of a unit whose current value is another's, taken as if it held. The rule ranks a unit's lines first, then the filter keeps of it.
test('@lesson a cell\'s condition keeps of a unit the line that holds, never one a later edition closed: Lot 7 valued 7 in 2025 and 100 in 2026 is no lot of value 7', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const sum = async (cell: Readonly<Record<string, string>>) => (await answered(privateTool(depsOf(masker, { read: AS_EDITIONS, day: utcDay(NOW) }), ledgerOf(),
        { op: 'sum', rows: { doc: [...RECEIVED.later], value: 'Value', distinct: 'Lot', cell } }))).value;
    assert.deepEqual([await sum({ Value: '7' }), await sum({ Value: '100' }), await sum({ Lot: 'Lot 9' })], [0, 100, 5]);
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with a unit named stated twice by a line its front closed (storeReads.ts, readLinesAsRows, `twice`), or with a computation
// resting on every line of its units (its counts' `matched`): a filter that keeps a closed line alone names its unit, and the answer rests
// on documents whose lines it never took or named.
test('@lesson a unit is named stated twice only where a line of its front passes the cells\' conditions; a computation rests on the documents of the lines it took or named', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const docs = [...RECEIVED.later, RECEIVED.fifty[0]];
    const summed = async (cell?: Readonly<Record<string, string>>) => {
        const ledger = ledgerOf();
        const reply = await answered(privateTool(depsOf(masker, { read: AS_EDITIONS, day: utcDay(NOW) }), ledger,
            { op: 'sum', rows: { doc: docs, value: 'Value', distinct: 'Lot', ...(cell === undefined ? {} : { cell }) } }));
        const twice = (reply.lines as Record<string, Reply>).rows!.units_stated_twice as ReadonlyArray<{ readonly unit: string }> | undefined;
        return [twice?.map((u) => u.unit), [...ledger.lines.keys()].sort()];
    };
    assert.deepEqual(await summed(), [['Lot 7'], [RECEIVED.later[0], RECEIVED.fifty[0]].sort()], 'the control: Lot 7 of 100 and 50, Lot 9 taken; the 2025 line closed');
    assert.deepEqual(await summed({ Value: '7' }), [undefined, []], 'the 2025 line alone says 7, and its edition is closed');
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with a unit stated twice told by a line taken (private.ts, linesOf; storeReads.ts, readLinesAsRows): the line of the
// document received last named as taken, the others beside it, no day, and one document's two lines, or two tables, of a unit no unit
// stated twice. Each value is named by its latest line, as written, the latest stated first, decided on what the store holds, never on a value.
test('@lesson a unit whose lines give values no proof orders is named with each value -- its latest line as written, its document\'s day -- the latest stated first, and none of its lines is taken: of two documents, of one document\'s two lines or two tables; equal values, a passed year or a count of no value name none', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const said = async (docs: readonly string[], rows: Record<string, unknown> = { value: 'Value' }, op = 'sum') => ((await answered(privateTool(depsOf(masker, { read: AS_EDITIONS }),
        ledgerOf(), { op, rows: { doc: [...docs], distinct: 'Lot', ...rows } }))).lines as Record<string, Reply>).rows!;
    const at = (document: string, value: string, day: string | null = null, line = 2, table = 1) => ({ document, table, line, value, day });
    for (const [[first, second], day] of [[RECEIVED.once, null], [RECEIVED.again, null], [RECEIVED.dated, '2026-01-15']] as const) {
        const lines = await said([first, second]);
        assert.deepEqual(lines.units_stated_twice, [{ unit: 'Lot 7', values: [at(second, '7', day), at(first, '100', day)] }], `received ${first} then ${second}`);
        assert.equal(lines.lines_taken, 1, 'Lot 9 alone');
        assert.match(String(lines.twice_note), /^units_stated_twice: a unit whose lines give values no proof orders on "day"/u);
    }
    for (const docs of [RECEIVED.later, RECEIVED.tiedOnce, RECEIVED.padded]) {
        const lines = await said(docs);
        assert.deepEqual([lines.units_stated_twice, lines.twice_note], [undefined, undefined], docs.join(', '));
    }
    const counted = await said(RECEIVED.once, {}, 'count');
    assert.deepEqual([counted.units_stated_twice, counted.lines_taken], [undefined, 2], 'a count reads no value: each unit once');
    // One document's two lines of a unit, and its two tables: two values no proof orders, the last line stated latest.
    assert.deepEqual((await said(RECEIVED.alone)).units_stated_twice, [{ unit: 'Lot 7', values: [at(RECEIVED.alone[0], '2', null, 3), at(RECEIVED.alone[0], '1')] }]);
    const two = await said(RECEIVED.twoTables);
    assert.deepEqual([two.units_stated_twice, two.lines_taken], [[{ unit: 'Lot 7', values: [at(RECEIVED.twoTables[0], '4', null, 2, 2), at(RECEIVED.twoTables[0], '3', null, 3)] }], 1],
        'Lot 0 alone taken');
    // Past TWICE_SHOWN units and values: the first by the unit's text, the values the latest stated first, the rest counted.
    const many = await said(RECEIVED.many);
    assert.deepEqual([(many.units_stated_twice as Reply[]).map((unit) => unit.unit), many.units_stated_twice_total], [['Lot A', 'Lot B', 'Lot C', 'Lot D'], 5]);
    const six = await said(RECEIVED.six);
    assert.deepEqual([six.units_stated_twice, six.units_stated_twice_total], [[{ unit: 'Lot 1', values: [5, 4, 3, 2].map((k) => at(RECEIVED.six[k]!, String(k + 1))),
        values_total: 6 }], undefined], 'one unit, however many documents state it');
    // One unit in another case and other spaces, named as its latest line writes it.
    assert.deepEqual((await said(RECEIVED.cased)).units_stated_twice, [{ unit: '  LOT 7 ', values: [at(RECEIVED.cased[1], '4'), at(RECEIVED.cased[0], '3')] }]);
    // An opened plan's step carries the same.
    const deps: PlanDeps = {
        db: s.db, read: AS_EDITIONS, workspace: PROJECT, computation: { continuation: 'cap.header.body.tag', results: RN }, currentEpoch: 2,
        masker: { planCompute: async () => { throw new Error('no value is computed here'); } }, signal: new AbortController().signal, budgetMs: () => 5_000, now: () => NOW,
    };
    const { reply } = await planTool(deps, { steps: [{ op: 'sum', rows: { doc: [...RECEIVED.once], value: 'Value', distinct: 'Lot' } }] });
    const [step] = (reply as { steps: readonly Reply[] }).steps;
    assert.deepEqual(((step!.lines as Record<string, Reply>).rows!).units_stated_twice, [{ unit: 'Lot 7', values: [at(RECEIVED.once[1], '7'), at(RECEIVED.once[0], '100')] }]);
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with a unit's lines ranked by the newest page received rather than the version a reader sees (storeReads.ts, readLinesAsRows,
// a line's place among its unit's): of two lines of one value, the second document's, received after that version, stood for the unit.
test('@lesson of a unit\'s lines of one value the line taken is the latest stated: of the latest day its document states, then of the version a reader sees received last, whatever page was received after it', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const top = await answered(privateTool(depsOf(masker, { read: AS_EDITIONS }), ledgerOf(), { op: 'argmax', rows: { doc: [...RECEIVED.versions], value: 'Value', distinct: 'Lot' } }));
    assert.deepEqual([top.public, (top.rows as Reply[]).map((row) => row.id), ((top.lines as Reply).rows as Reply).lines_repeating_a_unit],
        [true, [`${RECEIVED.versions[0]}/1/2`], 1]);
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with another writer's later year closing a value with no mandate, or none closing it under the project's (storeReads.ts,
// readLinesAsRows, the kernel's writer and mandate of a line); and red with a document of no period read as of no day (its day attested):
// its value held before the day it says it was issued.
test('@lesson another writer\'s later year closes a unit\'s earlier value only under the project\'s mandate, else both are stated; a document of no period holds its value from the day it says it was issued', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const said = async (docs: readonly string[], now = NOW) => (await answered(privateTool(depsOf(masker, { read: AS_EDITIONS, day: utcDay(now) }), ledgerOf(),
        { op: 'sum', rows: { doc: [...docs], value: 'Value', distinct: 'Lot' } })));
    const lines = (reply: Reply) => (reply.lines as Record<string, Reply>).rows!;
    assert.deepEqual([(await said(RECEIVED.mandate)).value, lines(await said(RECEIVED.mandate)).units_stated_twice], [2, undefined], 'under the mandate');
    assert.deepEqual(lines(await said(RECEIVED.unmandated)).units_stated_twice, [{ unit: 'Lot 90', values: [
        { document: RECEIVED.unmandated[1], table: 1, line: 2, value: '2', day: '2027-01-15' }, { document: RECEIVED.unmandated[0], table: 1, line: 2, value: '1', day: '2026-01-15' }] }],
    'with none, both');
    const [at2027, at2026] = [lines(await said(RECEIVED.issued)), lines(await said(RECEIVED.issued, DURING_2026))];
    assert.deepEqual([at2027.lines_taken, at2027.lines_of_a_later_day, at2026.lines_taken, at2026.lines_of_a_later_day], [1, undefined, 0, 1], 'issued on 1 March 2027');
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with the lines of a unit read before the reader's rule (storeReads.ts, readLinesAsRows): a line of another writer's own
// document would make the reader's Lot 7 stated twice, or a line left out, or be among the documents read. The kernel reads the reader's.
test('@lesson the rule of proof reads the reader\'s lines alone: a line of a document the reader may not read gives no value, no unit stated twice and no count; its writer, who reads both, is told of the unit', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const run = async (read: StoreRead) => {
        const ledger = ledgerOf();
        const reply = await answered(privateTool(depsOf(masker, { read }), ledger, { op: 'sum', rows: { contains: 'Lot 70', value: 'Value', distinct: 'Lot' } }));
        return { reply, said: (reply.lines as Record<string, Reply>).rows!, read: [...ledger.lines.keys()].sort() };
    };
    const quill = await run(AS_EDITIONS);
    assert.deepEqual([quill.reply.value, quill.said.lines_taken, quill.said.lines_repeating_a_unit, quill.said.units_stated_twice, quill.read],
        [100, 1, undefined, undefined, [RECEIVED.hidden[0]]], 'the reader, who reads the published lot alone');
    const fern = await run({ reader: subject(FERN), scope: { projectId: PROJECT, clusterIds: [EDITIONS] } });
    assert.deepEqual([fern.reply.value, fern.said.units_stated_twice, fern.read], [0, [{ unit: 'Lot 70', values: [
        { document: RECEIVED.hidden[1], table: 1, line: 2, value: '7', day: null }, { document: RECEIVED.hidden[0], table: 1, line: 2, value: '100', day: null }] }],
    [...RECEIVED.hidden].sort()], 'its writer, who reads both');
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with a statement more for a unit's lines (storeReads.ts, readLinesAsRows): the kernel's fronts, the units stated twice and
// the counts are of the lines' one statement, the same with a unit asked as with none.
test('@lesson the lines of a computation are one statement, a unit asked or none, and one more where they name documents', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const statements = async (rows: Record<string, unknown>) => (await sentAllBy(s, (db) => answered(privateTool(depsOf(masker, { db, read: AS_EDITIONS }), ledgerOf(),
        { op: 'sum', rows: { value: 'Value', ...rows } })))).length;
    assert.deepEqual([await statements({ contains: 'Lot 7' }), await statements({ contains: 'Lot 7', distinct: 'Lot' }),
        await statements({ doc: [...RECEIVED.six], distinct: 'Lot' })], [1, 1, 2]);
});

// @lesson -- red with a computation's lines told otherwise than its reply shows them (private.ts, linesOf's `shown`, publicRows): a first cell,
// a table's first line or a unit stated twice untold, or the rows of a public result past its reply's characters told -- which a chat's turn
// reads to say whether its model was shown an agent's text.
test('@lesson a computation tells the writer of every line its reply shows -- the first cells it took, the first line of a table it left out, a unit stated twice, a public result\'s rows -- once the reply is written, and of none it leaves out', async () => {
    await editionsSpace();
    const run = async (call: Record<string, unknown>, read: StoreRead = AS_QUILL) => {
        const writers: Writer[] = [];
        const reply = await answered(privateTool(depsOf(computeDouble(RN), { read, onFragments: (some) => { writers.push(...some.map(writerIn)); } }), ledgerOf(), call));
        return { reply, writers: writers.map((w) => [w.ownerKind, w.ownerId, w.speaker]) };
    };
    const WREN_WROTE = ['subject', WREN, 'person'];
    const sum = await run({ op: 'sum', rows: { doc: [D.y2023, D.y2024], value: 'value' } });
    const said = (sum.reply.lines as Record<string, Reply>).rows!;
    assert.deepEqual([(said.first_cells_taken as unknown[]).length, (said.their_first_lines as unknown[]).length], [4, 1], 'the control: four cells, a table left out');
    assert.deepEqual(sum.writers, Array.from({ length: 5 }, () => WREN_WROTE), 'each cell\'s line\'s writer, then the first line\'s');
    const twice = await run({ op: 'sum', rows: { doc: [...RECEIVED.once], value: 'Value', distinct: 'Lot' } }, AS_EDITIONS);
    assert.equal(((twice.reply.lines as Record<string, Reply>).rows!.units_stated_twice as unknown[]).length, 1, 'the control: one unit stated twice');
    assert.deepEqual(twice.writers, Array.from({ length: 1 + 2 }, () => WREN_WROTE), 'its one cell\'s line, and the unit\'s two values\' lines');
    const kept = await run({ op: 'filter', rows: { doc: D.long, value: 'Count', to: 1_500 }, cmp: 'gte', threshold: 1 });
    assert.ok(kept.reply.rows_total === 1_499 && (kept.reply.rows as unknown[]).length < 1_499, 'the control: a public result shown in part');
    assert.equal(kept.writers.length, (kept.reply.rows as unknown[]).length + 8, 'the rows shown alone, beside the first cells');
});

// @lesson -- red with a computation told otherwise than its result is made (storeReads.ts, readLinesAsRows's `matched`, `beside` and each line's `write`;
// private.ts, linesOf's `shown` and `madeOf`): the document of a line summed, counted or kept, of one that repeats a unit, of each value of a unit stated twice,
// of a label the cells' conditions leave out, of a table left out by its first line -- an answer that gives the result outlives them --; the write of a line whose
// value it took or shows, by which the erasure of a person that line names finds the answer; with one it took nothing of told; or with the write of a line it only
// counted, looked up line by line and kept beside its version, whose person's erasure would take a number nobody's name is in.
test('@lesson a computation is told by its version each document its result is made of a line of -- summed past the cells it shows, counted, repeating a unit, of a unit stated twice, a label its conditions leave out, a first line it left out --, and by its write each line whose value it took or shows, never one it only counted, of a column it names or not; and nothing else', async () => {
    await editionsSpace();
    const at = (ids: readonly string[]) => ids.map((id) => `${id}:1`);
    const lots = { value: 'Value', distinct: 'Lot', label: 'Buyer' };
    const long = documentId(0x4f0);
    await writeDocument({ id: long, owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value'], ...Array.from({ length: 9 }, (_, k) => [`Lot ${k}`, '1'])], ns: null });
    const ninth = documentId(0x4f1);
    await writeDocument({ id: ninth, owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value'], ['Lot 10', '1']], ns: null });
    // One lot of six buyers, one value: a unit labelled six times, four of its lines shown.
    const labels = Array.from({ length: 6 }, (_, k) => documentId(0x4f2 + k));
    for (const [k, id] of labels.entries()) await writeDocument({ id, owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value', 'Buyer'], ['Lot 99', '7', `Buyer ${k}`]], ns: null });
    // A lot of a document issued past the day read; and two lines whose cells hold no value.
    const [later, blank] = [documentId(0x4f8), documentId(0x4f9)];
    await writeDocument({ id: later, owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value'], ['Lot 71', '3']], ns: null, issued: '2028-01-15' });
    await writeDocument({ id: blank, owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value'], ['Lot 72', 'none given']], ns: null });
    // Each passage in a write of its own.
    const mine = [long, ninth, ...labels, later, blank, ...RECEIVED.six.slice(0, 2), ...RECEIVED.once, ...RECEIVED.oneLabel, ...RECEIVED.labelled];
    const writeOf = new Map<string, string>([[D.y2023, NS.y2023], [D.y2024, NS.y2024], ...mine.map((id, k) => [id, namespace(0x900 + k)] as const)]);
    for (const id of mine) {
        await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: PROJECT, ns: writeOf.get(id)!, owner_kind: 'family', cluster_id: EDITIONS, memory_id: id.slice(4), masked_by: 'TEST' })}`;
        await s.sql`UPDATE core.passages SET tier3_ns = ${writeOf.get(id)!} WHERE project_id = ${PROJECT} AND document_id = ${id}`;
    }
    // A unit's line taken is its latest stated's, of the version received last.
    const taken = RECEIVED.oneLabel[1];
    const cases: ReadonlyArray<readonly [name: string, read: StoreRead, call: Record<string, unknown>, of: readonly string[], writes: readonly string[]]> = [
        ['a sum, and a table that names no such column', AS_QUILL, { op: 'sum', rows: { doc: [D.y2023, D.y2024], value: 'value' } }, [D.y2023, D.y2024], [D.y2023, D.y2024]],
        ['a sum past the eight cells it shows', AS_EDITIONS, { op: 'sum', rows: { doc: [long, ninth], value: 'Value' } }, [long, ninth], [long, ninth]],
        ['a sum, and a line whose cell holds no value', AS_EDITIONS, { op: 'sum', rows: { doc: [ninth, blank], value: 'Value' } }, [ninth, blank], [ninth]],
        ['a count of the lines a condition keeps', AS_QUILL, { op: 'count', rows: { doc: [D.y2023, D.y2024], cell: { Lot: 'Lot 9' } } }, [D.y2024], []],
        ['a count of the lines that hold a value, past the eight cells it shows', AS_EDITIONS, { op: 'count', rows: { doc: [long, ninth], value: 'Value' } }, [long, ninth], [long]],
        ['a count, and a table that names no such column', AS_QUILL, { op: 'count', rows: { doc: [D.y2023, D.y2024], cell: { Amount: 'n/a' } } }, [D.y2023, D.y2024], [D.y2023]],
        ['a selection, whose result no reply holds', AS_QUILL, { op: 'top', n: 1, rows: { doc: D.y2023, value: 'value' } }, [D.y2023], [D.y2023]],
        ['a selection of plain numbers', AS_EDITIONS, { op: 'top', n: 1, rows: { doc: [...RECEIVED.six].slice(0, 2), value: 'Value' } }, RECEIVED.six.slice(0, 2), RECEIVED.six.slice(0, 2)],
        ['a unit stated twice', AS_EDITIONS, { op: 'sum', rows: { doc: [...RECEIVED.once], value: 'Value', distinct: 'Lot' } }, RECEIVED.once, RECEIVED.once],
        ['a unit stated twice, counted', AS_EDITIONS, { op: 'count', rows: { doc: [...RECEIVED.once], value: 'Value', distinct: 'Lot' } }, RECEIVED.once, RECEIVED.once],
        ['a line that repeats a unit', AS_EDITIONS, { op: 'sum', rows: { doc: [...RECEIVED.oneLabel], ...lots } }, RECEIVED.oneLabel, [taken]],
        ['a label its conditions leave out', AS_EDITIONS, { op: 'sum', rows: { doc: [...RECEIVED.labelled], ...lots, cell: { Buyer: 'Ardent Mill' } } }, RECEIVED.labelled, RECEIVED.labelled],
        ['a line its conditions keep, and the one of its unit taken in its place, which they leave out', AS_EDITIONS, { op: 'count', rows: { doc: [...RECEIVED.labelled], distinct: 'Lot', cell: { Buyer: 'Quarry Hall' } } }, RECEIVED.labelled, []],
        ['a line of a later day, which it counts and takes not', AS_EDITIONS, { op: 'count', rows: { doc: [later], distinct: 'Lot' } }, [later], []],
        ['the labels it shows, of a unit of more', AS_EDITIONS, { op: 'sum', rows: { doc: labels, ...lots, cell: { Buyer: 'Buyer 5' } } }, labels.slice(2), labels.slice(2)],
        ['a line of another unit\'s, whose conditions keep none of it', AS_EDITIONS, { op: 'sum', rows: { doc: [...RECEIVED.labelled, ...RECEIVED.oneLabel], ...lots, cell: { Lot: 'Lot 61' } } }, RECEIVED.oneLabel, [taken]],
    ];
    try {
        for (const [name, read, call, of, by] of cases) {
            const [versions, writes] = [new Set<string>(), new Set<string>()];
            const reply = await answered(privateTool(depsOf(computeDouble(RN), { read, onFragments: (some) => {
                for (const [document, version, write, ...writer] of placesIn(some)) { versions.add(`${document}:${version}`); if (write !== null) writes.add(write); assert.deepEqual(writer, ['subject', WREN, 'person'], name); }
            }, onMadeOf: (lines) => { for (const [document, version] of lines.versions) versions.add(`${document}:${version}`); for (const write of lines.writes) writes.add(write); } }), ledgerOf(), call));
            assert.deepEqual(reply, await answered(privateTool(depsOf(computeDouble(RN), { read }), ledgerOf(), call)), `${name}: its reply the same, told or not`);
            assert.deepEqual([[...versions].sort(), [...writes].sort()], [at(of).sort(), by.map((id) => writeOf.get(id)!).sort()], `${name}: ${JSON.stringify(reply)}`);
        }
    } finally {
        await s.sql`UPDATE core.passages SET tier3_ns = NULL WHERE project_id = ${PROJECT} AND document_id = ANY(${mine})`;
        await s.sql`DELETE FROM core.tier3_namespaces WHERE project_id = ${PROJECT} AND ns = ANY(${mine.map((id) => writeOf.get(id)!)})`;
    }
});

// @lesson -- red with the greatest or the least of plain numbers told by the first cells it took alone (private.ts, publicResult): a cell past them, an agent's, shown as the
// value of a reply that says nobody wrote it.
test('@lesson the greatest and the least of plain numbers are told as the cells they are, by each line that holds them, past the first cells shown; a sum by those cells alone', async () => {
    await editionsSpace();
    const tolls = documentId(0x520);
    await writeDocument({ id: tolls, owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value'], ...Array.from({ length: 9 }, (_, k) => [`Lot ${300 + k}`, String(20 + k)])], ns: null });
    const [most, least, mostToo] = [documentId(0x521), documentId(0x522), documentId(0x523)];
    for (const [id, value] of [[most, '99'], [least, '3'], [mostToo, '99']] as const) await writeDocument({ id, owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value'], [`Lot ${value}`, value]], ns: null });
    for (const [op, value, by] of [['max', 99, [most, mostToo]], ['min', 3, [least]], ['sum', 20 * 9 + 36 + 99 + 3 + 99, []]] as const) {
        const told = new Set<string>();
        const reply = await answered(privateTool(depsOf(computeDouble(RN), { read: AS_EDITIONS, onFragments: (some) => { for (const [document] of placesIn(some)) told.add(document); } }), ledgerOf(),
            { op, rows: { doc: [tolls, most, least, mostToo], value: 'Value' } }));
        assert.equal(reply.value, value, `the control: ${op}`);
        assert.deepEqual([...told].sort(), [tolls, ...by].sort(), op);
    }
});

// @lesson -- red with the write of each line a computation counts looked up, told of or not (storeReads.ts, readLinesAsRows): a count of the lines of some hundreds of thousands of
// documents past its statement's time, and its turn refused.
test('@lesson a count of lines reads no passage for the write of one it only counts, however many they are; a sum reads that of each line it takes the value of, once', async () => {
    await editionsSpace();
    const lines = Array.from({ length: 12 }, (_, k) => documentId(0x510 + k));
    for (const [k, id] of lines.entries()) await writeDocument({ id, owner: WREN, space: EDITIONS, published: true, table: [['Lot', 'Value'], [`Lot ${200 + k}`, String(k)]], ns: null });
    type Ran = { readonly 'Relation Name'?: string; readonly 'Actual Loops'?: number; readonly Plans?: readonly Ran[] };
    const passagesRead = (step: Ran): number => (step['Relation Name'] === 'passages' ? step['Actual Loops'] ?? 0 : 0) + (step.Plans ?? []).reduce((n, child) => n + passagesRead(child), 0);
    /** How many times the statement that reads the lines of `call` read a passage. */
    const read = async (call: Record<string, unknown>) => {
        const sent = await sentAllBy(s, async (db) => answered(privateTool(depsOf(computeDouble(RN), { db, read: AS_EDITIONS, onFragments: () => {}, onMadeOf: () => {} }), ledgerOf(), call)));
        const [lines, ...more] = sent.filter(({ sql }) => sql.includes('table_lines'));
        assert.equal(more.length, 0, 'the control: one statement reads the lines');
        const [ran] = await s.sql.unsafe(`EXPLAIN (ANALYZE, COSTS OFF, TIMING OFF, FORMAT JSON) ${lines!.sql}`, lines!.params as never[]);
        return passagesRead((ran!['QUERY PLAN'] as Array<{ readonly Plan: Ran }>)[0]!.Plan);
    };
    for (const some of [lines.slice(0, 3), lines]) {
        assert.equal(await read({ op: 'count', rows: { doc: some, cell: { Lot: some.map((_, k) => `Lot ${200 + k}`) } } }), 0, `a count of ${some.length} lines`);
        assert.equal(await read({ op: 'sum', rows: { doc: some, value: 'Value' } }), some.length, `the control: a sum of ${some.length}`);
    }
});

/** A plan's node, as EXPLAIN's JSON writes it, as far as the lesson below reads it. */
type PlanNode = { readonly 'Node Type': string; readonly 'Subplan Name'?: string; readonly 'One-Time Filter'?: string; readonly Plans?: readonly PlanNode[] };
/** The nodes of the subplan `name` names -- a CTE's --, its own subplans left out. */
function nodesOf(plan: PlanNode, name: string): PlanNode[] {
    const own = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).filter((child) => child['Subplan Name'] === undefined).flatMap(own)];
    if (plan['Subplan Name'] === name) return own(plan);
    return (plan.Plans ?? []).flatMap((child) => nodesOf(child, name));
}

// @lesson -- red with a read of lines that asks no unit ranking its lines for a unit and handing them to the kernel (storeReads.ts,
// readLinesAsRows): a cost on every sum and count no unit names. Where a unit is asked, its window and its units' fronts; where none is,
// neither, the fronts reading no line.
test('@lesson the lines read with no unit asked rank no line for a unit and hand none to the kernel; with a unit asked, both', async () => {
    await editionsSpace();
    const planOf = async (unit: boolean) => {
        const sent = await sentBy(s, (db) => readLinesAsRows(db, { ...AS_EDITIONS, day: '2027-06-01', documentIds: [...RECEIVED.once], value: { names: ['Value'] },
            ...(unit ? { unit: { names: ['Lot'] } } : {}) }));
        const [row] = await s.sql.unsafe(`EXPLAIN (COSTS OFF, FORMAT JSON) ${sent.sql}`, sent.params as never[]);
        return (row!['QUERY PLAN'] as Array<{ Plan: PlanNode }>)[0]!.Plan;
    };
    const windows = (nodes: readonly PlanNode[]) => nodes.filter((node) => node['Node Type'] === 'WindowAgg').length;
    const shut = (nodes: readonly PlanNode[]) => nodes.some((node) => node['One-Time Filter'] === 'false');
    const none = await planOf(false);
    assert.deepEqual([windows(nodesOf(none, 'CTE candidates')), shut(nodesOf(none, 'CTE fronts'))], [0, true], 'no unit asked: no rank, the kernel handed no line');
    const asked = await planOf(true);
    assert.deepEqual([windows(nodesOf(asked, 'CTE candidates')) > 0, shut(nodesOf(asked, 'CTE fronts'))], [true, false], 'a unit asked');
});

// @lesson -- red with a computation's rows in their documents' ids' order (storeReads.ts, readLinesAsRows): of two documents valuing a lot
// alike, received once and again in one order, the highest is the line of the document whose id sorts first, one receipt's and then the other's.
test('@lesson a computation takes its rows in their documents\' receipt order: of two lines valued alike, a selection keeps the first received, whatever ids were minted', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    for (const [first, second] of [RECEIVED.tiedOnce, RECEIVED.tiedAgain]) {
        const top = await answered(privateTool(depsOf(masker, { read: AS_EDITIONS }), ledgerOf(), { op: 'argmax', rows: { doc: [second, first], value: 'Value' } }));
        assert.deepEqual([top.public, (top.rows as Reply[]).map((row) => row.id)], [true, [`${first}/1/2`]], `received ${first} then ${second}`);
    }
    assert.equal(masker.requests.length, 0);
});

/** A later version of a document received and never committed, open with a page unsent or its first stage refused: its receipt's ticket the newest. */
async function receivedNotCommitted(documentId: string, open: boolean) {
    await s.sql`UPDATE core.documents SET received_version = received_version + 1, received_ticket = pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass),
        open_version = ${open ? hex(0x4ee, 32) : null}, open_pages = ${open ? 1 : 0} WHERE project_id = ${PROJECT} AND document_id = ${documentId}`;
}

// @lesson -- red with a computation's lines ordered by their documents' newest receipt (storeReads.ts, readLinesAsRows, the page's order by
// version_ticket): a version received and not committed moved its document after one received since.
test('@lesson a computation takes its lines in the order their versions were received as each first stage committed it: a later version received and not committed, open or refused, moves no document', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const [first, second] = RECEIVED.uncommitted;
    const kept = async () => (await answered(privateTool(depsOf(masker, { read: AS_EDITIONS }), ledgerOf(), { op: 'argmax', rows: { doc: [second, first], value: 'Value' } })));
    assert.deepEqual(((await kept()).rows as Reply[]).map((row) => row.id), [`${first}/1/2`], 'the control: the first received kept of two alike');
    for (const open of [true, false]) {
        await receivedNotCommitted(first, open);
        assert.deepEqual(((await kept()).rows as Reply[]).map((row) => row.id), [`${first}/1/2`], open ? 'a version open on it' : 'a version its first stage refused');
    }
    assert.equal(masker.requests.length, 0);
});

// @lesson -- red with the lines a computation takes past LINES_AS_ROWS_MOST taken in any order but their versions' (storeReads.ts,
// readLinesAsRows): the line of the document received second stood among the 2,001 the read takes.
test('@lesson past the 2,000 lines a computation reads, the 2,001 it takes follow the order their versions were received: the first document\'s alone, whatever receipt came since; the second\'s first once its version is the earlier', async () => {
    await editionsSpace();
    const [first, second] = RECEIVED.past;
    const taken = async () => {
        const { rows, counts } = await readLinesAsRows(s.db, { ...AS_EDITIONS, documentIds: [second, first], value: { names: ['Count'] }, day: '2026-12-13' });
        return [rows.length, counts.taken, [...new Set(rows.map((r) => r.documentId))]];
    };
    assert.deepEqual(await taken(), [LINES_AS_ROWS_MOST + 1, 2_002, [first]], 'every line counted, the first document\'s 2,001 taken');
    await receivedNotCommitted(first, false);
    assert.deepEqual(await taken(), [LINES_AS_ROWS_MOST + 1, 2_002, [first]], 'a later receipt of the first, never committed, turns nothing');
    await s.sql`UPDATE core.documents SET version_ticket = (SELECT pg_catalog.max(d.received_ticket) + 1 FROM core.documents d) WHERE project_id = ${PROJECT} AND document_id = ${first}`;
    assert.deepEqual(await taken(), [LINES_AS_ROWS_MOST + 1, 2_002, [second, first]], 'the first\'s version committed after the second\'s: the second\'s line taken first');
});

// @lesson -- red with a unit named only where its values differ (storeReads.ts, readLinesAsRows, `relabelled`; private.ts, linesOf): the
// line of the buyer stated last taken, the other buyer unnamed; and red with a superseded value said as the unit's one value under another label.
test('@lesson a computation names the unit of one value whose lines show other labels, each line with its labels and what it holds -- taken, the same value, or one the taken superseded --, the one taken first; one under one label names none', async () => {
    await editionsSpace();
    const masker = computeDouble(RN);
    const said = async (docs: readonly string[]) => ((await answered(privateTool(depsOf(masker, { read: AS_EDITIONS }), ledgerOf(),
        { op: 'sum', rows: { doc: [...docs], value: 'Value', distinct: 'Lot', label: 'Buyer' } }))).lines as Record<string, Reply>).rows!;
    const [earlier, later] = RECEIVED.labelled;
    const lines = await said(RECEIVED.labelled);
    assert.deepEqual([lines.lines_taken, lines.units_stated_twice], [1, undefined], 'one value: the latest stated line taken, no unit stated twice');
    assert.deepEqual(lines.units_labelled_twice, [{ unit: 'Lot 60', lines: [
        { document: later, table: 1, line: 2, value: '7', day: null, labels: ['Ardent Mill'], holds: 'taken' },
        { document: earlier, table: 1, line: 2, value: '7', day: null, labels: ['Quarry Hall'], holds: 'same' },
    ] }]);
    assert.match(String(lines.labelled_note), /^units_labelled_twice: a unit of one value whose lines show other labels/u);
    const [newer, older] = RECEIVED.superseded;
    const superseded = await said(RECEIVED.superseded);
    assert.deepEqual([superseded.lines_taken, superseded.units_stated_twice], [1, undefined], 'the later year\'s value taken, none stated twice');
    assert.deepEqual((superseded.units_labelled_twice as Array<{ lines: Array<Record<string, unknown>> }>)[0]!.lines.map((line) => [line.document, line.value, line.labels, line.holds]),
        [[newer, '7', ['South'], 'taken'], [older, '3', ['North'], 'superseded']], 'the earlier value said superseded, never the unit\'s');
    const one = await said(RECEIVED.oneLabel);
    assert.deepEqual([one.lines_taken, one.units_labelled_twice, one.labelled_note], [1, undefined, undefined], 'one label: none named');
    assert.equal(masker.requests.length, 0);
});

test('@lesson the rows of table lines past their cap are refused, their number said: narrow them; at the cap they are read', async () => {
    const masker = computeDouble(RN);
    const tool = (call: unknown) => privateTool(depsOf(masker), ledgerOf(), call);
    assert.match(await refusal(tool({ op: 'sum', rows: { doc: D.long, value: 'Count' } })),
        /^the lines of "rows" are 2,001, past the 2,000 a computation reads: narrow them/);
    const capped = await answered(tool({ op: 'sum', rows: { doc: D.long, value: 'Count', skip: [2] } }));
    assert.deepEqual([capped.value, capped.public, ((capped.lines as Reply).rows as Reply).lines_taken], [COMPUTE_MOST, true, COMPUTE_MOST]);
    assert.deepEqual((await answered(tool({ op: 'count', rows: { doc: D.long } }))).value, COMPUTE_MOST + 1, 'a count of lines no value is read of has no cap');
    assert.equal(masker.requests.length, 0);
});

// ------------------------------------------------------------------------------------------------------------- the material

test('@lesson the writes the masker is handed are those the plan\'s tags name, of rows the reader may read: a page\'s, a brief\'s, a record\'s; the question\'s own needs none', async () => {
    const masker = computeDouble(RN);
    await answered(privateTool(depsOf(masker), ledgerOf(), { op: 'sum', values: [A23(1), AMOUNT(NS.brief, 1), AMOUNT(NS.record, 2), `-${AMOUNT(NS.question, 1)}`, '3'] }));
    const [request] = masker.requests;
    assert.deepEqual(request!.writes.map((w) => [w.namespace, w.space, w.memoryId, w.dictionary.length]).sort(),
        [[NS.y2023, SPACE, family(NS.y2023), 2], [NS.brief, SPACE, family(NS.brief), 1], [NS.record, SPACE, family(NS.record), 1]].sort());
    assert.deepEqual(request!.writes.find((w) => w.namespace === NS.y2023)!.dictionary, [piece(0, 1), piece(0, 2)].map((b) => b.toString('base64url')), 'every piece, in order');
    // The wraps of each piece's Space and epoch, retired or in service; none of an epoch no piece is under, none of another Space.
    const key = (w: WireWrap) => `${w.space}/${w.counter}/${w.purpose}/${w.kid}`;
    assert.deepEqual(request!.sourceKeys.map(key).sort(), WRAPS.filter((w) => w.space === SPACE && w.counter < 2).map((w) => key(w as WireWrap)).sort());
});

test('@lesson a tag of a write no row the reader may read names is refused, the masker never handed it: another writer\'s own, another Space\'s, a write of another Space a readable page names', async () => {
    const masker = computeDouble(RN);
    const tool = (call: unknown) => privateTool(depsOf(masker), ledgerOf(), call);
    for (const ns of [NS.fern, NS.elsewhere, NS.cross]) {
        assert.equal(await refusal(tool({ op: 'sum', values: [A23(1), AMOUNT(ns, 1)] })), '"values" at place 1, from 0, holds a tag that stands in nothing this reader may read', ns);
    }
    // Of two tags of one write, the first's place.
    assert.equal(await refusal(tool({ op: 'sum', values: [A23(1), AMOUNT(NS.fern, 1), AMOUNT(NS.fern, 2)] })), '"values" at place 1, from 0, holds a tag that stands in nothing this reader may read');
    // As rows too: the write of another Space that a page the reader reads names, its tag read off the cell.
    assert.equal(await refusal(tool({ op: 'sum', rows: { doc: D.cross, value: 'Value' } })), 'a cell of the lines of "rows" holds a tag that stands in nothing this reader may read');
    assert.equal(masker.requests.length, 0);
    // The control: the writer of the first reads it, and the masker is handed it.
    await answered(privateTool(depsOf(masker, { read: { reader: subject(FERN), scope: { projectId: PROJECT, clusterIds: [SPACE] } } }), ledgerOf(),
        { op: 'sum', values: [AMOUNT(NS.fern, 1)] }));
    assert.deepEqual(masker.requests.at(-1)!.writes.map((w) => w.namespace), [NS.fern]);
});

// @lesson -- red with a plan reading every amount's tag its text holds (private.ts, planTool): a plan reads the writes its steps' operands
// name; a tag in a listed row's label, which no operation reads, names none, and one of a write the reader may not read refuses nothing.
test('@lesson a plan reads the writes its operands name alone: a tag in a listed row\'s label names no write, nor refuses one the reader may not read', async () => {
    const handed: PlanComputeRequest[] = [];
    const masker: PlanDeps['masker'] = {
        planCompute: async (request) => {
            handed.push(request);
            return { results: request.steps.map(({ step }) => ({ step, handle: `[RESULT_${RN}_${step}]`, kind: 'number' as const, of: 1 })) };
        },
    };
    const deps: PlanDeps = {
        db: s.db, read: AS_QUILL, workspace: PROJECT, computation: { continuation: 'cap.header.body.tag', results: RN }, currentEpoch: 2, masker,
        signal: new AbortController().signal, budgetMs: () => 5_000, now: Date.now,
    };
    const { reply } = await planTool(deps, { steps: [{ op: 'sum', rows: [{ id: 'a', label: `paid by ${AMOUNT(NS.fern, 1)}`, value: A23(1) }] }] });
    assert.ok(!('error' in reply), JSON.stringify(reply));
    assert.deepEqual(handed.map((request) => request.writes.map((write) => write.namespace)), [[NS.y2023]]);
});

// @lesson -- an opened plan's steps carry no completeness of their own: a step reads every line its filters pass -- past what any page of
// the census shows -- or the plan is refused; a public step's rows past its own reply's characters are shown in part, their number said,
// and a later step that names them is refused until it names its rows anew, never computed on the part shown.
test('@lesson an opened plan\'s step reads its lines whole or is refused; rows its own reply shows in part come with their total, and a later step naming them is refused', async () => {
    const deps: PlanDeps = {
        db: s.db, read: AS_QUILL, workspace: PROJECT, computation: { continuation: 'cap.header.body.tag', results: RN }, currentEpoch: 2,
        masker: { planCompute: async () => { throw new Error('no value is computed here'); } }, signal: new AbortController().signal, budgetMs: () => 5_000, now: Date.now,
    };
    const lines = { doc: D.long, value: 'Count', skip: [2] };
    const { reply } = await planTool(deps, { steps: [{ op: 'filter', rows: lines, cmp: 'gte', threshold: 1 }, { op: 'count', rows: lines }] });
    assert.ok(!('error' in reply), JSON.stringify(reply));
    const [kept, counted] = reply.steps as unknown as readonly Reply[];
    assert.equal(((counted!.lines as Reply).rows as Reply).lines_taken, COMPUTE_MOST, 'every line its filters pass');
    assert.equal(counted!.value, COMPUTE_MOST);
    assert.deepEqual([kept!.rows_total, (kept!.rows as unknown[]).length < COMPUTE_MOST, 'complete' in kept!], [COMPUTE_MOST, true, false], 'shown in part, its total said');
    const named = await planTool(deps, { steps: [{ op: 'filter', rows: lines, cmp: 'gte', threshold: 1 }, { op: 'count', rows: { step: 1 } }] });
    assert.match(String((named.reply as { error?: string }).error), /^step 2: "rows" names step 1, whose rows are past a reply's characters: name its rows anew$/u);
    const past = await planTool(deps, { steps: [{ op: 'sum', rows: { doc: D.long, value: 'Count' } }] });
    assert.match(String((past.reply as { error?: string }).error), /^step 1: the lines of "rows" are 2,001, past the 2,000 a computation reads/u);
});

// ------------------------------------------------------------------------------------------------------------- the masker's call

test('@lesson the masker\'s call: the workspace, the continuation, the sealing, the writes and their wraps, the results the plan names, the next number, the plan by its form', async () => {
    const masker = computeDouble(RN);
    const ledger = ledgerOf();
    const controller = new AbortController();
    const deps = depsOf(masker, { signal: controller.signal });
    const tool = (call: unknown) => privateTool(deps, ledger, call);
    const first = await answered(tool({ op: 'filter', rows: { doc: D.y2023, value: 'Value' }, cmp: 'gte', threshold: '500' }));
    assert.equal(first.result, handle(1));
    const [request] = masker.requests;
    assert.deepEqual({ ...request!, writes: request!.writes.map((w) => w.namespace), sourceKeys: request!.sourceKeys.length, plan: undefined }, {
        workspace: PROJECT, continuation: 'cap.header.body.tag', currentEpoch: 2, epochKeys: SEALING, sourceKeys: 1, writes: [NS.y2023], results: [], counter: 1, plan: undefined,
    });
    assert.deepEqual(request!.plan, { op: 'filter', rows: { listed: handed(masker) }, cmp: 'gte', threshold: '500' });
    assert.deepEqual(masker.budgets, [5_000], 'the budget in whole milliseconds');
    // Chained: the handles named, each result handed as the masker answered it, the sealing's wraps among the keys that open them.
    await answered(tool({ op: 'top', rows: handle(1), n: 2 }));
    await answered(tool({ op: 'count', rows: handle(2) }));
    await answered(tool({ op: 'compare', a: A23(1), cmp: 'gt', b: handle(3) }));
    const chosen = await answered(tool({ op: 'choose', condition: handle(4), when_true: handle(1), when_false: handle(2) }));
    assert.deepEqual([chosen.kind, chosen.of], ['rows', 4]);
    const [, top, count, compare, choose] = masker.requests;
    assert.deepEqual(top!.plan, { op: 'top', rows: { result: handle(1) }, n: 2 });
    assert.deepEqual(top!.results, [ledger.results.get(handle(1))]);
    assert.deepEqual(top!.writes, []);
    assert.deepEqual(top!.sourceKeys, SEALING);
    assert.deepEqual(count!.plan, { op: 'aggregate', fn: 'count', rows: { result: handle(2) } });
    assert.deepEqual(compare!.plan, { op: 'compare', a: A23(1), cmp: 'gt', b: handle(3) });
    assert.deepEqual(choose!.plan, { op: 'choose', condition: handle(4), whenTrue: handle(1), whenFalse: handle(2) });
    assert.deepEqual(choose!.results.map((r) => r.handle), [handle(4), handle(1), handle(2)]);
    assert.deepEqual(masker.requests.map((r) => r.counter), [1, 2, 3, 4, 5]);
    assert.deepEqual([...ledger.results.keys()], [1, 2, 3, 4, 5].map(handle));
    const match = await answered(tool({ op: 'match', left: { doc: D.y2023, value: 'Value' }, right: { doc: D.y2024, value: 'Amount' } }));
    assert.deepEqual([match.kind, match.of, Object.keys(match.lines as Reply)], ['rows', 4, ['left', 'right']]);
});

test('@lesson the reply is the handle, its kind, its input\'s size, what was read of table lines and the note: never the sealed result nor a value', async () => {
    const masker = computeDouble(RN, new Map([[A23(1), 100], [A23(3), 900]]));
    const ledger = ledgerOf();
    const reply = await answered(privateTool(depsOf(masker), ledger, { op: 'filter', rows: listed(['a', 'A', A23(1)], ['b', 'B', A23(3)]), cmp: 'gte', threshold: '500' }));
    assert.deepEqual(reply, { result: handle(1), kind: 'rows', of: 2, note: 'you never see what a result holds: cite its handle where its content belongs' });
    const sealed = ledger.results.get(handle(1))!;
    assert.deepEqual(openedByTheDouble(sealed), { rows: [{ id: 'b', value: 900 }] }, 'the ledger keeps the result as the masker sealed it');
    assert.equal(JSON.stringify(reply).includes(sealed.sealed), false);
});

test('@lesson an answer of a size, a kind or a number other than its form\'s is the masker\'s failure, thrown, never a reply: a selection\'s size reaches no model', async () => {
    const masker = computeDouble(RN, new Map([[A23(1), 100], [A23(3), 900]]));
    masker.behaviour = 'selection-size';
    const ledger = ledgerOf();
    await assert.rejects(privateTool(depsOf(masker), ledger, { op: 'filter', rows: listed(['a', 'A', A23(1)], ['b', 'B', A23(3)]), cmp: 'gte', threshold: '500' }), MaskerUnavailable);
    assert.equal(ledger.results.size, 0);
    // A handle of another number than the request's next, and a kind other than the form's.
    masker.behaviour = 'answer';
    const skewed = (change: (answer: SealedResult) => SealedResult): Pick<MaskerChannel, 'compute'> => ({
        compute: async (request, ...rest) => change(await masker.compute(request, ...rest)),
    });
    for (const change of [(a: SealedResult) => ({ ...a, handle: handle(9) }), (a: SealedResult) => ({ ...a, kind: 'boolean' as const })]) {
        await assert.rejects(privateTool(depsOf(skewed(change)), ledger, { op: 'sum', values: [A23(1)] }), MaskerUnavailable);
    }
    assert.equal(ledger.results.size, 0);
});

test('@lesson the masker\'s refusal or its absence ends the call as the route ends one: thrown, never an error a model reads, the ledger unchanged', async () => {
    for (const behaviour of ['plan_malformed', 'capability_expired', 'deadline_passed', 'unavailable'] as const) {
        const masker = computeDouble(RN);
        masker.behaviour = behaviour;
        const ledger = ledgerOf();
        const thrown = await privateTool(depsOf(masker), ledger, { op: 'sum', values: [A23(1)] }).then((reply) => reply, (error: unknown) => error);
        assert.ok(thrown instanceof (behaviour === 'unavailable' ? MaskerUnavailable : MaskerRefused), `${behaviour}: ${JSON.stringify(thrown)}`);
        assert.equal(ledger.results.size, 0);
    }
    // The request's time gone before the call: the route's deadline, no call made.
    const masker = computeDouble(RN);
    const late = await privateTool(depsOf(masker, { budgetMs: () => 0.5 }), ledgerOf(), { op: 'sum', values: [A23(1)] }).then((reply) => reply, (error: unknown) => error);
    assert.ok(late instanceof MaskerRefused && late.refusal === 'deadline_passed');
    assert.equal(masker.requests.length, 0);
});

// ------------------------------------------------------------------------------------------------------------- non-interference

/** Two worlds of the same tags, their values other: every amount of each edition and of the question, other numbers, other orders. */
const TAGS_OF_THE_WORLD = [A23(1), A23(2), A23(3), A24(1), A24(2), AMOUNT(NS.brief, 1), AMOUNT(NS.record, 1), AMOUNT(NS.question, 1)];
const WORLDS = [
    new Map(TAGS_OF_THE_WORLD.map((tag, i) => [tag, [100, 900, 0, 250, -40, 7, 1_000, 3][i]!])),
    new Map(TAGS_OF_THE_WORLD.map((tag, i) => [tag, [900, 100, 5_000, -3, 12, 0, 2, 999][i]!])),
] as const;

/** Every operation, the rows of table lines among them, and chains that name the handles the calls before them returned. */
const SEQUENCE: unknown[] = [
    { op: 'sum', values: [A23(1), A23(3)] }, { op: 'difference', values: [A23(1), '-12', A24(1)] }, { op: 'ratio', values: [A23(1), A23(3)] },
    { op: 'percent_change', values: [A24(1), A24(2)] }, { op: 'abs', values: [`-${A23(2)}`] }, { op: 'product', values: [A23(1), '2'] },
    { op: 'min', values: [AMOUNT(NS.question, 1), A23(1)] }, { op: 'max', values: [AMOUNT(NS.brief, 1), AMOUNT(NS.record, 1)] },
    { op: 'filter', rows: { doc: [D.y2023, D.y2024], value: ['Value', 'Amount'] }, cmp: 'gte', threshold: '500' },
    { op: 'count', rows: handle(9) }, { op: 'top', rows: handle(9), n: 2 }, { op: 'sum', rows: handle(11) }, { op: 'mean', rows: handle(9) },
    { op: 'bottom', rows: { doc: D.y2023, value: -1, distinct: 'Lot' }, n: 1 }, { op: 'argmax', rows: { doc: [D.y2023, D.y2024], value: ['Value', 'Amount'], distinct: 'Lot' } },
    { op: 'argmin', rows: listed(['a', 'A', A23(1)], ['b', 'B', A23(3)]) }, { op: 'sort', rows: handle(9), order: 'desc' },
    { op: 'compare', a: handle(1), cmp: 'gt', b: A24(1) }, { op: 'choose', condition: handle(18), when_true: handle(1), when_false: handle(2) },
    { op: 'match', left: { doc: D.y2023, value: 'Value' }, right: { doc: D.y2024, value: 'Amount' } }, { op: 'count', rows: handle(20) },
    { op: 'filter', rows: handle(20), cmp: 'lt', threshold: handle(12) },
    // Refusals and public answers among them, which say only what the form says.
    { op: 'sum', values: [AMOUNT(NS.fern, 1)] }, { op: 'sum', values: [handle(99)] }, { op: 'count', rows: { doc: D.y2023 } }, { op: 'sum', values: ['1', 2] },
];

/** The tool of a world: a fresh ledger, the double on that world's values; `variant` adds to each reply what a leak would. */
function worldTool(values: ReadonlyMap<string, number>, variant?: (reply: unknown, ledger: ResultLedger) => unknown): Tool {
    const masker = computeDouble(RN, values);
    const ledger = ledgerOf();
    return async (call) => {
        const reply = await privateTool(depsOf(masker), ledger, call);
        return variant === undefined ? reply : variant(reply, ledger);
    };
}

test('@lesson non-interference at the core: two worlds of other values under the same tags, the same calls, every reply\'s bytes the same; the instrument sees a channel that carries a selection', async () => {
    const [a, b] = [await repliesOf(worldTool(WORLDS[0]), SEQUENCE), await repliesOf(worldTool(WORLDS[1]), SEQUENCE)];
    assert.equal(firstDifference(a, b), -1, `the replies part at call ${firstDifference(a, b)}: ${a[firstDifference(a, b)]} / ${b[firstDifference(a, b)]}`);
    assert.ok(a.filter((reply) => reply.includes('"result"')).length >= 16, 'the masker answered most of them');
    assert.ok(a.some((reply) => reply.includes('"error"')) && a.some((reply) => reply.includes('"public":true')), 'refusals and public answers among them');
    // The positive controls: a reply that carries a filter's rows, or the selection's size, parts the two worlds.
    const carrying = (what: 'rows' | 'size') => (reply: unknown, ledger: ResultLedger) => {
        const result = (reply as { result?: string }).result;
        const opened = result === undefined ? null : openedByTheDouble(ledger.results.get(result)!);
        if (opened === null || !('rows' in opened)) return reply;
        return { ...(reply as object), ...(what === 'rows' ? { rows: opened.rows.map((row) => row.id) } : { selected: opened.rows.length }) };
    };
    for (const what of ['rows', 'size'] as const) {
        const [x, y] = [await repliesOf(worldTool(WORLDS[0], carrying(what)), SEQUENCE), await repliesOf(worldTool(WORLDS[1], carrying(what)), SEQUENCE)];
        assert.notEqual(firstDifference(x, y), -1, `the variant that carries the selection's ${what} is seen`);
    }
});

test('@lesson non-interference at the core: a requester that chooses each call from the last reply\'s bytes makes the same 200 calls in both worlds, and reads the same bytes', async () => {
    const menu = (draw: () => number, handles: readonly string[]) => {
        const pick = <T>(xs: readonly T[]): T => xs[Math.floor(draw() * xs.length)]!;
        const operand = () => pick([...TAGS_OF_THE_WORLD, '250', ...(handles.length > 0 ? [pick(handles)] : [])]);
        const rows = () => pick<unknown>([{ doc: [D.y2023, D.y2024], value: ['Value', 'Amount'] }, { doc: D.y2023, value: -1, distinct: 'Lot' },
            listed(['a', 'A', A23(1)], ['b', 'B', A23(3)], ['c', 'C', '30']), ...(handles.length > 0 ? [pick(handles)] : [])]);
        return pick([
            () => ({ op: pick(['sum', 'mean', 'min', 'max', 'product']), values: [operand(), operand()] }),
            () => ({ op: pick(['ratio', 'percent_change', 'difference']), values: [operand(), operand()] }),
            () => ({ op: pick(['count', 'sum', 'mean', 'min', 'max']), rows: rows() }),
            () => ({ op: 'filter', rows: rows(), cmp: pick(['gt', 'gte', 'lt', 'lte', 'eq', 'ne']), threshold: operand() }),
            () => ({ op: pick(['top', 'bottom']), rows: rows(), n: 1 + Math.floor(draw() * 3) }),
            () => ({ op: pick(['argmax', 'argmin']), rows: rows() }),
            () => ({ op: 'sort', rows: rows(), order: pick(['asc', 'desc']) }),
            () => ({ op: 'compare', a: operand(), cmp: pick(['gt', 'lt', 'eq']), b: operand() }),
            () => ({ op: 'match', left: rows(), right: rows() }),
            () => ({ op: 'choose', condition: pick([...handles, handle(1)]), when_true: pick([...handles, handle(1)]), when_false: pick([...handles, handle(1)]) }),
        ])();
    };
    const [a, b] = [await chosenReplies(worldTool(WORLDS[0]), menu, 200, 20261120), await chosenReplies(worldTool(WORLDS[1]), menu, 200, 20261120)];
    assert.equal(firstDifference(a.replies, b.replies), -1, `the replies part at step ${firstDifference(a.replies, b.replies)}`);
    assert.deepEqual(a.calls, b.calls);
    assert.ok(new Set(a.calls.map((call) => (call as { op: string }).op)).size >= 15, 'every kind of operation drawn');
    assert.ok(a.replies.filter((reply) => reply.includes('"result"')).length >= 80, `the masker answered ${a.replies.filter((reply) => reply.includes('"result"')).length} of 200`);
    // The control: the same requester on a variant that carries the selection's size parts the two worlds.
    const sized = (reply: unknown, ledger: ResultLedger) => {
        const result = (reply as { result?: string }).result;
        const opened = result === undefined ? null : openedByTheDouble(ledger.results.get(result)!);
        return opened !== null && 'rows' in opened ? { ...(reply as object), selected: opened.rows.length } : reply;
    };
    const [x, y] = [await chosenReplies(worldTool(WORLDS[0], sized), menu, 200, 20261120), await chosenReplies(worldTool(WORLDS[1], sized), menu, 200, 20261120)];
    assert.notEqual(firstDifference(x.replies, y.replies), -1, 'the variant that carries the selection\'s size is seen');
});

// ------------------------------------------------------------------------------------------------------------- the computation's counts

/** A Space of its own for the counts' lessons: MAX_COMPUTE_WRITES lots, each a page and a line naming its own write's fee. */
const COUNTED = 'space-counted';
const AS_COUNTED: StoreRead = { reader: subject(QUILL), scope: { projectId: PROJECT, clusterIds: [COUNTED] } };
const lotNs = (k: number) => `cd${hex(k, 14)}`;
const fees = (n: number) => Array.from({ length: n }, (_, k) => AMOUNT(lotNs(k), 1));
/** A table whose fees name one write more than a computation reads. */
const ONE_MORE = documentId(0x200);
let counted: Promise<void> | null = null;

/** The Space's lots, written once: each write one short piece of a dictionary, each named by its lot's page. */
function countedSpace(): Promise<void> {
    counted ??= (async () => {
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${COUNTED}, 'Counted')`;
        for (let k = 0; k < MAX_COMPUTE_WRITES; k++) {
            const ns = lotNs(k);
            await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: PROJECT, ns, owner_kind: 'family', cluster_id: COUNTED, memory_id: family(ns), masked_by: 'TEST' })}`;
            await s.sql`INSERT INTO core.family_tier3_dictionaries ${s.sql({ project_id: PROJECT, ns, piece: 1, piece_count: 1, cluster_id: COUNTED, memory_id: family(ns), ciphertext: piece(2, 1) })}`;
            await writeDocument({ id: documentId(0x100 + k), owner: WREN, space: COUNTED, published: true, table: [['Lot', 'Fee'], [`Lot ${k}`, AMOUNT(ns, 1)]], ns });
        }
        await writeDocument({ id: ONE_MORE, owner: WREN, space: COUNTED, published: true, table: [['Lot', 'Fee'], ...fees(MAX_COMPUTE_WRITES + 1).map((fee, k) => [`Lot ${k}`, fee])], ns: null });
    })();
    return counted;
}

/** A Space of its own of MAX_COMPUTE_WRITES lots whose writes are long as stored: each HEAVY_PIECES pieces as long as a piece may be. */
const HEAVY = 'space-heavy';
const AS_HEAVY: StoreRead = { reader: subject(QUILL), scope: { projectId: PROJECT, clusterIds: [HEAVY] } };
const heavyNs = (k: number) => `ce${hex(k, 14)}`;
/** Sixteen pieces a write: beside them, two lists of rows at their most fit one call in letters, and pass it in six-byte characters. */
const HEAVY_PIECES = 16;
let heavy: Promise<void> | null = null;

/** The heavy Space's lots, written once, each its page naming its write. */
function heavySpace(): Promise<void> {
    heavy ??= (async () => {
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${HEAVY}, 'Heavy')`;
        for (let k = 0; k < MAX_COMPUTE_WRITES; k++) {
            const ns = heavyNs(k);
            await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: PROJECT, ns, owner_kind: 'family', cluster_id: HEAVY, memory_id: family(ns), masked_by: 'TEST' })}`;
            await s.sql`INSERT INTO core.family_tier3_dictionaries ${s.sql(Array.from({ length: HEAVY_PIECES }, (_, i) => ({
                project_id: PROJECT, ns, piece: i + 1, piece_count: HEAVY_PIECES, cluster_id: HEAVY, memory_id: family(ns), ciphertext: piece(2, i + 1, DICTIONARY_BLOB_MAX_BYTES),
            })))}`;
            await writeDocument({ id: documentId(0x400 + k), owner: WREN, space: HEAVY, published: true, table: [['Lot', 'Fee'], [`Lot ${k}`, AMOUNT(ns, 1)]], ns });
        }
    })();
    return heavy;
}

/** What a call naming `n` writes past the bound is told: their number, and how to compute on them. */
const writesPast = (n: number) => `the values it names are of ${n} writes (a tag's 16 hex digits after its type name its write), past the ${MAX_COMPUTE_WRITES} one `
    + `computation reads: compute on the values of at most ${MAX_COMPUTE_WRITES} writes a call, then on their results`;

// @lesson -- red with the writes' count left out of a computation (private.ts, writesWithin): a call naming 65 writes reads each one's
// dictionary and hands them to the masker, a body whose bytes follow their values.
test('@lesson a computation names at most MAX_COMPUTE_WRITES writes: past them refused by their number alone, its own tags before any statement, its lines\' before any write is read; the masker never handed it', async () => {
    await countedSpace();
    const masker = computeDouble(RN);
    const { db, asked } = watched();
    const tool = (call: unknown) => privateTool(depsOf(masker, { db, read: AS_COUNTED }), ledgerOf(), call);
    const past = MAX_COMPUTE_WRITES + 1;
    assert.equal(await refusal(tool({ op: 'sum', values: fees(past) })), writesPast(past));
    const rows = listed(...fees(past).map((fee, k): [string, string, unknown] => [`lot ${k}`, '', fee]));
    assert.equal(await refusal(tool({ op: 'filter', rows, cmp: 'gt', threshold: '5' })), writesPast(past));
    // Its own tags past the bound beside lines it names: refused before the lines are read.
    assert.equal(await refusal(tool({ op: 'match', left: rows, right: { doc: ONE_MORE, value: 'Fee' } })), writesPast(past));
    assert.equal(asked(), 0, 'no statement: the form\'s count alone');
    // A table whose fees name one write more: its lines read, as a count of them reads them, and no write.
    await answered(tool({ op: 'count', rows: { doc: ONE_MORE, value: 'Fee' } }));
    const lines = asked();
    assert.equal(await refusal(tool({ op: 'sum', rows: { doc: ONE_MORE, value: 'Fee' } })), writesPast(past));
    assert.equal(asked(), 2 * lines, 'the lines\' statements alone');
    assert.equal(masker.requests.length, 0);
    // The controls: at the bound, and the question's own tag, which names no write, beside it, every write handed to the masker.
    await answered(tool({ op: 'sum', values: [...fees(MAX_COMPUTE_WRITES), AMOUNT(NS.question, 1)] }));
    assert.equal(masker.requests.at(-1)!.writes.length, MAX_COMPUTE_WRITES);
});

// @lesson -- red with the writes' count before a count of rows (private.ts, privateTool): a count is public by its form, its listed rows'
// values read by nothing, and the count of the writes they name refuses it with a guidance that is false for it.
test('@lesson a count of listed rows whose values name more writes than a computation reads is answered in clear: no statement, no masker', async () => {
    const masker = computeDouble(RN);
    const { db, asked } = watched();
    const tool = (call: unknown) => privateTool(depsOf(masker, { db, read: AS_COUNTED }), ledgerOf(), call);
    const rows = listed(...fees(MAX_COMPUTE_WRITES + 1).map((fee, k): [string, string, unknown] => [`lot ${k}`, '', fee]));
    const reply = await answered(tool({ op: 'count', rows }));
    assert.deepEqual([reply.value, reply.public], [MAX_COMPUTE_WRITES + 1, true]);
    assert.deepEqual([asked(), masker.requests.length], [0, 0]);
});

// @lesson -- red with a computation's call counted short of its writes as stored, or each write at the most a dictionary takes
// (computeBounds.ts, computeCallCount): rows past the masker's body beside long writes reach it, or rows that fit are refused.
test('@lesson a computation\'s call counted before the masker, each write as stored: rows beside MAX_COMPUTE_WRITES writes of HEAVY_PIECES pieces, past what one call carries, refused; the same rows in letters, within it, handed on with every piece', async () => {
    await heavySpace();
    const masker = computeDouble(RN);
    const tool = (call: unknown) => privateTool(depsOf(masker, { read: AS_HEAVY }), ledgerOf(), call);
    // Two lists of COMPUTE_MOST rows, each id and label at their most, of a character JSON writes in six bytes or of a letter; each value a fee.
    const side = (at: string, text: string) => Array.from({ length: COMPUTE_MOST }, (_, i) => ({
        id: `${at}${i}`.padStart(ROW_ID_MOST_UNITS, text), label: text.repeat(ROW_LABEL_MOST_UNITS), value: AMOUNT(heavyNs(i % MAX_COMPUTE_WRITES), 1),
    }));
    const match = (text: string) => ({ op: 'match', left: side('l', text), right: side('r', text) });
    assert.equal(await refusal(tool(match('\u0001'))), `its rows and values, and the ${MAX_COMPUTE_WRITES} writes they name each counted as stored, `
        + 'are past what one call of the computation carries: narrow its rows, or compute it in parts, then on their results');
    assert.equal(masker.requests.length, 0, 'the masker never handed it');
    await answered(tool(match('x')));
    assert.equal(masker.requests.length, 1, 'the control: the same rows in letters, handed on');
    assert.deepEqual(masker.requests[0]!.writes.map((write) => write.dictionary.length), Array<number>(MAX_COMPUTE_WRITES).fill(HEAVY_PIECES));
});

// The agent's reads through its own tools on a store (agent.ts, tools.ts, reads.ts), in a project of their own: an answer is complete only
// where every set it rests on was read whole, a set being the conditions its tool handed the store -- a read on narrower or other
// conditions completes none of it, two spellings the store reads alike are one. An invented table of 61 Birch lines and one Amber, written
// as a third stage writes it; the completion is a double that hands back the agent's steps, as the masker hands back each call.
{
    const PROJECT = 'prj-agent-reads';
    const SPACE = 'space-agent-reads';
    const OWNER = 'reader-agent-reads';
    const DOC = `doc_${'0'.repeat(31)}1`;
    const READ: StoreRead = { reader: { kind: 'subject', subject: OWNER }, scope: { projectId: PROJECT, clusterIds: [SPACE] } };
    const TABLE = [['Code'], ...Array.from({ length: 61 }, () => ['Birch']), ['Amber']];

    /** The project's store: one user, one Space, one document whose table the reads read. */
    async function writeWorld(): Promise<void> {
        await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER})`;
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${PROJECT}, ${OWNER}, 'Invented')`;
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${PROJECT}, ${SPACE}, 'Invented')`;
        await s.sql`INSERT INTO core.documents ${s.sql({ project_id: PROJECT, cluster_id: SPACE, document_id: DOC, owner_kind: 'subject', owner_id: OWNER,
            source_doc: `pdf_${DOC.slice(-16)}`, received_version: 1 })}`;
        await s.sql.begin(async (tx) => {
            await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = received_ticket, speaker = 'person', source = 'document', source_fingerprint = ${createHash('sha256').update(DOC).digest('hex')}, erasure_mark = ${[1, 3, 0]},
                         records_mark = 0, coverage = ${tx.json({ 1: { lines: TABLE.length, numbered: 0, recorded: 0 } })},
                         records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
                         brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })}
                     WHERE project_id = ${PROJECT} AND document_id = ${DOC}`;
            await tx`INSERT INTO core.passages ${tx({ project_id: PROJECT, document_id: DOC, version: 1, ordinal: 1, page: 1, text: TABLE.map((line) => line.join(' | ')).join('\n'),
                is_table: true, tags: [], space_key: createHash('md5').update(`${PROJECT}/${SPACE}`).digest('hex') })}`;
            for (const [at, cells] of TABLE.entries()) {
                await tx`INSERT INTO core.table_lines ${tx({ project_id: PROJECT, document_id: DOC, table_no: 1, line_no: at + 1, page: 1, ordinal: 1, cells })}`;
            }
        });
    }
    let world: Promise<void> | null = null;
    // A root hook of its own would start beside the suite's, before its database is made: each test waits for one write instead.
    beforeEach(() => (world ??= writeWorld()));

    /** The agent on the store, its steps the calls given, then an answer citing a Birch line; each tool's reply kept. */
    async function agentOn(steps: ReadonlyArray<Record<string, unknown>>): Promise<{ readonly result: AgentAnswer; readonly replies: unknown[] }> {
        const signal = new AbortController().signal;
        const ledger = { results: new Map(), writes: new Map(), documents: new Map(), lines: new Map(), next: () => 1 };
        const deps = { db: s.db, read: READ, day: todayOf({}), workspace: PROJECT, continuation: 'unused', questionNamespace: null, sealing: { currentEpoch: 0, epochKeys: [] },
            masker: { compute: () => { throw new Error('no masker call'); } } as never, signal, budgetMs: () => 70_000 } satisfies PrivateDeps;
        const tools = agentTools({ db: s.db, read: READ, vectors: vectorsOf(PROJECT), computation: { run: privateTool, deps }, ledger, signal, day: todayOf({}) });
        const replies: unknown[] = [];
        const kept: AgentInput['tools'] = { shown: tools.shown, call: async (name, call, nameKeys) => { const r = await tools.call(name, call, nameKeys); replies.push(r.reply); return r; } };
        const answer: CompletionStep = { kind: 'answer', text: 'The Birch line is among them.', rows: [{ document: DOC, table: 1, line: 2 }], from: 'memory', faults: { handles: [], tags: [], forms: 0 } };
        let calls = 0;
        const complete: Complete = async () => {
            const written = steps[calls++];
            // A step as written the masker sealed for the request, which the agent places in its next prompts and never reads.
            const sealed = `TEST.${'A'.repeat(16)}.${'C'.repeat(8)}.${'B'.repeat(22)}`;
            if (written === undefined) return { step: answer, asks: 1, written: sealed };
            const { tool, ...call } = written;
            return { step: { kind: 'call', tool: tool as AgentToolName, call, nameKeys: [] }, asks: 1, written: sealed };
        };
        const result = await runAgent({
            complete, tools: kept, ledger, signal, timeLeft: () => 90_000,
            context: { question: 'Which lines are Amber or Birch?', day: todayOf({}), documents: [], documentsTotal: 0, lines: 0, types: [], versions: [], entities: [], rows: [] },
        });
        return { result, replies };
    }

    const counts = (replies: readonly unknown[]) => replies.map((r) => { const { total, returned, complete } = r as Record<string, unknown>; return [total, returned, complete]; });
    const WIDE = { tool: 'records', type: 'table_line', where: { cell: { Code: ['Amber', 'Birch'] } } };
    const { tool: _, ...WIDE_CALL } = WIDE;
    const PARTIAL = [{ step: 1, tool: 'records', why: 'not_complete', call: WIDE_CALL }];

    // @lesson -- red with a read's set keyed on its call as written (reads.ts): the narrower read, Code Amber and " code " Amber or Birch,
    // read whole, makes the wider one whole, and an answer resting on a Birch line its first page showed is complete. The store reads both
    // conditions on the column; the ledger keys the set by every condition the tool handed it.
    test('@lesson a narrower read of two conditions on one column, read whole, leaves the wider set read in part: the answer resting on it is not complete', async () => {
        const { result, replies } = await agentOn([WIDE, { tool: 'records', type: 'table_line', where: { cell: { Code: 'Amber', ' code ': ['Amber', 'Birch'] } } }]);
        assert.deepEqual(counts(replies), [[62, 60, false], [1, 1, true]], 'the store reads the narrower set: one Amber line');
        assert.deepEqual([result.stated, result.complete, result.partialReads], [true, false, PARTIAL]);
    });

    // @lesson -- red with a column's name trimmed of every blank (reads.ts): a column written with a tab before it, which the store's btrim
    // leaves and no first line names, reads no line whole and makes the wider set whole.
    test('@lesson a column the store does not trim to one of the table\'s, read whole, completes no set of the column it is not', async () => {
        const { result, replies } = await agentOn([WIDE, { tool: 'records', type: 'table_line', where: { cell: { '\tCode': ['Amber', 'Birch'] } } }]);
        assert.deepEqual(counts(replies), [[62, 60, false], [0, 0, true]], 'no line under a column of that name');
        assert.deepEqual([result.complete, result.partialReads], [false, PARTIAL]);
    });

    // The control: the same conditions spelled as the store reads alike -- the column in another case with spaces around it, its texts in
    // another case and order --, read on from the cursor the first page gave, read the set whole: one set, and the answer complete.
    test('a set read on under a spelling the store reads alike is one set, read whole: the answer resting on it is complete', async () => {
        const { result, replies } = await agentOn([WIDE, { tool: 'records', type: 'table_line', where: { cell: { ' code ': ['birch', 'AMBER'] } }, cursor: [DOC, 1, 61] }]);
        assert.deepEqual((replies[0] as { next_cursor?: unknown }).next_cursor, [DOC, 1, 61], 'the cursor the second step writes is the one the first page gave');
        assert.deepEqual(counts(replies), [[62, 60, false], [62, 2, true]], 'the rest of the set, from the first page\'s cursor');
        assert.deepEqual([result.complete, result.partialReads], [true, []]);
    });

    // @lesson -- red with the first context's summaries handed the ledger with no set (serve.ts): a summary is a set of its own, and the
    // agent's read of the same identity named apart. Each summary carries the set its read handed the store, the agent's read of the tag its own.
    test('@lesson the first context\'s summary of a tag carries the set its read handed the store: the agent\'s read of the tag, padded, is that set', async () => {
        const TAG = '[PERSON_00000000000000aa]';
        const [first] = await summariesOf(s.db, READ, [TAG], todayOf({}));
        const told: ReadSet[] = [];
        await entity(s.db, READ, { tag: ` ${TAG} ` }, { onRead: (set) => { told.push(set); } });
        assert.deepEqual([first!.tag, first!.set], [TAG, { read: 'entity', conditions: { tag: TAG } }]);
        assert.equal(setKeyOf(first!.set!), setKeyOf(told[0]!));
    });

    // @lesson -- red with a computation's places keyed on its call as written (reads.ts): two cell conditions on one column a count names are
    // one, the last. The computation's tool tells the lines each place hands the store, every condition among them.
    test('@lesson a computation tells the lines each place hands the store: two cell conditions on one column, two', async () => {
        const signal = new AbortController().signal;
        const deps = { db: s.db, read: READ, day: todayOf({}), workspace: PROJECT, continuation: 'unused', questionNamespace: null, sealing: { currentEpoch: 0, epochKeys: [] },
            masker: { compute: () => { throw new Error('no masker call'); } } as never, signal, budgetMs: () => 70_000 } satisfies PrivateDeps;
        const tools = agentTools({ db: s.db, read: READ, vectors: vectorsOf(PROJECT), computation: { run: privateTool, deps }, day: todayOf({}), ledger: { results: new Map(), writes: new Map(), documents: new Map(), lines: new Map(), next: () => 1 },
            signal });
        const both = await tools.call('private', { op: 'count', rows: { doc: DOC, cell: { Code: 'Amber', ' code ': ['Amber', 'Birch'] } } }, []);
        const alone = await tools.call('private', { op: 'count', rows: { doc: DOC, cell: { Code: ['Amber', 'Birch'] } } }, []);
        assert.deepEqual([(both.reply as { value?: unknown }).value, (alone.reply as { value?: unknown }).value], [1, 62], 'the store reads both conditions');
        assert.deepEqual(both.lines.rows?.conditions.cells, [{ column: 'Code', texts: ['Amber'] }, { column: ' code ', texts: ['Amber', 'Birch'] }]);
        assert.notEqual(setKeyOf(both.lines.rows!), setKeyOf(alone.lines.rows!));
    });

    // @lesson -- a computation that tells its place's filter and none of its own columns or lines: two computations of one table's lines on
    // other columns or other lines count their units as one set. Each condition a place hands the store keys its set, but the labels a
    // reader sees beside a line, which change no line read.
    test('@lesson each condition a computation\'s place hands the store keys its lines: its value\'s and its unit\'s columns, its lines, from, to, skip and its filter; its labels aside', async () => {
        const signal = new AbortController().signal;
        const deps = { db: s.db, read: READ, day: todayOf({}), workspace: PROJECT, continuation: 'unused', questionNamespace: null, sealing: { currentEpoch: 0, epochKeys: [] },
            masker: { compute: () => { throw new Error('no masker call'); } } as never, signal, budgetMs: () => 70_000 } satisfies PrivateDeps;
        const told = async (rows: Record<string, unknown>) => {
            const places: ReadSet[] = [];
            await privateTool(deps, { results: new Map(), writes: new Map(), documents: new Map(), lines: new Map(), next: () => 1 }, { op: 'count', rows: { doc: DOC, ...rows } }, (_place, set) => { places.push(set); });
            assert.equal(places.length, 1, JSON.stringify(rows));
            return setKeyOf(places[0]!);
        };
        const apart: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
            ['its lines', { lines: [2, 3] }, { lines: [2, 4] }],
            ['from', { from: 2 }, { from: 3 }],
            ['to', { to: 10 }, { to: 11 }],
            ['skip', { skip: [2] }, { skip: [3] }],
            ['its unit\'s column', { distinct: 'Code' }, { distinct: 'Kind' }],
            ['its value\'s column', { value: 'Code' }, { value: 'Kind' }],
            ['its filter', { cell: { Code: 'Amber' } }, { cell: { Code: 'Birch' } }],
        ];
        for (const [what, first, then] of apart) assert.notEqual(await told(first), await told(then), what);
        assert.equal(await told({ label: 'Code' }), await told({ label: 'Kind' }), 'its labels, which change no line read');
    });

    // @lesson -- a place that tells its filter's cells alone, or one condition under another's name: two computations on one table's lines
    // by other pages, tables, words or documents, from a line or to it, its lines or the ones it skips, count their units as one set.
    test('@lesson a computation\'s place keys its lines by each condition of its filter, by each under its own name, and by each part of one', async () => {
        const signal = new AbortController().signal;
        const deps = { db: s.db, read: READ, day: todayOf({}), workspace: PROJECT, continuation: 'unused', questionNamespace: null, sealing: { currentEpoch: 0, epochKeys: [] },
            masker: { compute: () => { throw new Error('no masker call'); } } as never, signal, budgetMs: () => 70_000 } satisfies PrivateDeps;
        const told = async (rows: Record<string, unknown>) => {
            const places: ReadSet[] = [];
            await privateTool(deps, { results: new Map(), writes: new Map(), documents: new Map(), lines: new Map(), next: () => 1 }, { op: 'count', rows }, (_place, set) => { places.push(set); });
            assert.equal(places.length, 1, JSON.stringify(rows));
            return setKeyOf(places[0]!);
        };
        const apart: Array<[string, Record<string, unknown>, Record<string, unknown>]> = [
            ['its documents', { doc: DOC, page: 1 }, { page: 1 }],
            ['its pages', { doc: DOC, page: 1 }, { doc: DOC, page: 2 }],
            ['its tables', { doc: DOC, table: 1 }, { doc: DOC, table: 2 }],
            ['the words each line holds', { doc: DOC, contains: 'Birch' }, { doc: DOC, contains: 'Amber' }],
            ['the words one of which it holds', { doc: DOC, contains_any: ['Birch'] }, { doc: DOC, contains_any: ['Amber'] }],
            ['from or to', { doc: DOC, from: 2 }, { doc: DOC, to: 2 }],
            ['its lines or the ones it skips', { doc: DOC, lines: [2] }, { doc: DOC, skip: [2] }],
            ['its value\'s column or its unit\'s', { doc: DOC, value: 'Code' }, { doc: DOC, distinct: 'Code' }],
            ['a page or a table', { doc: DOC, page: 1 }, { doc: DOC, table: 1 }],
            ['words each or one of them', { doc: DOC, contains: ['Birch'] }, { doc: DOC, contains_any: ['Birch'] }],
            ['a second line', { doc: DOC, lines: [2, 3] }, { doc: DOC, lines: [2] }],
            ['a second line skipped', { doc: DOC, skip: [2, 3] }, { doc: DOC, skip: [2] }],
            ['a cell\'s second text', { doc: DOC, cell: { Code: ['Amber', 'Birch'] } }, { doc: DOC, cell: { Code: ['Amber'] } }],
            ['a second name of its value\'s column', { doc: DOC, value: ['Code', 'Kind'] }, { doc: DOC, value: ['Code'] }],
        ];
        for (const [what, first, then] of apart) assert.notEqual(await told(first), await told(then), what);
    });
}
