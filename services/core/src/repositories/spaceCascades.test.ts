// What a passage's delete, a record's and a version's replacement plan and lock: their own Space's partitions of core.passage_lexicon
// and core.record_vectors, never another Space's, read in pg_locks inside the transaction through the product's client, which plans
// each run for its values (packages/db, STATEMENT_POLICY); under a generic plan, every Space's. The keys of the cascades carry the
// Space's key, and a passage's is its document's, held at the commit (passages_version_fk): with keys that name no Space, a cascade
// plans and locks every Space's partition and its indexes, some five locks a Space for a passage, four for a record and nine for a
// version's replacement. Invented text. Needs a server (testing/scratchDatabase.ts).

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql, type SQL } from 'drizzle-orm';
import type { Transaction } from '../../../../packages/db/src/index.ts';
import { BASE_VOCABULARY } from '../catalog/typeContract.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { recordTypes } from '../schema/index.ts';
import { spaceKeyOf } from '../search/lexical.ts';
import { postgresError } from './postgresError.ts';
import { createScratchDatabase, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import {
    WAITS, claimed, embedder, firstPorts, laterDoubles, laterPorts, reachedBy, receive, relayed, stageJob, stageWorld, throughStages,
} from './testing/stageWorld.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const OWNER = 'owner-cascades';
const WRITER = 'writer-cascades';
const MINE = 'prj-cascades-mine';
const THEIRS = 'prj-cascades-theirs';
const SPACE = 'space-cascades';
const DOCUMENT = `doc_${'c'.repeat(32)}`;
const FINGERPRINT = 'f'.repeat(64);
const RECORDS = ['c1'.repeat(16), 'c2'.repeat(16)];
/** The write the lease's records name (memories_tier3_ns_fk), reserved in their transaction. */
const WRITE = 'c5'.repeat(8);
const QUILL = `[PERSON_${'c3'.repeat(8)}]`;

/** Spaces more, alternately of the project and of another one, each made with its two partitions at its commit. */
async function spaces(project: string, other: string, from: number, to: number): Promise<void> {
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name)
        SELECT CASE WHEN g % 2 = 0 THEN ${other} ELSE ${project} END, 'space-more-' || g, 'TEST Space' FROM pg_catalog.generate_series(${from}::int, ${to}::int) AS g`;
}

/** The Spaces of the database, as the catalog holds their partitions of core.passage_lexicon. */
async function spacesInTheDatabase(): Promise<number> {
    const [row] = await s.sql<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_catalog.pg_class
        WHERE relnamespace = 'core'::regnamespace AND relispartition AND relname LIKE 'passage\\_lexicon\\_%' AND relkind = 'r'`;
    return row!.n;
}

/**
 * The relations of core the backend `pid` holds a lock on, each partition of a Space named by whose Space it is, `own`'s or another's, and
 * each index by its table's name -- Postgres cuts a partition's index's name past 63 bytes --; and how many locks it holds in all. Read on
 * `db`: the backend's own transaction, or another connection.
 */
async function locksOf(db: Pick<Transaction, 'execute'>, pid: SQL, own: string) {
    const rows = await db.execute<{ relname: string; owner: string; total: number }>(sql`SELECT c.relname, COALESCE(t.relname, c.relname) AS owner,
            (SELECT pg_catalog.count(*) FROM pg_catalog.pg_locks a WHERE a.pid = ${pid})::int AS total
        FROM pg_catalog.pg_locks l JOIN pg_catalog.pg_class c ON c.oid = l.relation
        LEFT JOIN pg_catalog.pg_index i ON i.indexrelid = c.oid LEFT JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
        WHERE l.pid = ${pid} AND l.locktype = 'relation' AND c.relnamespace = 'core'::pg_catalog.regnamespace ORDER BY 2, 1`);
    const whose = (name: string) => name.replace(/[0-9a-f]{32}/, (key) => (key === own ? '<its Space>' : '<another Space>'));
    const relations = rows.map((r) => (r.owner === r.relname ? whose(r.owner) : `${whose(r.owner)}: an index`));
    return { relations, total: rows[0]?.total ?? 0, others: relations.filter((r) => r.includes('<another Space>')) };
}

class RolledBack extends Error {}

/** What a transaction of the product's client holds after `work`, read in it, and the transaction rolled back. */
async function heldAfter(work: (tx: Transaction) => Promise<unknown>, own: string) {
    let held: Awaited<ReturnType<typeof locksOf>> | undefined;
    await s.db.transaction(async (tx) => {
        await work(tx);
        held = await locksOf(tx, sql`pg_catalog.pg_backend_pid()`, own);
        throw new RolledBack();
    }).catch((error: unknown) => { if (!(error instanceof RolledBack)) throw error; });
    return held!;
}

