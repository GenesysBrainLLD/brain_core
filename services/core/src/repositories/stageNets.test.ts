// The nets a stage's commit holds, on a database made from the delivered DDL:
//   - a stage's rows written in its document's transition: a row inserted by a transaction that moved no version nor stage of
//     its document, or before the transition in the same transaction, refused at the commit, GB010; a record of no document never
//     checked; a setting forged by the session passing any row, the net's declared limit;
//   - a row's tags holding every identity its texts name, refused 23514 by its CHECK's name;
//   - the fingerprint: a first stage whose fingerprint is not its passages' refused at the commit, GB011, and the suites' recipe
//     (testing/sourceFingerprint.ts) core.source_fingerprint's, byte for byte; and two of the nets' costs, measured.
// @lesson -- a stage's late rows and a row's tags are held by the schema, never by their writer alone. Each refusal seen red with its
// trigger or its CHECK dropped. Every value is invented. Needs a server (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { REDACTED, TIER12_TYPES, TIER3_TYPES, cardTag, parseTags, tier12Tag, tier3Tag } from '../../../../packages/gbtag/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { IDENTITY_TAG_ANYWHERE, recordTypes } from '../schema/index.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import { postgresError } from './postgresError.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { sourceFingerprint, type FingerprintedPassage } from './testing/sourceFingerprint.ts';

let s: ScratchDatabase;
const OWNER = 'owner-nets';
const WRITER = 'writer-nets';
/** Two projects, one Space each; the second holds a document of the same id as one of the first's. */
const P = 'prj-nets';
const Q2 = 'prj-nets-other';
const SPACE = 'space-nets';
const doc = (c: string) => `doc_${c.repeat(32)}`;
const memoryId = (c: string) => c.repeat(32 / c.length);
const person = (c: string) => `[PERSON_${c.repeat(16)}]`;

type Q = postgres.Sql | postgres.TransactionSql;
type Row = Record<string, unknown>;

/** The passages of a document's first version, as its first stage cuts them: a paragraph and a table of two lines. */
const PASSAGES: readonly FingerprintedPassage[] = [
    { ordinal: 1, page: 1, isTable: false, text: 'TEST The minutes of the meeting.' },
    { ordinal: 2, page: 1, isTable: true, text: 'Item\tAmount\nRent\tTEST' },
];

const passageRows = (project: string, document: string, passages: readonly FingerprintedPassage[], version = 1): Row[] => passages.map((p) => ({
    project_id: project, document_id: document, version, ordinal: p.ordinal, page: p.page, text: p.text, is_table: p.isTable, space_key: spaceKeyOf(project, SPACE),
}));
const documentRow = (project: string, document: string, over: Row = {}): Row => ({
    project_id: project, cluster_id: SPACE, document_id: document, owner_kind: 'subject', owner_id: WRITER, source_doc: `pdf_${document.slice(-16)}`,
    received_version: 1, version: 1, stage: 1, version_at: new Date('2026-11-30T09:00:00Z'), version_ticket: 1, speaker: 'person', source: 'document', source_fingerprint: sourceFingerprint(PASSAGES), erasure_mark: [1, 1, 0], ...over,
});
const lineRow = (project: string, document: string, over: Row = {}): Row => ({
    project_id: project, document_id: document, table_no: 1, line_no: 1, page: 1, ordinal: 2, cells: ['Item', 'Amount'], ...over,
});
const formRow = (project: string, document: string, over: Row = {}): Row => ({
    project_id: project, document_id: document, version: 1, long_form: `[ORGANIZATION_${'c'.repeat(16)}]`, short_form: 'ACME', ...over,
});
/** The write every record here names (memories_tier3_ns_fk), reserved in each project's Space. */
const WRITE = '7'.repeat(16);
/** A record of the document's first version, resting on its first passage, under its stage 3's mark 0. */
const recordRow = (project: string, document: string, over: Row = {}): Row => ({
    project_id: project, cluster_id: SPACE, memory_id: memoryId('a'), owner_kind: 'subject', owner_id: WRITER, memory_type: 'event', type_version: 1,
    document_id: document, document_version: 1, source_fingerprint: sourceFingerprint(PASSAGES), passage_ordinal: 1, erasure_mark: 0, tier3_ns: WRITE, ...over,
});
/** A record of no document. */
const recordOfNoDocument = (project: string, id: string): Row => ({
    project_id: project, cluster_id: SPACE, memory_id: id, owner_kind: 'subject', owner_id: WRITER, memory_type: 'event', tier3_ns: WRITE,
});
const participantRow = (project: string, record: string, over: Row = {}): Row => ({
    project_id: project, cluster_id: SPACE, memory_id: record, ordinal: 1, participant: person('a'), role: 'speaker', ...over,
});
/** What a third stage left of its records, with that stage alone (core.documents.records_residue): one section, read, nothing refused. */
const RESIDUE = { sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} };
/** What a second stage left of its brief, from that stage on (core.documents.brief_residue): nothing refused, nothing cut. */
const BRIEF_RESIDUE = { unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 };

/** The transition to stage 3 of a document's first version, its records' mark 0, its coverage and its records' residue, its brief's kept or written. */
const toThird = (q: Q, project: string, document: string) => q`UPDATE core.documents SET stage = 3, erasure_mark = '{1,3,0}', records_mark = 0,
    coverage = ${q.json({ 1: { lines: 2, numbered: 2, recorded: 0 } })}, records_residue = ${q.json(RESIDUE)}, brief_residue = ${q.json(BRIEF_RESIDUE)}
    WHERE project_id = ${project} AND document_id = ${document}`;
/** The transition to stage 2 of a document's first version, and its brief's residue. */
const toSecond = (q: Q, project: string, document: string) => q`UPDATE core.documents SET stage = 2, erasure_mark = '{1,2,0}', brief_residue = ${q.json(BRIEF_RESIDUE)}
    WHERE project_id = ${project} AND document_id = ${document}`;

/** A document's first stage, in the transaction it is given: its row, its transition, first, then its passages. */
async function firstStage(q: Q, project: string, document: string, passages: readonly FingerprintedPassage[] = PASSAGES): Promise<void> {
    await q`INSERT INTO core.documents ${q(documentRow(project, document, { source_fingerprint: sourceFingerprint(passages) }))}`;
    if (passages.length) await q`INSERT INTO core.passages ${q(passageRows(project, document, passages))}`;
}

/** A document committed at its third stage with a row in every store, each written after its transition, in its transaction. */
async function committedDocument(project: string, document: string): Promise<void> {
    await s.sql.begin(async (tx) => {
        await firstStage(tx, project, document);
        await tx`INSERT INTO core.table_lines ${tx(lineRow(project, document))}`;
        await tx`INSERT INTO core.written_as_one ${tx(formRow(project, document))}`;
    });
    await s.sql.begin(async (tx) => {
        await toSecond(tx, project, document);
    });
    await s.sql.begin(async (tx) => {
        await toThird(tx, project, document);
        await tx`INSERT INTO core.memories ${tx(recordRow(project, document, { memory_id: memoryId(document.slice(-1)) }))}`;
        await tx`INSERT INTO core.record_participants ${tx(participantRow(project, memoryId(document.slice(-1))))}`;
    });
}

/** What a transaction came to at its real COMMIT: 'committed', or its SQLSTATE and its hint where it has one. */
async function atCommit(body: (tx: postgres.TransactionSql) => Promise<unknown>): Promise<string> {
    try {
        await s.sql.begin(async (tx) => { await body(tx); });
        return 'committed';
    } catch (error) {
        const e = error as { code?: string; hint?: string };
        return `${e.code ?? String(error)}${e.hint ? ` ${e.hint}` : ''}`;
    }
}

class RolledBack extends Error {}

/**
 * What the commit would say of `body`, the triggers `dropped` dropped first, as SET CONSTRAINTS ... IMMEDIATE runs the deferred checks:
 * 'committed', or its SQLSTATE; and always rolled back, so that a trigger dropped stays dropped in that transaction alone.
 */
async function withDropped(dropped: ReadonlyArray<readonly [trigger: string, table: string]>, body: (tx: postgres.TransactionSql) => Promise<unknown>): Promise<string> {
    let out = 'committed';
    await s.sql.begin(async (tx) => {
        for (const [trigger, table] of dropped) await tx.unsafe(`DROP TRIGGER ${trigger} ON core.${table}`);
        try {
            await tx.savepoint(async (sp) => {
                await body(sp);
                await sp`SET CONSTRAINTS ALL IMMEDIATE`;
            });
        } catch (error) {
            const e = error as { code?: string; hint?: string };
            out = `${e.code ?? String(error)}${e.hint ? ` ${e.hint}` : ''}`;
        }
        throw new RolledBack();
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    return out;
}

before(async () => {
    s = await createScratchDatabase();
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER})`;
    for (const project of [P, Q2]) {
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${OWNER}, 'Nets')`;
        await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${project}, ${SPACE}, 'A Space')`;
        await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: project, ns: WRITE, owner_kind: 'family', cluster_id: SPACE, memory_id: memoryId('7'),
            masked_by: 'TEST' })}`;
        await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: project })));
    }
    await committedDocument(P, doc('1'));
});
after(async () => { await s?.drop(); });

// ------------------------------------------------------------------------------------------------ a stage's rows, in its transition

/** A late row of each store, of the committed document doc('1'), each of its own key; and the trigger that refuses it. */
const LATE: ReadonlyArray<{ readonly what: string; readonly trigger: readonly [string, string]; readonly write: (q: Q) => Promise<unknown> }> = [
    { what: 'a passage', trigger: ['passages_in_a_transition', 'passages'],
        write: (q) => q`INSERT INTO core.passages ${q(passageRows(P, doc('1'), [{ ordinal: 9, page: 2, isTable: false, text: 'TEST a late passage.' }])[0]!)}` },
    { what: 'a line of a table', trigger: ['table_lines_in_a_transition', 'table_lines'], write: (q) => q`INSERT INTO core.table_lines ${q(lineRow(P, doc('1'), { line_no: 9 }))}` },
    { what: 'a form written as one', trigger: ['written_as_one_in_a_transition', 'written_as_one'],
        write: (q) => q`INSERT INTO core.written_as_one ${q(formRow(P, doc('1'), { short_form: 'ACM' }))}` },
    { what: 'a record', trigger: ['memories_in_a_transition', 'memories'], write: (q) => q`INSERT INTO core.memories ${q(recordRow(P, doc('1'), { memory_id: memoryId('9') }))}` },
    { what: 'a participant of a record of the document', trigger: ['record_participants_in_a_transition', 'record_participants'],
        write: (q) => q`INSERT INTO core.record_participants ${q(participantRow(P, memoryId('1'), { ordinal: 9 }))}` },
];