/** The lease, of a document at its third stage in the Space: three passages, each with its words, and two records, on the first two. */
async function plantLease(): Promise<void> {
    await s.sql`INSERT INTO core.users (subject) VALUES (${OWNER}), (${WRITER})`;
    for (const project of [MINE, THEIRS]) {
        await s.sql`INSERT INTO core.projects (project_id, owner_id, project_name) VALUES (${project}, ${OWNER}, 'TEST cascades')`;
        await s.db.insert(recordTypes).values(BASE_VOCABULARY.map((t) => ({ ...t, projectId: project })));
    }
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${MINE}, ${SPACE}, 'TEST Space')`;
    await s.sql`INSERT INTO core.documents ${s.sql({ project_id: MINE, cluster_id: SPACE, document_id: DOCUMENT, owner_kind: 'subject', owner_id: WRITER,
        source_doc: `pdf_${'c'.repeat(16)}`, received_version: 1 })}`;
    await s.sql.begin(async (tx) => {
        await tx`UPDATE core.documents SET version = 1, stage = 3, version_at = now(), version_ticket = 1, speaker = 'person', source = 'document', source_fingerprint = ${FINGERPRINT}, erasure_mark = ${[1, 3, 0]}, records_mark = 0, coverage = ${tx.json({})},
            records_residue = ${tx.json({ sections: 1, unread: 0, saturated: 0, beyondBound: 0, refused: 0, tooLong: 0, dropped: 0, typesAtBound: 0, typesRefused: {} })},
            brief_residue = ${tx.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })} WHERE project_id = ${MINE} AND document_id = ${DOCUMENT}`;
        for (const ordinal of [1, 2, 3]) {
            await tx`INSERT INTO core.passages ${tx({ project_id: MINE, document_id: DOCUMENT, version: 1, ordinal, page: 1, is_table: false,
                text: `${QUILL} signed the lease, part ${ordinal}.`, tags: [QUILL], space_key: spaceKeyOf(MINE, SPACE) })}`;
        }
        await tx`INSERT INTO core.passage_lexicon (space_key, project_id, cluster_id, document_id, ordinal, owner_kind, owner_id, space_publication, lexicon)
            SELECT d.space_key, d.project_id, d.cluster_id, d.document_id, p.ordinal, d.owner_kind, d.owner_id, d.space_publication, p.text
            FROM core.documents d JOIN core.passages p ON p.project_id = d.project_id AND p.document_id = d.document_id
            WHERE d.project_id = ${MINE} AND d.document_id = ${DOCUMENT}`;
        await tx`INSERT INTO core.tier3_namespaces ${tx({ project_id: MINE, ns: WRITE, owner_kind: 'family', cluster_id: SPACE, memory_id: 'c5'.repeat(16), masked_by: 'TEST' })}`;
        for (const [i, memory] of RECORDS.entries()) {
            await tx`INSERT INTO core.memories ${tx({ project_id: MINE, cluster_id: SPACE, memory_id: memory, owner_kind: 'subject', owner_id: WRITER,
                memory_type: 'event', type_version: 1, document_id: DOCUMENT, document_version: 1, source_fingerprint: FINGERPRINT, passage_ordinal: i + 1,
                erasure_mark: 0, evidence: `${QUILL} signed the lease`, tags: [QUILL], content: `${QUILL} rents the depot.`, extracted_fields: tx.json({}),
                entity_anchors: [QUILL], tier3_ns: WRITE })}`;
        }
        await tx`INSERT INTO core.record_vectors (space_key, project_id, cluster_id, memory_id)
            SELECT space_key, project_id, cluster_id, memory_id FROM core.memories WHERE project_id = ${MINE} AND document_id = ${DOCUMENT}`;
    });
}

/** The rows the lease's passage 3 and record 1 hold in their Space's partitions, as a transaction sees them. */
async function partitionRows(tx: Transaction) {
    const [row] = await tx.execute<{ words: number; vectors: number }>(sql`SELECT
        (SELECT pg_catalog.count(*) FROM core.passage_lexicon WHERE space_key = ${spaceKeyOf(MINE, SPACE)} AND project_id = ${MINE} AND document_id = ${DOCUMENT} AND ordinal = 3)::int AS words,
        (SELECT pg_catalog.count(*) FROM core.record_vectors WHERE space_key = ${spaceKeyOf(MINE, SPACE)} AND project_id = ${MINE} AND memory_id = ${RECORDS[0]!})::int AS vectors`);
    return { words: row!.words, vectors: row!.vectors };
}

test('@lesson one passage\'s delete and one record\'s take the same locks with 3 Spaces in the database as with 60, another project\'s among them: their own Space\'s partitions, never another\'s; the cascade takes the rows', WAITS, async () => {
    await plantLease();
    await spaces(MINE, THEIRS, 2, 3);
    const own = spaceKeyOf(MINE, SPACE);
    const passage = (tx: Transaction) => tx.execute(sql`DELETE FROM core.passages WHERE project_id = ${MINE} AND document_id = ${DOCUMENT} AND ordinal = 3`);
    const record = (tx: Transaction) => tx.execute(sql`DELETE FROM core.memories WHERE project_id = ${MINE} AND cluster_id = ${SPACE} AND memory_id = ${RECORDS[0]!}`);
    const taken: Array<{ words: number; vectors: number }> = [];
    const measured = async () => ({
        passage: await heldAfter(async (tx) => { await passage(tx); taken.push(await partitionRows(tx)); }, own),
        record: await heldAfter(async (tx) => { await record(tx); taken.push(await partitionRows(tx)); }, own),
    });
    assert.equal(await spacesInTheDatabase(), 3);
    const few = await measured();
    await spaces(MINE, THEIRS, 4, 60);
    assert.equal(await spacesInTheDatabase(), 60);
    const many = await measured();
    for (const [what, held] of Object.entries({ 'the passage at 3 Spaces': few.passage, 'the record at 3 Spaces': few.record, 'the passage at 60': many.passage,
        'the record at 60': many.record })) {
        assert.deepEqual(held.others, [], `${what}: no other Space's partition, nor its index, planned and locked`);
    }
    // The controls: each cascade planned its own Space's partition, and took the row there.
    assert.ok(few.passage.relations.includes('passage_lexicon_<its Space>'), few.passage.relations.join(', '));
    assert.ok(few.record.relations.includes('record_vectors_<its Space>'), few.record.relations.join(', '));
    assert.deepEqual(taken, [{ words: 0, vectors: 1 }, { words: 1, vectors: 0 }, { words: 0, vectors: 1 }, { words: 1, vectors: 0 }],
        'the passage\'s delete takes its words, the record\'s its vector, each beside the other\'s row');
    assert.deepEqual(many.passage.relations, few.passage.relations, 'the passage\'s delete: the same relations at 60 Spaces as at 3');
    assert.deepEqual(many.record.relations, few.record.relations, 'the record\'s delete: the same relations at 60 Spaces as at 3');
    assert.deepEqual([many.passage.total, many.record.total], [few.passage.total, few.record.total], 'and the same count of locks');
});