test('a row of a stage inserted by a transaction that moved no version nor stage of its document is refused at the commit, GB010: a passage, a line, a form, a record, a participant; seen red with its trigger dropped', async () => {
    const verdicts = [];
    for (const late of LATE) verdicts.push([late.what, await atCommit((tx) => late.write(tx))]);
    assert.deepEqual(verdicts, LATE.map((late) => [late.what, 'GB010']));
    // Under SET CONSTRAINTS ... IMMEDIATE, the commit's checks in the transaction, as the controls below read them: the same refusal.
    for (const late of LATE) assert.equal(await withDropped([], (tx) => late.write(tx)), 'GB010', late.what);
    for (const late of LATE) assert.equal(await withDropped([late.trigger], (tx) => late.write(tx)), 'committed', `seen red: ${late.what}, its trigger dropped`);
    // None of them was written.
    const [left] = await s.sql<{ n: number }[]>`SELECT ((SELECT count(*) FROM core.passages WHERE project_id = ${P} AND ordinal = 9)
        + (SELECT count(*) FROM core.table_lines WHERE project_id = ${P} AND line_no = 9) + (SELECT count(*) FROM core.written_as_one WHERE project_id = ${P} AND short_form = 'ACM')
        + (SELECT count(*) FROM core.memories WHERE project_id = ${P} AND memory_id = ${memoryId('9')})
        + (SELECT count(*) FROM core.record_participants WHERE project_id = ${P} AND ordinal = 9))::int AS n`;
    assert.equal(left!.n, 0);
});

test('a stage\'s rows inserted after its transition, in its transaction, commit; seen red with the transition\'s trigger dropped', async () => {
    const D = doc('2');
    assert.equal(await atCommit((tx) => firstStage(tx, P, D)), 'committed', 'a first stage, its row written at stage 1, then its passages');
    const second = async (tx: Q) => {
        await toSecond(tx, P, D);
        await tx`INSERT INTO core.table_lines ${tx(lineRow(P, D))}`;
        await tx`INSERT INTO core.written_as_one ${tx(formRow(P, D))}`;
    };
    assert.equal(await withDropped([['documents_transition_update', 'documents']], second), 'GB010', 'seen red: its transition not noted, its rows are late');
    assert.equal(await atCommit(second), 'committed', 'a second stage, its row moved, then a line and a form');
    const third = async (tx: Q) => {
        await toThird(tx, P, D);
        await tx`INSERT INTO core.memories ${tx(recordRow(P, D, { memory_id: memoryId('2') }))}`;
        await tx`INSERT INTO core.record_participants ${tx(participantRow(P, memoryId('2')))}`;
    };
    assert.equal(await atCommit(third), 'committed', 'a third stage, its row moved, then a record and its participant');
    // A new version's first stage: its transition, the version before deleted, its passages written.
    const next: readonly FingerprintedPassage[] = [{ ordinal: 1, page: 1, isTable: false, text: 'TEST The second version.' }];
    assert.equal(await atCommit(async (tx) => {
        await tx`UPDATE core.documents SET received_version = 2, version = 2, stage = 1, source_fingerprint = ${sourceFingerprint(next)}, erasure_mark = '{2,1,0}',
            records_mark = NULL, coverage = NULL, records_residue = NULL, brief_residue = NULL WHERE project_id = ${P} AND document_id = ${D}`;
        await tx`DELETE FROM core.written_as_one WHERE project_id = ${P} AND document_id = ${D}`;
        await tx`DELETE FROM core.passages WHERE project_id = ${P} AND document_id = ${D}`;
        await tx`INSERT INTO core.passages ${tx(passageRows(P, D, next, 2))}`;
    }), 'committed', 'a new version\'s first stage replaces the version before whole');
    const rows = await s.sql<{ passages: number; records: number }[]>`SELECT (SELECT count(*) FROM core.passages WHERE project_id = ${P} AND document_id = ${D})::int AS passages,
        (SELECT count(*) FROM core.memories WHERE project_id = ${P} AND document_id = ${D})::int AS records`;
    assert.deepEqual({ ...rows[0] }, { passages: 1, records: 0 });
});

test('a row inserted before its document\'s transition, in the same transaction, is refused too: the deferred events fire in the order they were queued; seen red with its trigger dropped', async () => {
    const D = doc('3');
    assert.equal(await atCommit((tx) => firstStage(tx, P, D)), 'committed');
    const before = async (tx: Q) => {
        await tx`INSERT INTO core.written_as_one ${tx(formRow(P, D))}`;
        await toSecond(tx, P, D);
    };
    assert.equal(await atCommit(before), 'GB010', 'the form first, the transition after it, at the real commit');
    assert.equal(await withDropped([], before), 'GB010', 'and under SET CONSTRAINTS ... IMMEDIATE');
    assert.equal(await withDropped([['written_as_one_in_a_transition', 'written_as_one']], before), 'committed', 'seen red: the form\'s trigger dropped');
    // The same two statements the other way round: the transition first.
    assert.equal(await atCommit(async (tx) => { await toSecond(tx, P, D); await tx`INSERT INTO core.written_as_one ${tx(formRow(P, D))}`; }), 'committed');
    // A first stage's own passages before its row: refused, as any row before its transition.
    assert.equal(await atCommit(async (tx) => {
        await tx`INSERT INTO core.passages ${tx(passageRows(P, doc('4'), PASSAGES))}`;
        await tx`INSERT INTO core.documents ${tx(documentRow(P, doc('4')))}`;
    }), 'GB010', 'a first stage\'s passages before its row');
});