// @lesson -- red with a generic plan's cascade taking its own Space's partition alone: the product's client plans each run for its values
// (packages/db, STATEMENT_POLICY, force_custom_plan) since Postgres 17 locks every partition of a generic plan as its executor starts.
test('the same passage\'s delete under a generic plan, as a session that plans so may take it, locks other Spaces\' partitions: why the product\'s client plans each run for its values', WAITS, async () => {
    const own = spaceKeyOf(MINE, SPACE);
    const delete3 = sql`DELETE FROM core.passages WHERE project_id = ${MINE} AND document_id = ${DOCUMENT} AND ordinal = 3`;
    const custom = await heldAfter((tx) => tx.execute(delete3), own);
    const generic = await heldAfter(async (tx) => {
        await tx.execute(sql`SET LOCAL plan_cache_mode = force_generic_plan`);
        await tx.execute(delete3);
    }, own);
    assert.deepEqual(custom.others, [], 'the control: the product\'s custom plan, its own Space\'s alone');
    assert.ok(generic.others.length >= 59, `the generic plan's: another Space's partitions, ${generic.others.length}`);
});

test('@lesson a version\'s replacement, the first stage of a new version, takes no lock of another Space\'s partition: its COMMIT held, its own Space\'s locked, and its passages name their document\'s key', WAITS, async (t) => {
    const w = await stageWorld(s);
    const rows = searchWorld(s);
    const other = `${w.projectId}-other`;
    await rows.project(other, w.owner);
    await spaces(w.projectId, other, 1, 12);
    const own = spaceKeyOf(w.projectId, w.clusterId);
    const doubles = laterDoubles([QUILL]);
    const first = await receive(s, w, { content: `${QUILL} signed the lease of the depot for three years.` });
    const three = await throughStages(s, w, first, 3, doubles);
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), three)).kind, 'committed', 'the first version through its third stage');
    const [before] = await s.sql<{ words: number; vectors: number }[]>`SELECT
        (SELECT count(*)::int FROM core.passage_lexicon WHERE space_key = ${own} AND document_id = ${first.documentId}) AS words,
        (SELECT count(*)::int FROM core.record_vectors v JOIN core.memories m USING (space_key, project_id, cluster_id, memory_id)
          WHERE v.space_key = ${own} AND m.document_id = ${first.documentId}) AS vectors`;
    assert.ok(before!.words >= 1 && before!.vectors >= 1, `the control: the version replaced has words and a record's vector (${JSON.stringify(before)})`);

    const second = await receive(s, w, { content: `${QUILL} renewed the lease of the depot.`, memoryId: first.memoryId });
    assert.deepEqual([second.documentId, second.version], [first.documentId, 2]);
    const [job] = await claimed(s, [stageJob(second, 1)]);
    const { relay, db, pid } = await relayed(t, s, { holdingText: 'commit\0' });
    const backend = await pid();
    relay.hold(true);
    const held = relay.nextHeld();
    const stage = runStageOne(firstPorts(w, db, embedder()), job!);
    await reachedBy(held, stage, 'its COMMIT, held at the relay');
    const locks = await locksOf(s.db, sql`${backend}::pg_catalog.int4`, own);
    relay.hold(false);
    relay.release();
    assert.equal((await stage).kind, 'committed');
    assert.deepEqual(locks.others, [], 'no other Space\'s partition, nor its index, planned and locked by the replacement');
    assert.ok(locks.relations.includes('passage_lexicon_<its Space>') && locks.relations.includes('record_vectors_<its Space>'),
        `the control: the replacement's cascades planned its own Space's partitions (${locks.relations.join(', ')})`);
    const keys = await s.sql<{ key: string; n: number }[]>`SELECT p.space_key AS key, count(*)::int AS n FROM core.passages p
        WHERE p.project_id = ${w.projectId} AND p.document_id = ${first.documentId} GROUP BY 1`;
    const [document] = await s.sql<{ key: string }[]>`SELECT space_key AS key FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${first.documentId}`;
    assert.deepEqual(keys.map((k) => k.key), [own], 'every passage of the version names one key');
    assert.equal(document!.key, own, 'its document\'s, of its project and its Space');
    const [after] = await s.sql<{ words: number; vectors: number }[]>`SELECT
        (SELECT count(*)::int FROM core.passage_lexicon WHERE space_key = ${own} AND document_id = ${first.documentId}) AS words,
        (SELECT count(*)::int FROM core.record_vectors v WHERE v.space_key = ${own} AND v.memory_id IN (SELECT memory_id FROM core.memories WHERE document_id = ${first.documentId})) AS vectors`;
    assert.deepEqual(after, { words: keys[0]!.n, vectors: 0 }, 'the cascade took the version before\'s words and its records\' vectors; the new version\'s words are in');
});