test('a record of no document is never checked, its trigger never called; a participant of a record of no document passes', async () => {
    assert.equal(await atCommit((tx) => firstStage(tx, P, doc('5'))), 'committed');
    // Inserted by a transaction that moved nothing, each commits.
    assert.equal(await atCommit((tx) => tx`INSERT INTO core.memories ${tx(recordOfNoDocument(P, memoryId('5')))}`), 'committed', 'the record of no document');
    assert.equal(await atCommit((tx) => tx`INSERT INTO core.record_participants ${tx(participantRow(P, memoryId('5')))}`), 'committed', 'its participant');
    // The function is never called for a record of no document: its WHEN queues no event; one of a document queues one, the control.
    const calls = await (async () => {
        let counted: { noDocument: number; ofDocument: number } | undefined;
        await s.sql.begin(async (tx) => {
            await tx`SET LOCAL track_functions = 'pl'`;
            const now = async () => (await tx<{ n: number }[]>`SELECT coalesce(sum(calls), 0)::int AS n FROM pg_catalog.pg_stat_xact_user_functions
                WHERE schemaname = 'core' AND funcname = 'written_in_a_transition'`)[0]!.n;
            await tx`INSERT INTO core.memories ${tx(recordOfNoDocument(P, memoryId('6')))}`;
            await tx`SET CONSTRAINTS ALL IMMEDIATE`;
            const noDocument = await now();
            await tx`SET CONSTRAINTS ALL DEFERRED`;
            await toThird(tx, P, doc('5'));
            await tx`INSERT INTO core.memories ${tx(recordRow(P, doc('5'), { memory_id: memoryId('7') }))}`;
            await tx`SET CONSTRAINTS ALL IMMEDIATE`;
            counted = { noDocument, ofDocument: (await now()) - noDocument };
            throw new RolledBack();
        }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
        return counted;
    })();
    assert.deepEqual(calls, { noDocument: 0, ofDocument: 1 });
});

test('rows of no document, written in one statement, pay the trigger\'s WHEN alone, measured with the trigger and without it', async (t) => {
    // The net's cost on rows of no document: the WHEN reads each row and queues no event, as the lesson of a record of no document holds.
    // A diagnostic, not a bound: the machine's time is no property of the schema.
    const rows = 5000;
    const run = async (dropped: boolean) => {
        let ms = 0;
        await s.sql.begin(async (tx) => {
            if (dropped) await tx`DROP TRIGGER memories_in_a_transition ON core.memories`;
            const started = process.hrtime.bigint();
            await tx`INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, tier3_ns)
                SELECT ${P}, ${SPACE}, pg_catalog.lpad(pg_catalog.to_hex(n), 32, '0'), 'subject', ${WRITER}, 'event', ${WRITE}
                FROM pg_catalog.generate_series(1, ${rows}::int) AS g(n)`;
            await tx`SET CONSTRAINTS ALL IMMEDIATE`;
            ms = Number(process.hrtime.bigint() - started) / 1e6;
            throw new RolledBack();
        }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
        return ms;
    };
    await run(false);
    const [withTrigger, without] = [await run(false), await run(true)];
    t.diagnostic(`${rows} rows of no document: ${(withTrigger * 1000 / rows).toFixed(2)} microseconds a row with the trigger, ${(without * 1000 / rows).toFixed(2)} without`);
    assert.ok(withTrigger > 0 && without > 0);
});

test('two documents moved in one transaction each hold their own rows, of their project, and no other\'s', async () => {
    for (const [project, document] of [[P, doc('6')], [P, doc('7')], [P, doc('8')], [Q2, doc('6')]] as const) {
        assert.equal(await atCommit((tx) => firstStage(tx, project, document)), 'committed', `${project} ${document}`);
    }
    const forms = (project: string, document: string) => (tx: Q) => tx`INSERT INTO core.written_as_one ${tx(formRow(project, document))}`;
    assert.equal(await atCommit(async (tx) => {
        await tx`UPDATE core.documents SET stage = 2, erasure_mark = '{1,2,0}', brief_residue = ${tx.json(BRIEF_RESIDUE)} WHERE project_id = ${P} AND document_id IN (${doc('6')}, ${doc('7')})`;
        await forms(P, doc('6'))(tx);
        await forms(P, doc('7'))(tx);
    }), 'committed', 'each its own form, both moved');
    // A document the transaction did not move, beside one it moved, of the same project; and the same document's id in another project.
    assert.equal(await atCommit(async (tx) => {
        await toThird(tx, P, doc('6'));
        await forms(P, doc('8'))(tx);
    }), 'GB010', 'another document of the project, not moved');
    assert.equal(await atCommit(async (tx) => {
        await toThird(tx, P, doc('6'));
        await forms(Q2, doc('6'))(tx);
    }), 'GB010', 'the same document\'s id in another project, not moved');
});

test('a setting the session forges passes any row: the net holds the writer\'s mistakes, never the service\'s own role', async () => {
    // The declared limit (services/core/db/written_in_a_transition.sql): a statement that writes the setting itself.
    assert.equal(await atCommit(async (tx) => {
        await tx`SELECT pg_catalog.set_config('genesysbrain.transitions', ${`${P}/${doc('1')}`}, true)`;
        await tx`INSERT INTO core.written_as_one ${tx(formRow(P, doc('1'), { short_form: 'FRG' }))}`;
    }), 'committed');
    await s.sql`DELETE FROM core.written_as_one WHERE project_id = ${P} AND short_form = 'FRG'`;
});

// ------------------------------------------------------------------------------------------------ a row's tags hold its texts' identities

test('a passage, a brief and a record naming a tag of each type gbtag/1 mints, which their tags lack, are refused by their CHECK\'s name, and admitted with it; seen red with each CHECK dropped', async () => {
    const D = doc('9');
    assert.equal(await atCommit(async (tx) => { await firstStage(tx, P, D); await toSecond(tx, P, D); }), 'committed');
    const refused = async (write: (q: Q) => PromiseLike<unknown>, dropped?: { table: string; constraint: string }) => {
        let out: unknown = 'admitted';
        await s.sql.begin(async (tx) => {
            if (dropped) await tx.unsafe(`ALTER TABLE core.${dropped.table} DROP CONSTRAINT ${dropped.constraint}`);
            await tx.savepoint((sp) => write(sp)).catch((error: unknown) => { out = postgresError(error); });
            throw new RolledBack();
        }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
        return out;
    };
    const hex = '0123456789abcdef';
    const wrong: string[] = [];
    for (const type of TIER12_TYPES) {
        const tag = tier12Tag(type, hex);
        const cases = [
            { table: 'passages', constraint: 'passages_tags_hold_chk', write: (tags: string[]) => (q: Q) => q`INSERT INTO core.passages ${q({
                project_id: P, document_id: D, version: 1, ordinal: 7, page: 2, is_table: false, text: `TEST met ${tag}.`, tags, space_key: spaceKeyOf(P, SPACE) })}` },
            { table: 'documents', constraint: 'documents_tags_hold_chk', write: (tags: string[]) => (q: Q) => q`UPDATE core.documents
                SET brief = ${q.json({ title: 'TEST minutes', parties: [{ tag, role: 'party' }] })}, brief_ns = ${'6'.repeat(16)}, tags = ${tags}
                WHERE project_id = ${P} AND document_id = ${D}` },
            { table: 'memories', constraint: 'memories_tags_hold_chk', write: (tags: string[]) => (q: Q) => q`INSERT INTO core.memories ${q(recordRow(P, D, {
                memory_id: memoryId('e'), evidence: `${tag} spoke`, tags }))}` },
        ];
        for (const c of cases) {
            const lacking = await refused(c.write([]));
            if (JSON.stringify(lacking) !== JSON.stringify({ code: '23514', constraint: c.constraint })) wrong.push(`${type} in ${c.table}, its tags lacking it: ${JSON.stringify(lacking)}`);
            const held = await refused(c.write([tag]));
            if (held !== 'admitted') wrong.push(`${type} in ${c.table}, its tags holding it: ${JSON.stringify(held)}`);
            const dropped = await refused(c.write([]), { table: c.table, constraint: c.constraint });
            if (dropped !== 'admitted') wrong.push(`${type} in ${c.table}, seen red with ${c.constraint} dropped: ${JSON.stringify(dropped)}`);
        }
    }
    // A tag form that is no strict tag of an identity names nobody: a value's, a card's, the placeholder, a tag of 15 hex or in capitals.
    const others = [tier3Tag(TIER3_TYPES[0], hex, 1), cardTag('1234'), REDACTED, `[PERSON_${hex.slice(1)}]`, `[PERSON_${hex.toUpperCase()}]`];
    const loose = await refused((q) => q`INSERT INTO core.passages ${q({ project_id: P, document_id: D, version: 1, ordinal: 8, page: 2, is_table: false,
        text: `TEST ${others.join(' ')}`, tags: [], space_key: spaceKeyOf(P, SPACE) })}`);
    if (loose !== 'admitted') wrong.push(`the forms that are no strict tag: ${JSON.stringify(loose)}`);
    assert.deepEqual(wrong, []);
});

/** xorshift32, seeded: the same texts at every run. */
function seeded(seed: number): () => number {
    let x = seed >>> 0;
    return () => {
        x ^= x << 13; x >>>= 0;
        x ^= x >>> 17;
        x ^= x << 5; x >>>= 0;
        return x;
    };
}

test('the function\'s answer, called as the CHECKs call it, is the package\'s parse of the texts: every strict tag of an identity among the tags, on texts made of every form gbtag/1 writes', async () => {
    const next = seeded(0x7a68);
    const ids = ['0123456789abcdef', 'fedcba9876543210', 'aaaaaaaaaaaaaaaa'];
    const forms = [...TIER12_TYPES.flatMap((type) => ids.map((id) => tier12Tag(type, id))), ...TIER3_TYPES.map((type) => tier3Tag(type, ids[0]!, 7)),
        cardTag('0042'), REDACTED, '[PERSON_PENDING_3]', `[PERSON_${ids[0]!.toUpperCase()}]`, 'TEST', ' ', '\n', '\u{1F600}', '['];
    const cases: Array<{ texts: string[]; tags: string[]; want: boolean }> = [];
    for (let n = 0; n < 400; n += 1) {
        const texts = Array.from({ length: 1 + (next() % 3) }, () => Array.from({ length: next() % 8 }, () => forms[next() % forms.length]!).join(''));
        const named = [...new Set(texts.flatMap((text) => parseTags(text).filter((tag) => tag.kind === 'tier12').map((tag) => text.slice(tag.start, tag.end))))];
        // The tags hold every named one, or all but one of them, or more than the texts name.
        const kept = next() % 3 === 0 && named.length > 0 ? named.slice(1) : named;
        const tags = next() % 2 === 0 ? [...kept, tier12Tag('PERSON', 'bbbbbbbbbbbbbbbb')] : kept;
        cases.push({ texts, tags, want: named.every((tag) => tags.includes(tag)) });
    }
    const answers = await s.sql<{ got: boolean }[]>`SELECT core.tags_hold(ARRAY(SELECT pg_catalog.jsonb_array_elements_text(c.e -> 'tags')),
            ARRAY(SELECT pg_catalog.jsonb_array_elements_text(c.e -> 'texts')), ${IDENTITY_TAG_ANYWHERE}) AS got
        FROM pg_catalog.jsonb_array_elements(${s.sql.json(cases)}) WITH ORDINALITY AS c(e, n) ORDER BY c.n`;
    assert.deepEqual(answers.map((a) => a.got), cases.map((c) => c.want));
    // The positive controls: each verdict read on many texts.
    const refusals = cases.filter((c) => !c.want).length;
    assert.ok(refusals > 50 && cases.length - refusals > 50, `${refusals} refused of ${cases.length}`);
});

test('a passage pays the holding of its tags at its write: passages of two thousand characters naming ten identities, measured with the CHECK and without it', async (t) => {
    // Every write reads its texts for the tags they name, the cost measured. A diagnostic, not a bound: the machine's time is no property
    // of the schema.
    const D = doc('f');
    assert.equal(await atCommit((tx) => firstStage(tx, P, D, [])), 'committed');
    const tags = Array.from({ length: 10 }, (_, i) => tier12Tag('PERSON', i.toString(16).repeat(16)));
    const text = Array.from({ length: 40 }, (_, i) => `TEST ${'word '.repeat(8)}${tags[i % 10]}`).join(' ');
    const rows = 1000;
    const run = async (dropped: boolean) => {
        let ms = 0;
        await s.sql.begin(async (tx) => {
            if (dropped) await tx`ALTER TABLE core.passages DROP CONSTRAINT passages_tags_hold_chk`;
            const started = process.hrtime.bigint();
            await tx`INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, tags, space_key)
                SELECT ${P}, ${D}, 1, n, 1, ${text}, false, ${tags}, ${spaceKeyOf(P, SPACE)} FROM pg_catalog.generate_series(1, ${rows}::int) AS g(n)`;
            ms = Number(process.hrtime.bigint() - started) / 1e6;
            throw new RolledBack();
        }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
        return ms;
    };
    await run(false);
    const [withCheck, without] = [await run(false), await run(true)];
    t.diagnostic(`${rows} passages of ${text.length} characters naming ${tags.length} identities: ${(withCheck * 1000 / rows).toFixed(1)} microseconds a row`
        + ` with passages_tags_hold_chk, ${(without * 1000 / rows).toFixed(1)} without`);
    assert.ok(withCheck > 0 && without > 0);
});

/** The three CHECKs that call core.tags_hold. */
const TAGS_HOLD_CHECKS = ['documents_tags_hold_chk', 'memories_tags_hold_chk', 'passages_tags_hold_chk'];

type Collated = { readonly check: string | null; readonly what: string; readonly collation: string | null; readonly deterministic: boolean | null };

/**
 * Every collation core.tags_hold compares in under its CHECKs, read from the catalog, each with its mark: each call's input collation, in
 * the CHECK's expression tree; each column the CHECK reads that has one; and the database's default. The function finds a tag by a regular
 * expression and writes a held one out with replace(), which hold a tag only where equal text is equal bytes.
 */
const collatedOf = (q: Q) => q<Collated[]>`
    WITH checks AS (
        SELECT k.conname, k.conrelid, k.conkey, k.conbin::pg_catalog.text AS tree FROM pg_catalog.pg_constraint k
        WHERE k.contype = 'c' AND k.connamespace = 'core'::pg_catalog.regnamespace AND k.conname IN ${q(TAGS_HOLD_CHECKS)}
    ), read AS (
        SELECT k.conname AS check_name, 'its call' AS what, m[1]::pg_catalog.oid AS collation
        FROM checks k, pg_catalog.regexp_matches(k.tree, '[{]FUNCEXPR :funcid '
            || 'core.tags_hold(text[], text[], text)'::pg_catalog.regprocedure::pg_catalog.oid || ' [^{}]*:inputcollid ([0-9]+)', 'g') AS m
        UNION ALL
        SELECT k.conname, 'column ' || a.attname, a.attcollation
        FROM checks k CROSS JOIN LATERAL pg_catalog.unnest(k.conkey) AS n(attnum)
        JOIN pg_catalog.pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = n.attnum WHERE a.attcollation <> 0
        UNION ALL
        SELECT NULL, 'the database''s default', c.oid FROM pg_catalog.pg_collation c
        WHERE c.collname = 'default' AND c.collnamespace = 'pg_catalog'::pg_catalog.regnamespace
    )
    SELECT r.check_name AS "check", r.what, c.collname AS collation, c.collisdeterministic AS deterministic
    FROM read r LEFT JOIN pg_catalog.pg_collation c ON c.oid = r.collation ORDER BY r.check_name NULLS FIRST, r.what`;

const nondeterministic = (read: readonly Collated[]): string[] => read.filter((r) => r.deterministic !== true)
    .map((r) => `${r.check ?? 'the database'}: ${r.what}, ${r.collation ?? 'no collation'}`);

/** What `body` answers, in a transaction always rolled back. */
async function rolledBack<T>(body: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
    let out!: T;
    await s.sql.begin(async (tx) => {
        out = await body(tx);
        throw new RolledBack();
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    return out;
}

test('@lesson the three CHECKs have core.tags_hold compare in deterministic collations alone, read from the catalog: each call\'s input collation, each column the CHECK reads of a collation, and the database\'s default; seen red with a passage\'s text given a collation the catalog marks nondeterministic, and with the default so marked', async () => {
    const read = await collatedOf(s.sql);
    for (const name of TAGS_HOLD_CHECKS) {
        assert.equal(read.filter((r) => r.check === name && r.what === 'its call').length, 1, `${name}: its call of core.tags_hold, read in its expression`);
        assert.ok(read.some((r) => r.check === name && r.what.startsWith('column ')), `${name}: a column of a collation, read`);
    }
    assert.deepEqual(nondeterministic(read), [], 'every collation core.tags_hold compares in, deterministic');
    // The controls mark the catalog by hand: a server built without ICU makes no nondeterministic collation.
    const marked = await rolledBack(async (tx) => {
        await tx`CREATE COLLATION core.tags_hold_marked (provider = libc, locale = 'C')`;
        await tx`UPDATE pg_catalog.pg_collation SET collisdeterministic = false WHERE oid = 'core.tags_hold_marked'::pg_catalog.regcollation`;
        await tx`ALTER TABLE core.passages ALTER COLUMN text TYPE text COLLATE core.tags_hold_marked`;
        return nondeterministic(await collatedOf(tx));
    });
    assert.deepEqual(marked, ['passages_tags_hold_chk: column text, tags_hold_marked', 'passages_tags_hold_chk: its call, tags_hold_marked']);
    const defaultMarked = await rolledBack(async (tx) => {
        await tx`UPDATE pg_catalog.pg_collation SET collisdeterministic = false WHERE collname = 'default' AND collnamespace = 'pg_catalog'::pg_catalog.regnamespace`;
        return nondeterministic(await collatedOf(tx));
    });
    assert.deepEqual(defaultMarked, nondeterministic(read.map((r) => ({ ...r, deterministic: false }))), 'every collation read, the default\'s');
});

// ------------------------------------------------------------------------------------------------ the fingerprint of a first stage

test('a first stage whose fingerprint is not its passages\' is refused at the commit, GB011, the passages\' its hint; one whose fingerprint is theirs commits, its row written at stage 1 or moved there; seen red with the triggers dropped', async () => {
    const D = doc('a');
    const WRONG = 'f'.repeat(64);
    const written = (fingerprint: string) => async (tx: Q) => {
        await tx`INSERT INTO core.documents ${tx(documentRow(P, D, { source_fingerprint: fingerprint }))}`;
        await tx`INSERT INTO core.passages ${tx(passageRows(P, D, PASSAGES))}`;
    };
    assert.equal(await atCommit(written(WRONG)), `GB011 ${sourceFingerprint(PASSAGES)}`, 'its row written at stage 1');
    assert.equal(await withDropped([['documents_fingerprint_insert', 'documents']], written(WRONG)), 'committed', 'seen red: the insert\'s trigger dropped');
    assert.equal(await atCommit(written(sourceFingerprint(PASSAGES))), 'committed', 'its passages\' fingerprint');
    // Moved to stage 1 of a new version, its passages replaced.
    const next: readonly FingerprintedPassage[] = [{ ordinal: 1, page: 3, isTable: true, text: 'TEST\tthe second version' }];
    const moved = (fingerprint: string) => async (tx: Q) => {
        await tx`UPDATE core.documents SET received_version = 2, version = 2, stage = 1, source_fingerprint = ${fingerprint}, erasure_mark = '{2,1,0}'
            WHERE project_id = ${P} AND document_id = ${D}`;
        await tx`DELETE FROM core.passages WHERE project_id = ${P} AND document_id = ${D}`;
        await tx`INSERT INTO core.passages ${tx(passageRows(P, D, next, 2))}`;
    };
    assert.equal(await atCommit(moved(sourceFingerprint(PASSAGES))), `GB011 ${sourceFingerprint(next)}`, 'the version before\'s fingerprint, kept');
    assert.equal(await withDropped([['documents_fingerprint_update', 'documents']], moved(WRONG)), 'committed', 'seen red: the update\'s trigger dropped');
    assert.equal(await atCommit(moved(sourceFingerprint(next))), 'committed', 'the new version\'s passages\' fingerprint');
    // A first stage that cuts no passage: the fingerprint of none.
    assert.equal(await atCommit((tx) => firstStage(tx, P, doc('b'), [])), 'committed');
});

test('a later stage and an erasure\'s rewrite of the passages are not checked; a document deleted since passes', async () => {
    const D = doc('c');
    assert.equal(await atCommit((tx) => firstStage(tx, P, D)), 'committed');
    // An erasure rewrites a passage's text in place, a name in it written [REDACTED]: no transition, no check; the fingerprint stays the source's.
    assert.equal(await atCommit((tx) => tx`UPDATE core.passages SET text = ${`TEST The minutes of ${REDACTED}.`} WHERE project_id = ${P} AND document_id = ${D} AND ordinal = 1`),
        'committed', 'the erasure\'s rewrite');
    const [row] = await s.sql<{ stored: string; now: string }[]>`SELECT source_fingerprint AS stored, core.source_fingerprint(project_id, document_id) AS now
        FROM core.documents WHERE project_id = ${P} AND document_id = ${D}`;
    assert.ok(row!.stored === sourceFingerprint(PASSAGES) && row!.now !== row!.stored, 'the passages are no longer what the first stage stored');
    assert.equal(await atCommit((tx) => toSecond(tx, P, D)), 'committed', 'a later stage');
    // A first stage of a document the transaction deletes after it: no stage committed, nothing held.
    assert.equal(await atCommit(async (tx) => {
        await tx`INSERT INTO core.documents ${tx(documentRow(P, doc('d'), { source_fingerprint: 'f'.repeat(64) }))}`;
        await tx`DELETE FROM core.documents WHERE project_id = ${P} AND document_id = ${doc('d')}`;
    }), 'committed', 'a document deleted since');
});

test('the fingerprint\'s recipe in TypeScript is core.source_fingerprint\'s, byte for byte, on the texts where the two could part', async () => {
    // Tabs and line feeds inside a text, characters outside the basic plane and of two and three bytes, the placeholder, a page of two
    // digits, and twelve passages, whose ordinals sort as numbers, 10 after 9; and a document of none.
    const passages: FingerprintedPassage[] = Array.from({ length: 12 }, (_, i) => ({
        ordinal: 12 - i, page: 1 + 9 * (i % 2), isTable: i % 3 === 0,
        text: [`TEST ${i}`, 'a\tb', 'line one\nline two', '\u{1F600} \u{1F468}\u200D\u{1F469}', '\u00e9 \u00fc \u6f22\u5b57', REDACTED, ' ', 'x\r\ny'][i % 8]!,
    }));
    const D = doc('e');
    const got = await (async () => {
        let out: string | undefined;
        await s.sql.begin(async (tx) => {
            await tx`INSERT INTO core.documents ${tx(documentRow(P, D, { source_fingerprint: sourceFingerprint(passages) }))}`;
            await tx`INSERT INTO core.passages ${tx(passageRows(P, D, passages))}`;
            out = (await tx<{ f: string }[]>`SELECT core.source_fingerprint(${P}, ${D}) AS f`)[0]!.f;
            throw new RolledBack();
        }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
        return out;
    })();
    assert.equal(got, sourceFingerprint(passages));
    const [none] = await s.sql<{ f: string }[]>`SELECT core.source_fingerprint(${P}, ${doc('0')}) AS f`;
    assert.equal(none!.f, sourceFingerprint([]));
    assert.equal(none!.f, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'the SHA-256 of no byte');
});