test('@lesson a passage naming another Space\'s key than its document\'s commits nowhere: passages_version_fk refuses it; its document\'s key is admitted', WAITS, async () => {
    const w = await stageWorld(s);
    await searchWorld(s).space(w.projectId, 'space-elsewhere');
    const written = await receive(s, w, { content: `${QUILL} keeps the keys of the depot.` });
    const [job] = await claimed(s, [stageJob(written, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed');
    /** How a passage more of the version, naming `key`, ends once the key is checked: `admitted`, or the SQLSTATE and the constraint. */
    const ends = async (key: string) => {
        try {
            await s.sql.begin(async (tx) => {
                await tx`SET CONSTRAINTS core.passages_version_fk IMMEDIATE`;
                await tx`INSERT INTO core.passages ${tx({ project_id: w.projectId, document_id: written.documentId, version: written.version, ordinal: 99, page: 1,
                    is_table: false, text: 'TEST a passage more.', space_key: key })}`;
                throw new RolledBack();
            });
        } catch (error) {
            if (error instanceof RolledBack) return 'admitted';
            const failure = postgresError(error);
            if (failure === null) throw error;
            return `${failure.code} ${failure.constraint ?? ''}`;
        }
        throw new Error('the transaction was not rolled back');
    };
    assert.equal(await ends(spaceKeyOf(w.projectId, w.clusterId)), 'admitted', 'the control: its document\'s Space\'s key');
    assert.equal(await ends(spaceKeyOf(w.projectId, 'space-elsewhere')), '23503 passages_version_fk', 'another Space of its project');
});
