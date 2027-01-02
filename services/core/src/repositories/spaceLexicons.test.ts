// A Space's partitions of core.passage_lexicon and core.record_vectors, their BM25 and HNSW indexes (services/core/db/space_lexicon.sql,
// spaceLexicons.ts), on a database made from the delivered DDL: made at the commit that makes the Space and dropped at the one that
// deletes it, named by the key the database and lexical.ts compute alike; a first stage writes each passage's words with its document's
// read facts; a Space's statistics are its own; the upkeep a person's erasure or a document's deletion asks leaves them with what they
// replaced, which VACUUM alone does not do, the rebuild concurrent and put off while this database holds an older snapshot, never another's;
// and it takes the vectors cleared out of the HNSW indexes of the Spaces touched, and only theirs. Invented text. Needs a server.

import { after, before, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import postgres from 'postgres';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { lexicalText, lexiconOfSpace, recordVectorsOfSpace, spaceKeyOf } from '../search/lexical.ts';
import { connectDatabase, type Database, type DatabaseHandle, type Transaction } from '../../../../packages/db/src/index.ts';
import type { TextInPlace } from '../../../../packages/masker-wire/src/index.ts';
import { connectMaintenance } from '../process/settings.ts';
import { createUpkeepRunner } from '../worker/upkeepRunner.ts';
import { makeSpace } from './creations.ts';
import { rebuildLexicons, snapshotsBefore } from './spaceLexicons.ts';
import { eraseDocument, erasePerson } from './storeErasure.ts';
import { createScratchDatabase, maintenanceUrl, twinOf, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { answersHeld, answersHeldWithin, held, soon } from './testing/held.ts';
import { failureCode, postgresError } from './postgresError.ts';
import { sessionProof } from './testing/classesWorld.ts';
import { searchWorld } from './testing/searchWorld.ts';
import {
    CLUSTER_WAITS, WAITS, claimed, clusterPast, embedder, firstPorts, lockWaits, pinWaits, receive, snapshotsGone, stageJob, stageWorld, upkeepServed,
    vectorOf, type StageWorld,
} from './testing/stageWorld.ts';
import { within } from '../../../../tools/tests/testing/within.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const HER = `[PERSON_${'a1'.repeat(8)}]`;
const hex = (bytes: number) => randomBytes(bytes).toString('hex');

/** The relations named, as the catalog holds them: each one's kind and whether it is a partition. */
async function relations(names: readonly string[]) {
    const rows = await s.sql<{ relname: string; relkind: string; relispartition: boolean }[]>`SELECT relname, relkind, relispartition FROM pg_catalog.pg_class
        WHERE relnamespace = 'core'::regnamespace AND relname = ANY (${names as string[]}::text[]) ORDER BY relname`;
    return rows.map((r) => ({ relname: r.relname, relkind: r.relkind, relispartition: r.relispartition }));
}

/** A document of one page written and staged in `w`'s Space: its first stage committed, its brief's job claimed and left. */
async function written(w: StageWorld, content: string, publish = false) {
    const one = await receive(s, w, { content, page: { sourceDoc: `pdf_${hex(8)}`, number: 1 }, publish });
    const [job] = await claimed(s, [stageJob(one, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed');
    await claimed(s, [stageJob(one, 2)]);
    return one;
}

/** A passage's score for `query` under its Space's own index, read on the partition as the search reads it. */
async function scoreOf(w: StageWorld, documentId: string, query: string): Promise<number> {
    const { partition, index } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const [row] = await s.sql<{ score: number }[]>`SELECT (lexicon OPERATOR(extensions.<@>) extensions.to_bm25query(${query}, ${`core.${index}`}))::float8 AS score
        FROM ${s.sql('core')}.${s.sql(partition)} WHERE document_id = ${documentId} AND ordinal = 1`;
    return row!.score;
}

/** The same passage's score under a fresh index over the partition's live rows alone: what a Space's statistics are with nothing erased. */
async function freshScoreOf(w: StageWorld, documentId: string, query: string): Promise<number> {
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    return s.sql.begin(async (tx) => {
        await tx`CREATE TEMP TABLE live ON COMMIT DROP AS SELECT document_id, ordinal, lexicon FROM ${tx('core')}.${tx(partition)}`;
        await tx`CREATE INDEX live_bm25 ON pg_temp.live USING bm25 (lexicon) WITH (text_config = 'english')`;
        const [row] = await tx<{ score: number }[]>`SELECT (lexicon OPERATOR(extensions.<@>) extensions.to_bm25query(${query}, 'live_bm25'))::float8 AS score
            FROM pg_temp.live WHERE document_id = ${documentId} AND ordinal = 1`;
        return row!.score;
    });
}

/** The indexes of `w`'s Space's partition the catalog marks invalid: what a rebuild cut short leaves. */
async function invalidIndexes(w: StageWorld): Promise<string[]> {
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const rows = await s.sql<{ relname: string }[]>`SELECT c.relname FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid
        WHERE i.indrelid = ${`core.${partition}`}::regclass AND NOT i.indisvalid ORDER BY c.relname`;
    return rows.map((r) => r.relname);
}

/** The HNSW indexes of the tables named, as the catalog holds them: each table and how many it has. */
async function hnswOn(tables: readonly string[]) {
    return (await s.sql<{ on: string; n: number }[]>`SELECT t.relname AS on, count(*)::int AS n FROM pg_catalog.pg_index i
        JOIN pg_catalog.pg_class c ON c.oid = i.indexrelid JOIN pg_catalog.pg_am am ON am.oid = c.relam JOIN pg_catalog.pg_class t ON t.oid = i.indrelid
        WHERE t.relnamespace = 'core'::regnamespace AND t.relname = ANY (${tables as string[]}::text[]) AND am.amname = 'hnsw' GROUP BY 1 ORDER BY 1`).map((r) => ({ on: r.on, n: r.n }));
}

/** The vacuums a Space's two partitions have had, summed, as the server counts them. */
async function vacuumsOf(w: StageWorld): Promise<number> {
    const key = spaceKeyOf(w.projectId, w.clusterId);
    const [row] = await s.sql<{ n: number }[]>`SELECT coalesce(sum(vacuum_count), 0)::int AS n FROM pg_catalog.pg_stat_all_tables
        WHERE schemaname = 'core' AND relname IN (${lexiconOfSpace(key).partition}, ${recordVectorsOfSpace(key).partition})`;
    return row!.n;
}

/** A second Space of `w`'s project, its writer a member: a world that writes there. */
async function otherSpace(w: StageWorld, clusterId: string): Promise<StageWorld> {
    const rows = searchWorld(s);
    await rows.space(w.projectId, clusterId);
    await rows.member(w.projectId, clusterId, w.writer);
    return { ...w, clusterId };
}

test('@lesson a Space made has its partition and BM25 index at its commit, named by the key both sides compute; deleted, its partition goes at its commit', WAITS, async () => {
    const w = await stageWorld(s);
    const key = spaceKeyOf(w.projectId, w.clusterId);
    const [{ md5 }] = await s.sql<{ md5: string }[]>`SELECT pg_catalog.md5(${w.projectId} || '/' || ${w.clusterId}) AS md5`;
    assert.equal(md5, key, "lexical.ts's key is the database's");
    const { partition, index } = lexiconOfSpace(key);
    assert.deepEqual(await relations([partition, index]), [
        { relname: partition, relkind: 'r', relispartition: true }, { relname: index, relkind: 'i', relispartition: false },
    ]);
    // Made in an open transaction, the Space has no partition until it commits: the constraint trigger runs at the commit.
    const later = lexiconOfSpace(spaceKeyOf(w.projectId, 'space-later'));
    await s.sql.begin(async (tx) => {
        await tx`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, 'space-later', 'A later Space')`;
        assert.equal((await tx`SELECT 1 FROM pg_catalog.pg_class WHERE relname = ${later.partition}`).length, 0, 'none before the commit');
    });
    assert.equal((await relations([later.partition])).length, 1, 'made at the commit');
    await s.sql`DELETE FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = 'space-later'`;
    assert.deepEqual(await relations([later.partition, later.index]), [], 'dropped with the Space at its commit');
    assert.deepEqual(await rebuildLexicons(s.db, [spaceKeyOf(w.projectId, 'space-later')]), { rebuilt: [], held: [], putOff: [] },
        'a Space with no partition has no index to rebuild');
});

test('@lesson a first stage writes each passage\'s words as lexicalText reads its text, in its Space\'s partition, with its document\'s read facts', WAITS, async () => {
    const w = await stageWorld(s);
    const content = `TEST ${HER} signed the Quokka lease.\n\nIts rent | [AMOUNT_${'b2'.repeat(8)}_1]`;
    const one = await written(w, content, true);
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const rows = await s.sql<{ ordinal: number; lexicon: string; text: string; same_facts: boolean }[]>`SELECT l.ordinal, l.lexicon, p.text,
            (l.cluster_id = d.cluster_id AND l.owner_kind = d.owner_kind AND l.owner_id = d.owner_id
             AND l.space_publication IS NOT DISTINCT FROM d.space_publication AND l.space_key = pg_catalog.md5(d.project_id || '/' || d.cluster_id)) AS same_facts
        FROM ${s.sql('core')}.${s.sql(partition)} l JOIN core.passages p USING (project_id, document_id, ordinal)
        JOIN core.documents d USING (project_id, document_id) WHERE l.document_id = ${one.documentId} ORDER BY l.ordinal`;
    assert.equal(rows.length, 2, 'a passage of prose and one of a table');
    for (const row of rows) {
        assert.equal(row.lexicon, lexicalText(row.text));
        assert.equal(row.same_facts, true, 'the Space, writer and publication of the document, published here');
    }
    assert.match(rows[0]!.lexicon, new RegExp(`person${'a1'.repeat(8)}`));
});

test('@lesson a Space\'s statistics are its own: the same words written in another Space of the project move no score of its passages', WAITS, async () => {
    const w = await stageWorld(s);
    const one = await written(w, 'TEST The quokka survey counted the herd.');
    await written(w, 'TEST The ledger of the year, in another hand.');
    const before = await scoreOf(w, one.documentId, 'quokka survey');
    const b = await otherSpace(w, 'space-quokkas');
    for (let n = 0; n < 6; n++) await written(b, `TEST quokka quokka sighting ${n}`);
    assert.equal(await scoreOf(w, one.documentId, 'quokka survey'), before, 'another Space\'s rows are not in this Space\'s statistics');
    // The control: the same rows written in this Space move the score, so the measure above sees statistics.
    for (let n = 0; n < 6; n++) await written(w, `TEST quokka quokka sighting ${n}`);
    assert.notEqual(await scoreOf(w, one.documentId, 'quokka survey'), before);
});

/** The upkeep the deletions asked, its runner's pass at `clock` given: how many targets it served. */
async function upkept(t: TestContext, clock: () => number): Promise<number> {
    const runner = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, now: clock });
    t.after(() => runner.close());
    return runner.pass();
}

test('@lesson a document deleted leaves its Space\'s statistics: its index rebuilt by the upkeep its deletion asks, where a VACUUM leaves the deleted rows\' words', WAITS, async (t) => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The quokka census of the hill.');
    const gone = [];
    for (let n = 0; n < 4; n++) gone.push(await written(w, `TEST quokka quokka report ${n}`));
    const stale = await scoreOf(w, kept.documentId, 'quokka');
    // Deleted by hand and vacuumed, its rows still weigh: VACUUM rewrites a segment only once half of it is dead.
    await s.sql`DELETE FROM core.documents WHERE project_id = ${w.projectId} AND document_id = ${gone[0]!.documentId}`;
    await s.sql`VACUUM core.passage_lexicon`;
    assert.equal(await scoreOf(w, kept.documentId, 'quokka'), stale, 'the deleted rows still in the statistics');
    // Deleted by the product's path, the Space's index is rebuilt by the upkeep it asks: the score is the one the live rows alone give.
    for (const doc of gone.slice(1)) assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: doc.documentId }), { erased: true });
    assert.equal(await scoreOf(w, kept.documentId, 'quokka'), stale, 'the deletion itself leaves the index to its upkeep');
    assert.ok(await upkeepServed(t, s) > 0, 'the upkeep served');
    const after = await scoreOf(w, kept.documentId, 'quokka');
    assert.notEqual(after, stale);
    assert.equal(after, await freshScoreOf(w, kept.documentId, 'quokka'));
});

// @lesson -- red with the upkeep run whatever snapshot is there (upkeep.ts, runUpkeep): the rebuild of the Space waited for the reader inside
// the worker's run, or a vacuum under it kept the deleted rows' versions and counted its asks served.
test('@lesson a reader of the same database, its snapshot older than a document\'s deletion, puts its upkeep off: the index as it was while it reads; once it ended, rebuilt', WAITS, async (t) => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The quokka census of the hill.');
    const gone = await written(w, 'TEST quokka quokka report 1');
    await written(w, 'TEST quokka quokka report 2');
    const stale = await scoreOf(w, kept.documentId, 'quokka');
    let clock = 0;
    const reader = await s.sql.reserve();
    try {
        await reader`BEGIN ISOLATION LEVEL REPEATABLE READ`;
        await reader`SELECT 1`;
        assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: gone.documentId }), { erased: true });
        // The runner's clock past the asks' instant, the database's: they are due.
        clock = Date.now() + 1_000;
        assert.equal(await upkept(t, () => clock), 0, 'nothing served while the older snapshot reads');
        const [held] = await s.sql<Array<{ failure: string }>>`SELECT last_failure AS failure FROM core.upkeep_asks
            WHERE kind = 'space' AND target = ${spaceKeyOf(w.projectId, w.clusterId)}`;
        assert.equal(held?.failure, 'snapshot_held');
        assert.equal(await scoreOf(w, kept.documentId, 'quokka'), stale, 'the index as it was');
        await reader`COMMIT`;
    } finally {
        await reader`ROLLBACK`;
        reader.release();
    }
    clock += 10 * 60_000;
    assert.ok(await upkept(t, () => clock) > 0, 'served once the reader ended');
    assert.equal(await scoreOf(w, kept.documentId, 'quokka'), await freshScoreOf(w, kept.documentId, 'quokka'));
});

test('@lesson a transaction of another database, running across a document\'s deletion, neither puts its upkeep off nor puts the deleted rows back in the index', WAITS, async (t) => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The quokka census of the hill.');
    const gone = await written(w, 'TEST quokka quokka report 1');
    await written(w, 'TEST quokka quokka report 2');
    // A transaction with an id of its own, in the cluster's maintenance database: a plain REINDEX's horizon would count it, and with
    // it the deleted rows as alive; the concurrent rebuild builds from its own snapshot, taken after the deletion.
    const elsewhere = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    try {
        await elsewhere.begin(async (open) => {
            await open`SELECT pg_catalog.pg_current_xact_id()`;
            assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: gone.documentId }), { erased: true });
            assert.ok(await upkeepServed(t, s) > 0, 'served, the other database\'s transaction open');
            assert.equal(await scoreOf(w, kept.documentId, 'quokka'), await freshScoreOf(w, kept.documentId, 'quokka'));
        });
    } finally {
        await elsewhere.end({ timeout: 5 });
    }
});

test('@lesson a rebuild cut short while it waits is held, the index as it was; the upkeep after it drops the invalid index it left and rebuilds', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The quokka census of the hill.');
    const gone = await written(w, 'TEST quokka quokka report 1');
    await written(w, 'TEST quokka quokka report 2');
    const stale = await scoreOf(w, kept.documentId, 'quokka');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: gone.documentId }), { erased: true });
    const reader = await s.sql.reserve();
    try {
        await reader`BEGIN ISOLATION LEVEL REPEATABLE READ`;
        await reader`SELECT 1`;
        // A rebuild that started once no older snapshot was there, and meets one taken since: it waits for it.
        const rebuild = rebuildLexicons(s.db, [spaceKeyOf(w.projectId, w.clusterId)]);
        rebuild.catch(() => {});
        await lockWaits(t, s, 1, 'the rebuild, on the reader\'s snapshot', rebuild);
        // Cut short as its statement's bound would: the rebuild cancelled while it waits.
        await s.sql`SELECT pg_catalog.pg_cancel_backend(pid) FROM pg_catalog.pg_stat_activity
            WHERE datname = ${s.name} AND query LIKE 'REINDEX INDEX CONCURRENTLY%'`;
        assert.deepEqual(await rebuild, { rebuilt: [], held: [spaceKeyOf(w.projectId, w.clusterId)], putOff: [] });
        assert.equal(await scoreOf(w, kept.documentId, 'quokka'), stale, 'held: the index as it was, the deleted rows still in it');
        assert.equal((await invalidIndexes(w)).length, 1, 'the new index the rebuild left, invalid');
        await reader`COMMIT`;
    } finally {
        await reader`ROLLBACK`;
        reader.release();
    }
    assert.ok(await upkeepServed(t, s) > 0, 'the upkeep the deletion asked served');
    assert.deepEqual(await invalidIndexes(w), []);
    assert.equal(await scoreOf(w, kept.documentId, 'quokka'), await freshScoreOf(w, kept.documentId, 'quokka'));
});

/** The lesson's database's address, as the cluster's maintenance role connects to it. */
function scratchUrl(): string {
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    return url.toString();
}

/**
 * A rebuild of `w`'s Space's index cut short while it waits for the snapshot `reader` holds -- one of the lesson's own, ended after it,
 * where none is given --, as its statement's bound would: the partition's invalid indexes after it, its leftover one more.
 */
async function leftoverMade(t: TestContext, w: StageWorld, reader?: Awaited<ReturnType<typeof s.sql.reserve>>): Promise<string[]> {
    const holder = reader ?? await s.sql.reserve();
    try {
        if (reader === undefined) {
            await holder`BEGIN ISOLATION LEVEL REPEATABLE READ`;
            await holder`SELECT 1`;
        }
        const before = await invalidIndexes(w);
        const { index } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
        const cut = s.sql`REINDEX INDEX CONCURRENTLY ${s.sql('core')}.${s.sql(index)}`.then(() => 'rebuilt', (error: unknown) => postgresError(error)?.code ?? String(error));
        await lockWaits(t, s, 1, 'the rebuild, on the reader\'s snapshot', cut);
        await s.sql`SELECT pg_catalog.pg_cancel_backend(pid) FROM pg_catalog.pg_stat_activity WHERE datname = ${s.name} AND query LIKE 'REINDEX INDEX CONCURRENTLY%'`;
        assert.equal(await cut, '57014', 'the control: the rebuild cut short');
        const after = await invalidIndexes(w);
        assert.equal(after.length, before.length + 1, 'the control: one invalid index more, its leftover');
        return after;
    } finally {
        if (reader === undefined) {
            await holder`ROLLBACK`;
            holder.release();
        }
    }
}

/** The transaction that made the index `name`: its pg_class row's xmin, read in 64 bits against the next xid. */
async function madeBy(name: string): Promise<string> {
    const [row] = await s.sql<{ made: string }[]>`SELECT (n.next - (n.next - c.xmin::text::int8) % 4294967296)::text AS made
        FROM pg_catalog.pg_class c, (SELECT pg_catalog.pg_snapshot_xmax(pg_catalog.pg_current_snapshot())::text::int8 AS next) AS n
        WHERE c.relnamespace = 'core'::regnamespace AND c.relname = ${name}`;
    return row!.made;
}

/** `w`'s Space's ask of the upkeep: whether it waits and what put it off last, and its horizon; none once served. */
async function spaceAsk(w: StageWorld): Promise<{ due: boolean; failure: string | null; horizon: string } | null> {
    const [row] = await s.sql<{ due: boolean; failure: string | null; horizon: string }[]>`SELECT asked > served AS due, last_failure AS failure,
        horizon::text AS horizon FROM core.upkeep_asks WHERE kind = 'space' AND target = ${spaceKeyOf(w.projectId, w.clusterId)}`;
    return row === undefined ? null : { due: row.due, failure: row.failure, horizon: row.horizon };
}

/** The worker's runner of the upkeep, its rebuilds and vacuums on a connection of their own bounded as the worker's (UPKEEP_STATEMENTS): a pass at `at`. */
function upkeepOnItsConnection(t: TestContext): (at: number) => Promise<number> {
    const maintenance = connectMaintenance({ url: scratchUrl(), max: 1 });
    let clock = 0;
    const runner = createUpkeepRunner({ database: { db: s.db } as DatabaseHandle, maintenance, now: () => clock });
    t.after(async () => {
        await runner.close();
        await maintenance.close();
    });
    return (at) => {
        clock = at;
        return runner.pass();
    };
}

/**
 * Reads of `w`'s Space's leaf on `n` connections without end, each a transaction that counts its rows and holds it a moment, staggered so
 * that at any instant one holds it: how many ended, and their end.
 */
function readsOf(t: TestContext, w: StageWorld, n: number): { reads(): number; end(): Promise<void> } {
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    let stop = false;
    let reads = 0;
    const clients = Array.from({ length: n }, () => postgres(scratchUrl(), { max: 1, onnotice: () => {} }));
    const loops = clients.map(async (c, i) => {
        await new Promise((resolve) => setTimeout(resolve, i * 40));
        while (!stop) {
            await c.begin(async (q) => {
                await q`SELECT count(*) FROM ${q('core')}.${q(partition)}`;
                await q`SELECT pg_catalog.pg_sleep(0.12)`;
            });
            reads += 1;
        }
    });
    let ended: Promise<void> | undefined;
    const end = (): Promise<void> => (ended ??= (async () => {
        stop = true;
        try {
            await Promise.all(loops);
        } finally {
            await Promise.all(clients.map((c) => c.end({ timeout: 5 })));
        }
    })());
    t.after(end);
    return { reads: () => reads, end };
}

/** Resolves once a rebuild of the lesson's database waits on a lock, read where the server says it; `waiter`'s failure where it ends first. */
async function rebuildWaits(t: TestContext, waiter: Promise<unknown>): Promise<void> {
    let settled = false;
    waiter.then(() => { settled = true; }, () => { settled = true; });
    for (;;) {
        const rows = await s.sql`SELECT 1 FROM pg_catalog.pg_stat_activity WHERE datname = ${s.name} AND wait_event_type = 'Lock'
            AND query LIKE 'REINDEX INDEX CONCURRENTLY%'`;
        if (rows.length > 0) return;
        if (settled) {
            await waiter;
            throw new Error('it ended with no rebuild waiting on a lock');
        }
        if (t.signal.aborted) throw new Error('no rebuild waited on a lock');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

/** How many live passages of `w`'s Space its HNSW index finds nearest `text`'s vector, given one candidate: none while a deleted row's element is the nearest. */
async function nearestTo(w: StageWorld, text: string): Promise<number> {
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const rows = await s.sql.begin(async (tx) => {
        for (const setting of ['hnsw.iterative_scan = off', 'hnsw.ef_search = 1', 'enable_seqscan = off']) await tx.unsafe(`SET LOCAL ${setting}`);
        return tx`SELECT document_id FROM ${tx('core')}.${tx(partition)} WHERE embedding IS NOT NULL
            ORDER BY (embedding::extensions.halfvec(1536)) OPERATOR(extensions.<=>) (${`[${vectorOf(text).join(',')}]`}::extensions.halfvec(1536)) LIMIT 1`;
    });
    return rows.length;
}

// @lesson -- red with the leftover's drop waiting for its lock (space_lexicon.sql, space_lexicon_tidied, NOWAIT): a reader of the Space's
// partition held the tidy, and a search of the Space after it waited in line behind the drop; red with the tidy raising 55P03 there,
// telling another transaction than the leftover's making, or keeping the leftover once the partition is free.
test('the drop of an index a rebuild cut short left takes its partition NOWAIT: a reader of the Space has it kept at once, its making told, no read of the Space waiting behind it; the reader gone, it is dropped', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The wombat census of the hill.');
    const gone = await written(w, 'TEST wombat wombat report');
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: gone.documentId }), { erased: true });
    const key = spaceKeyOf(w.projectId, w.clusterId);
    const { partition } = lexiconOfSpace(key);
    const leftovers = await leftoverMade(t, w);
    const tidied = async () => {
        const [row] = await s.sql<{ present: boolean; kept: string | null }[]>`SELECT * FROM core.space_lexicon_tidied(${key}::text)`;
        return { present: row!.present, kept: row!.kept === null ? null : String(row!.kept) };
    };
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM ${q('core')}.${q(partition)} LIMIT 1`);
    const tidy = await soon(tidied().catch((error: unknown) => postgresError(error)?.code ?? String(error)));
    assert.deepEqual(tidy, { present: true, kept: await madeBy(leftovers[0]!) }, 'kept at once, its partition held, the transaction that made it told');
    assert.notEqual(await soon(s.sql`SELECT 1 FROM ${s.sql('core')}.${s.sql(partition)} WHERE document_id = ${kept.documentId}`), 'waiting', 'a read of the Space waits for nothing');
    assert.deepEqual(await invalidIndexes(w), leftovers, 'the leftover kept while the partition is held');
    await letGo();
    assert.deepEqual(await tidied(), { present: true, kept: null }, 'nothing kept once the reader is gone');
    assert.deepEqual(await invalidIndexes(w), [], 'the leftover dropped');
    assert.deepEqual(await rebuildLexicons(s.db, [key]), { rebuilt: [key], held: [], putOff: [] });
});

// @lesson -- red with the tidy raising its 55P03 where a statement holds the leaf (space_lexicon.sql, space_lexicon_tidied, the handler of
// lock_not_available): under reads of its leaf the Space's upkeep is put off, lock_held, at every try, the deleted passage's words still
// in its statistics and its vector an element of its HNSW index.
test('@lesson a Space whose leaf holds the leftover of a rebuild cut short is served under a stream of reads of the leaf: rebuilt and vacuumed, the leftover kept', CLUSTER_WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The quokka census of the hill.', true);
    const goneText = 'TEST quokka quokka report of the burrow.';
    const gone = await written(w, goneText, true);
    await written(w, 'TEST quokka quokka report of the ridge.', true);
    const stale = await scoreOf(w, kept.documentId, 'quokka');
    // The asks earlier lessons left, served first: a rebuild of another Space would wait for this lesson's snapshots.
    await upkeepServed(t, s);
    await erased(t, w, gone.documentId);
    const leftovers = await leftoverMade(t, w);
    assert.equal(await nearestTo(w, goneText), 0, 'the control: the deleted passage\'s vector an element of the HNSW index, the nearest, answering nothing');
    const vacuums = await vacuumsOf(w);
    // Readers newer than the leftover in the whole cluster, the deletion before it: the tidy keeps the leftover while the leaf is held, and a
    // snapshot older than its making puts the Space off. A reader holds the leaf at the tidy and lets it go once the rebuild waits; the stream
    // reads it throughout.
    await clusterPast(s, await madeBy(leftovers[0]!));
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM ${q('core')}.${q(partition)} LIMIT 1`);
    const stream = readsOf(t, w, 3);
    const served = upkeepServed(t, s);
    served.catch(() => {});
    await rebuildWaits(t, served);
    await letGo();
    assert.ok(await served > 0, 'the Space served');
    await stream.end();
    assert.ok(stream.reads() > 0, 'the control: the leaf read throughout');
    assert.deepEqual([await spaceAsk(w), await invalidIndexes(w)], [null, leftovers], 'its ask gone, the leftover kept');
    const score = await scoreOf(w, kept.documentId, 'quokka');
    assert.deepEqual([score === stale, score], [false, await freshScoreOf(w, kept.documentId, 'quokka')], 'rebuilt: the deleted passage\'s words weigh no more');
    assert.ok(await vacuumsOf(w) > vacuums, 'its partitions vacuumed');
    assert.equal(await deadOf(w), 0, 'no dead version of the deleted passage left on the leaf');
    assert.equal(await nearestTo(w, goneText), 1, 'the deleted passage\'s vector no element of the HNSW index: a live passage the nearest');
});

/** The dead row versions of `w`'s Space's leaf as the server counts them: after a vacuum and its analyze, those still on its pages. */
async function deadOf(w: StageWorld): Promise<number> {
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const [row] = await s.sql<{ n: number }[]>`SELECT n_dead_tup::int AS n FROM pg_catalog.pg_stat_all_tables WHERE schemaname = 'core' AND relname = ${partition}`;
    return row!.n;
}

/**
 * `documentId` deleted by the product's path on a client of its own, closed once it answered: a backend sends its counts at its exit, where
 * a pooled one keeps them up to ten seconds (PGSTAT_IDLE_INTERVAL), so that the leaf's dead versions read after a vacuum are its report's.
 */
async function erased(t: TestContext, w: StageWorld, documentId: string): Promise<void> {
    const eraser = connectDatabase(scratchUrl(), { max: 1 });
    try {
        assert.deepEqual(await eraseDocument(eraser.db, { projectId: w.projectId, documentId }), { erased: true });
    } finally {
        await eraser.close();
    }
    while (await deadOf(w) === 0) {
        if (t.signal.aborted) throw new Error('the deletion\'s dead version never counted');
        await new Promise((resolve) => setTimeout(resolve, 5));
    }
}

// @lesson -- red with the upkeep's vacuum passing a page a reader has pinned (spaceLexicons.ts, UPKEEP_VACUUM, no FREEZE): it counts the
// deleted passage's version dead and leaves it on the page, its vector's element the nearest in the HNSW index, and the Space served.
test('@lesson a Space\'s upkeep waits for the page of its leaf a reader has pinned: served once the reader ends, no dead version of the deleted passage left and no element of it in the HNSW index', CLUSTER_WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    await written(w, 'TEST The quokka census of the hill.', true);
    const goneText = 'TEST quokka quokka report of the burrow.';
    const gone = await written(w, goneText, true);
    await written(w, 'TEST quokka quokka report of the ridge.', true);
    // The asks earlier lessons left, served first: the one rebuild of the upkeep below is this Space's.
    await upkeepServed(t, s);
    await erased(t, w, gone.documentId);
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const [{ one }] = await s.sql<{ one: boolean }[]>`SELECT pg_catalog.pg_relation_size(${`core.${partition}`}::regclass)
        = pg_catalog.current_setting('block_size')::int8 AS one`;
    assert.deepEqual([one, await deadOf(w), await nearestTo(w, goneText)], [true, 1, 0],
        'the control: the leaf one page, the deleted passage\'s version dead on it, its vector\'s element the nearest');
    // A reader newer than the deletion in the whole cluster, as the polls of the vacuum's wait are: none of them holds its version.
    await clusterPast(s, (await spaceAsk(w))!.horizon);
    // Between the rebuild's answer and the vacuum, a reader's cursor that fetched one row of the leaf: its scan stopped on the page, pinned.
    let letGo = async (): Promise<void> => {};
    const pinned = async () => {
        letGo = await held(t, s.sql, async (q) => {
            await q`DECLARE leaf_scan CURSOR FOR SELECT 1 FROM ${q('core')}.${q(partition)}`;
            await q`FETCH 1 FROM leaf_scan`;
        });
    };
    const vacuums = await vacuumsOf(w);
    const served = upkeepServed(t, s, answersHeld(s.db, 'REINDEX INDEX CONCURRENTLY', pinned));
    served.catch(() => {});
    const waited = await pinWaits(t, s, async () => await vacuumsOf(w) > vacuums, served);
    await letGo();
    assert.ok(await served > 0, 'the Space served');
    assert.deepEqual([waited, await deadOf(w), await nearestTo(w, goneText)], [true, 0, 1],
        'the vacuum waited for the pin to go: no dead version left on the leaf, a live passage the nearest');
});

// @lesson -- red with the Space rebuilt whatever older transaction is there once its tidy kept a leftover (spaceLexicons.ts,
// rebuildLexicons, snapshotsBefore of the kept leftover's making): the rebuild waits for the reader that cut the last one short, is cut
// short at its lock bound in turn, lock_held, and leaves one more invalid index on the leaf at each try; red with the put-off counted
// served, the leaf vacuumed and the index as it was, or put off as a lock held (upkeep.ts, runUpkeep).
test('@lesson a Space whose tidy kept a leftover is put off, snapshot_held, while a transaction older than the leftover is open: no rebuild started, no leftover more', CLUSTER_WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The quokka census of the hill.');
    const gone = await written(w, 'TEST quokka quokka report 1');
    await written(w, 'TEST quokka quokka report 2');
    const stale = await scoreOf(w, kept.documentId, 'quokka');
    // The asks earlier lessons left, served first: a rebuild of another Space would wait for this lesson's snapshots.
    await upkeepServed(t, s);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: gone.documentId }), { erased: true });
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const pass = upkeepOnItsConnection(t);
    await clusterPast(s, (await spaceAsk(w))!.horizon);
    const reader = await s.sql.reserve();
    try {
        // A snapshot taken after the deletion cuts a rebuild short and stays open; a reader of the leaf holds it at the tidy.
        await reader`BEGIN ISOLATION LEVEL REPEATABLE READ`;
        await reader`SELECT 1`;
        const leftovers = await leftoverMade(t, w, reader);
        const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM ${q('core')}.${q(partition)} LIMIT 1`);
        // Nothing older than the deletion left: what puts the Space off is the snapshot older than the leftover alone.
        await snapshotsGone(t, s, (await spaceAsk(w))!.horizon);
        await pass(Date.now() + 1_000);
        const ask = await spaceAsk(w);
        assert.deepEqual([ask?.due, ask?.failure, await invalidIndexes(w)], [true, 'snapshot_held', leftovers], 'put off, no rebuild started: no leftover more');
        assert.equal(await scoreOf(w, kept.documentId, 'quokka'), stale, 'the index as it was');
        await reader`COMMIT`;
        await letGo();
    } finally {
        await reader`ROLLBACK`;
        reader.release();
    }
    // The snapshot gone and the leaf free: the next try drops the leftover and serves the Space.
    assert.ok(await upkeepServed(t, s) > 0, 'served once the snapshot ended');
    assert.deepEqual([await spaceAsk(w), await invalidIndexes(w)], [null, []], 'its ask gone, the leftover dropped');
    assert.equal(await scoreOf(w, kept.documentId, 'quokka'), await freshScoreOf(w, kept.documentId, 'quokka'));
});

// @lesson -- red with the tidy telling the oldest kept leftover's making (space_lexicon.sql, space_lexicon_tidied, the max of the makings):
// a snapshot taken after the first leftover was made, which cut the second rebuild short, holds no gate, and each try under it starts a
// rebuild it cuts short at its lock bound in turn, lock_held, one more invalid index on the leaf each time.
test('@lesson where the tidy kept two leftovers, a transaction older than the newer one alone puts the Space off, snapshot_held: no leftover more', CLUSTER_WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    await written(w, 'TEST The quokka census of the hill.');
    const gone = await written(w, 'TEST quokka quokka report 1');
    // The asks earlier lessons left, served first: a rebuild of another Space would wait for this lesson's snapshots.
    await upkeepServed(t, s);
    assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: gone.documentId }), { erased: true });
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const pass = upkeepOnItsConnection(t);
    const [first] = await leftoverMade(t, w);
    await clusterPast(s, await madeBy(first!));
    const reader = await s.sql.reserve();
    try {
        // A snapshot taken after the first leftover was made cuts a second rebuild short and stays open; a reader of the leaf holds it at the tidy.
        await reader`BEGIN ISOLATION LEVEL REPEATABLE READ`;
        await reader`SELECT 1`;
        const both = await leftoverMade(t, w, reader);
        const letGo = await held(t, s.sql, (q) => q`SELECT 1 FROM ${q('core')}.${q(partition)} LIMIT 1`);
        // Nothing older than the first leftover left, the deletion among it: the snapshot is older than the second alone.
        await snapshotsGone(t, s, await madeBy(first!));
        await pass(Date.now() + 1_000);
        const ask = await spaceAsk(w);
        assert.deepEqual([ask?.due, ask?.failure, await invalidIndexes(w)], [true, 'snapshot_held', both], 'put off, no rebuild started: no leftover more');
        await reader`COMMIT`;
        await letGo();
    } finally {
        await reader`ROLLBACK`;
        reader.release();
    }
    assert.ok(await upkeepServed(t, s) > 0, 'served once the snapshot ended');
    assert.deepEqual([await spaceAsk(w), await invalidIndexes(w)], [null, []], 'its ask gone, both leftovers dropped');
});

test('@lesson a person erased leaves her Space\'s statistics: the passages it rewrote weigh as they are now, its index rebuilt by the upkeep it asks', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The quokka census of the hill.');
    await written(w, `TEST ${HER} counted the quokka herd at dawn.`);
    const keep = async (texts: readonly TextInPlace[]) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, keep);
    assert.deepEqual([report.spacesTouched, report.vectorSpaces], [[w.clusterId], [w.clusterId]]);
    assert.ok(await upkeepServed(t, s) > 0, 'the upkeep the erasure asked, served');
    // Her passage's words as they are now, and no version of them before: the score a fresh index over the live rows gives.
    assert.equal(await scoreOf(w, kept.documentId, 'quokka'), await freshScoreOf(w, kept.documentId, 'quokka'));
});

// @lesson -- red with one HNSW index for every Space's passages (core.passages) and one for every Space's records (core.memories): no
// Space had a vector index of its own, and a Space deleted left its vectors' elements in both.
test('@lesson a Space made has, at its commit, its partitions of the passages\' and the records\' vectors, each with an HNSW index of its own; deleted, none', WAITS, async () => {
    const w = await stageWorld(s);
    const key = spaceKeyOf(w.projectId, 'space-indexed');
    const tables = [lexiconOfSpace(key).partition, recordVectorsOfSpace(key).partition].sort();
    await s.sql`INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (${w.projectId}, 'space-indexed', 'An indexed Space')`;
    assert.deepEqual(await relations(tables), tables.map((relname) => ({ relname, relkind: 'r', relispartition: true })));
    assert.deepEqual(await hnswOn(tables), tables.map((on) => ({ on, n: 1 })));
    await s.sql`DELETE FROM core.clusters WHERE project_id = ${w.projectId} AND cluster_id = 'space-indexed'`;
    assert.deepEqual([await relations(tables), await hnswOn(tables)], [[], []], 'dropped with the Space at its commit');
});

/**
 * A Space `w`'s owner makes by `operation`, by `db` unless another is given, its request's time left as `timeLeft` says it, `onceWritten` run at each try once its Space is written, before it
 * locks the tables of its partitions: what its making came to, its failure's code; each failure a try of it ended by, by its code; and its key.
 */
async function making(w: StageWorld, timeLeft: () => number, { db = s.db, operation = { keyDigest: hex(32), fingerprint: hex(32) }, onceWritten }: {
    readonly db?: Database; readonly operation?: { readonly keyDigest: string; readonly fingerprint: string }; readonly onceWritten?: (tx: Database) => Promise<unknown>;
} = {}): Promise<{ readonly came: Promise<string>; readonly refused: ReadonlyArray<string | null>; readonly key: string }> {
    const proof = await sessionProof(s, w.owner, 'admin', Date.now());
    const spaceId = `space_${hex(12)}`;
    const refused: Array<string | null> = [];
    const client = answersHeldWithin(db, 'INSERT INTO core.clusters', async (tx) => { await onceWritten?.(tx); });
    const transaction = (work: (tx: Transaction) => Promise<unknown>) => client.transaction(work).catch((error: unknown) => {
        refused.push(failureCode(error));
        throw error;
    });
    const came = makeSpace({ transaction, execute: db.execute.bind(db) } as unknown as Database, {
        proof, projectId: w.projectId, spaceId, name: 'TEST Second', description: null, operation, epochKey: { keyId: 'A'.repeat(43), ciphertext: new Uint8Array(60) },
    }, w.owner, timeLeft).then((written) => written.kind, (error: unknown) => failureCode(error) ?? String(error));
    return { came, refused, key: spaceKeyOf(w.projectId, spaceId) };
}

/** A request's time, `ms` of it left now, and as much less at each look as has passed. */
function timeOf(ms: number): () => number {
    const over = performance.now() + ms;
    return () => over - performance.now();
}

/** A request's time, all of it left at each look. */
const ALL_ITS_TIME = () => 20_000;

/** Resolves once `n` tries of a making have been refused. */
async function refusedTimes(t: TestContext, refused: readonly unknown[], n: number): Promise<void> {
    while (refused.length < n) {
        if (t.signal.aborted) throw new Error(`${refused.length} tries refused, not ${n}`);
        await new Promise((resolve) => { setTimeout(resolve, 5); });
    }
}

// @lesson -- red with a Space's making that asks at its commit alone for the tables its partitions refer to (creations.ts, makeSpace, heldForSpace), or for one of them (spaceReservation.ts):
// waiting for the upkeep to end, a vacuum or an index's rebuild, it held every write of that one behind it for as long.
test('@lesson a Space made while the upkeep holds a table its partitions refer to waits for its end, no write of that table behind it; past its request\'s time it is refused, nothing of it made', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    for (const table of ['memories', 'passages']) {
        // The mode a vacuum and a concurrent rebuild hold their table in for as long as they run.
        const letGo = await held(t, s.sql, (q) => q`LOCK TABLE ${q('core')}.${q(table)} IN SHARE UPDATE EXCLUSIVE MODE`);
        const late = await making(w, timeOf(700));
        await lockWaits(t, s, 1, 'the making, on the upkeep', late.came);
        for (const written of ['memories', 'passages']) {
            const asked = s.sql.begin((q) => q`LOCK TABLE ${q('core')}.${q(written)} IN ROW EXCLUSIVE MODE NOWAIT`).then(() => 'let in', (error: unknown) => failureCode(error));
            assert.equal(await asked, 'let in', `a write of ${written}, the making waiting for the upkeep of ${table}: at once, with nobody before it`);
        }
        assert.deepEqual([await late.came, late.refused, await relations([lexiconOfSpace(late.key).partition])], ['55P03', ['55P03'], []], 'its request\'s time past: refused, as a lock is');
        const made = await making(w, ALL_ITS_TIME);
        await lockWaits(t, s, 1, 'the making, on the upkeep', made.came);
        await letGo();
        assert.deepEqual([await made.came, made.refused, (await relations([lexiconOfSpace(made.key).partition])).length], ['created', [], 1], `${table}: made once the upkeep has ended`);
    }
});

// @lesson -- red with a connection of the pool for each making that waits (creations.ts, makeSpace, IN_LINE): as many Spaces asked for at once as the pool has connections, and every other request of
// the process waited for the upkeep with them; red with a place in line kept by one that was refused, or given to one whose time is over; and red with one of these taking another's place out of
// the line, or with the last to come let in first (placeInLine).
test('@lesson however many Spaces are asked for at once while the upkeep holds a table of theirs, they wait on two connections of the pool: every other request goes on, and each is made in its turn', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const pool = connectDatabase(url.toString(), { max: 3 });
    t.after(() => pool.close());
    const letGo = await held(t, s.sql, (q) => q`LOCK TABLE core.memories IN SHARE UPDATE EXCLUSIVE MODE`);
    const firstHave = timeOf(2_000);
    const first = [await making(w, firstHave, { db: pool.db }), await making(w, firstHave, { db: pool.db })];
    await lockWaits(t, s, 2, 'the first two, on the upkeep', first[0]!.came);
    const order: number[] = [];
    const another = async (n: number) => {
        const one = await making(w, ALL_ITS_TIME, { db: pool.db });
        void one.came.then(() => order.push(n));
        return one;
    };
    const others = [await another(1), await another(2)];
    const late = [await making(w, timeOf(200), { db: pool.db }), await making(w, timeOf(200), { db: pool.db })];
    others.push(await another(3), await another(4));
    assert.deepEqual([await Promise.all(late.map(({ came }) => came)), late.map(({ refused }) => refused), firstHave() > 500], [['55P03', '55P03'], [[], []], true],
        'their time over while they waited for a place: refused then, before those in line, and no transaction of theirs');
    assert.equal(await soon(pool.db.execute(sql`SELECT 1`).then(() => 'answered')), 'answered', 'another request, all of them waiting');
    assert.equal(pool.connections().held, 2);
    assert.deepEqual(await Promise.all(first.map(({ came }) => came)), ['55P03', '55P03']);
    await lockWaits(t, s, 2, 'the next two, in the places of the first', others[0]!.came);
    await letGo();
    assert.deepEqual(await Promise.all(others.map(({ came }) => came)), ['created', 'created', 'created', 'created']);
    assert.deepEqual([order.slice(0, 2).sort(), order.slice(2)], [[1, 2], [3, 4]], 'in the order they came, the first two at once');
});

// @lesson -- red with a making that had nothing to write waiting for the upkeep (creations.ts, makeSpace, its receipt looked for first): the same creation asked again waited for its end, or
// was refused, where its Space was there.
test('@lesson a Space\'s creation asked again while the upkeep holds a table its partitions refer to is answered at once: its operation is taken', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const operation = { keyDigest: hex(32), fingerprint: hex(32) };
    assert.equal(await (await making(w, ALL_ITS_TIME, { operation })).came, 'created');
    const letGo = await held(t, s.sql, (q) => q`LOCK TABLE core.memories IN SHARE UPDATE EXCLUSIVE MODE`);
    const again = await making(w, ALL_ITS_TIME, { operation });
    assert.deepEqual([await soon(again.came), again.refused], ['operation_taken', []]);
    await letGo();
});

// @lesson -- red with a Space's making that waits for the upkeep of any table, or of any database (spaceReservation.ts, PARTITIONS_REFER_TO).
test('@lesson a Space\'s making waits for no other than the upkeep of its own tables: another database\'s and another table\'s it passes', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const others = await s.sql<Array<{ name: string }>>`SELECT r.relname AS name FROM pg_catalog.pg_class r WHERE r.relnamespace = 'core'::pg_catalog.regnamespace
        AND EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c WHERE c.contype = 'f' AND c.confrelid = r.oid) AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint c
            JOIN pg_catalog.pg_class p ON p.oid = c.conrelid WHERE c.contype = 'f' AND c.confrelid = r.oid AND (p.relkind = 'p' OR p.relispartition)) ORDER BY 1`;
    assert.ok(others.length > 5, 'the control: the tables that others refer to, and no partition');
    const ofOthers = await held(t, s.sql, (q) => q.unsafe(`LOCK TABLE ${others.map(({ name }) => `core."${name}"`).join(', ')} IN SHARE UPDATE EXCLUSIVE MODE`));
    assert.equal(await soon((await making(w, ALL_ITS_TIME)).came), 'created', 'the upkeep at work on every other table');
    await ofOthers();
    const twin = await twinOf(s);
    t.after(() => twin.drop());
    const there = await held(t, twin.sql, (q) => q`LOCK TABLE core.memories IN SHARE UPDATE EXCLUSIVE MODE`);
    assert.equal(await soon((await making(w, ALL_ITS_TIME)).came), 'created', 'another database\'s at work on the same table');
    await there();
});

// @lesson -- red with a making that waits for its tables' writers with no bound of its own (creations.ts, LOCK_WAIT_MS): a write that holds the second of the two tables asks for the first, which the
// making holds while it waits for the second, and where Postgres looked too soon for a deadlock in the making it ended the write; and red with the one that it ends, the making, not tried again
// (makeSpace, triedAgain): its request was answered as a failure.
test('@lesson of a Space\'s making and a write that wait for each other it is the making that lets go, or that Postgres ends, and it is made all the same', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    for (const ends of ['55P03', '40P01']) {
        const writer = await s.sql.reserve();
        try {
            await writer`SET deadlock_timeout = '1min'`;
            await writer`BEGIN`;
            await writer`LOCK TABLE core.passages IN ROW EXCLUSIVE MODE`;
            // Where the making is to let go, no session looks for a deadlock; where Postgres is to end it, it looks for one past the write's own arrival there.
            const made = await making(w, ALL_ITS_TIME, { onceWritten: (tx) => tx.execute(sql`SELECT pg_catalog.set_config('deadlock_timeout', ${ends === '55P03' ? '60000' : '1500'}, true)`) });
            await lockWaits(t, s, 1, 'the making, on the write', made.came);
            const other = writer`LOCK TABLE core.memories IN ROW EXCLUSIVE MODE`.then(() => 'written', (error: unknown) => failureCode(error) ?? String(error));
            assert.equal(await other, 'written');
            await writer`COMMIT`;
            assert.deepEqual([await made.came, made.refused], ['created', [ends]]);
        } finally {
            await writer`ROLLBACK`;
            await writer`RESET deadlock_timeout`;
            writer.release();
        }
    }
});

// @lesson -- red with a Space's making that waits in line for whoever is long at a table of its, or again for whoever had it refused one (creations.ts, makeSpace, othersGone): while a long search went
// on, or a backup, every search and every write waited behind it two seconds at a time; red with one that looks for them at some of its tables alone, or for the readers of those that it shares with
// them (spaceReservation.ts, atItsTables); and red with one that waits past its request's time.
test('@lesson a Space\'s making that meets one who has come to a table of its to stay keeps who comes after from it once, for two seconds, and one who was long there not at all; it is made once they have gone, or refused with its request\'s time', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const goesOn = () => s.sql.begin((q) => q`LOCK TABLE ONLY core.memories, ONLY core.passages, ONLY core.passage_lexicon, ONLY core.record_vectors IN ROW EXCLUSIVE MODE NOWAIT`)
        .then(() => 'let in', (error: unknown) => failureCode(error));
    // Whoever reads the two that the partitions refer to, as a backup does for as long as it lasts, keeps no making from them.
    const reader = await held(t, s.sql, (q) => q`LOCK TABLE ONLY core.memories, ONLY core.passages IN ACCESS SHARE MODE`);
    for (const [table, mode] of [['memories', 'ROW EXCLUSIVE'], ['passages', 'ROW EXCLUSIVE'], ['passage_lexicon', 'ACCESS SHARE'], ['record_vectors', 'ACCESS SHARE']] as const) {
        const letGo = await held(t, s.sql, (q) => q.unsafe(`LOCK TABLE ONLY core.${table} IN ${mode} MODE`));
        const nobodyBehind = async () => {
            for (let looks = 0; looks < 8; looks += 1) {
                assert.equal(await goesOn(), 'let in', `${table}: nobody waits behind it`);
                await new Promise((resolve) => { setTimeout(resolve, 50); });
            }
        };
        const met = await making(w, ALL_ITS_TIME);
        await lockWaits(t, s, 1, `the making, on who has come to ${table}`, met.came);
        const behind = s.sql.begin((q) => q.unsafe(`LOCK TABLE ONLY core.${table} IN ROW EXCLUSIVE MODE`)).then(() => 'let in');
        assert.equal(await within(behind, 5_000, 'waiting'), 'let in', `${table}: who comes after goes on once the making lets go`);
        await refusedTimes(t, met.refused, 1);
        await nobodyBehind();
        // Whoever was there is long there by now: the next waits in line for the one before it alone, and the one whose request has a second is refused with it.
        const late = await making(w, timeOf(1_000)), next = await making(w, ALL_ITS_TIME);
        await nobodyBehind();
        assert.deepEqual([await late.came, late.refused], ['55P03', ['55P03']], `${table}: its request's time over`);
        await letGo();
        assert.deepEqual([await met.came, met.refused, await next.came, next.refused, (await relations([recordVectorsOfSpace(met.key).partition, recordVectorsOfSpace(next.key).partition])).length],
            ['created', ['55P03'], 'created', [], 2], table);
    }
    await reader();
});

// @lesson -- red with a Space's making that waits for its tables to be free of everybody, and not of those who were long there alone (spaceReservation.ts, othersGone): under searches one upon another
// they never are, and it was refused; red with one that waits in line for less than a search may last (creations.ts, LOCK_WAIT_MS), which never saw them gone; and red with one that waits past its
// request's time, in line or out of it.
test('@lesson a Space\'s making waits out of the line for those who were long there, and in line for who has come since: searches one upon another do not keep it from being made', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const long = await held(t, s.sql, (q) => q`LOCK TABLE ONLY core.passage_lexicon IN ACCESS SHARE MODE`);
    const begun = performance.now();
    const late = await making(w, timeOf(1_000));
    assert.deepEqual([await late.came, late.refused, performance.now() - begun < 1_900], ['55P03', ['55P03'], true], 'in line until its request\'s time is over');
    const searches: Array<Promise<unknown>> = [];
    const search = () => searches.push(s.sql.begin(async (q) => {
        await q`LOCK TABLE ONLY core.passage_lexicon IN ACCESS SHARE MODE`;
        await q`SELECT pg_catalog.pg_sleep(1.2)`;
    }));
    search();
    const coming = setInterval(search, 300);
    try {
        await new Promise((resolve) => { setTimeout(resolve, 1_200); });
        const short = await making(w, timeOf(500));
        const past = new Promise((resolve) => { setTimeout(() => { resolve('waiting still'); }, 1_500); });
        assert.deepEqual([await Promise.race([short.came, past]), short.refused], ['55P03', ['55P03']], 'out of the line no longer than that either');
        const made = await making(w, timeOf(8_000));
        await new Promise((resolve) => { setTimeout(resolve, 600); });
        await long();
        assert.deepEqual([await made.came, made.refused], ['created', []]);
    } finally {
        clearInterval(coming);
        await Promise.all(searches);
    }
});

// @lesson -- red with no upkeep of its Spaces asked by an erasure (storeErasure.ts, erasePerson, erasureUpkeep): a vector it cleared stays
// an element of its Space's HNSW index, which a scan of one candidate finds first and answers nothing with, until a VACUUM that cleans it.
test('@lesson an erasure takes the vectors it cleared out of the HNSW indexes of the Spaces it touched, and touches no other Space\'s', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const b = await otherSpace(w, 'space-untouched');
    const herText = `TEST ${HER} counted the quokka herd at dawn.`;
    await written(w, herText, true);
    await written(w, 'TEST The quokka census of the hill.', true);
    await written(b, 'TEST The ledger of the year, in another hand.', true);
    const before = [await vacuumsOf(w), await vacuumsOf(b)];
    const keep = async (texts: readonly TextInPlace[]) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
    const report = await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, keep);
    assert.deepEqual(report.vectorSpaces, [w.clusterId]);
    await upkeepServed(t, s);
    // The index's one candidate nearest the vector it cleared: a live passage's once the cleared vector is no element of the index.
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const nearest = await s.sql.begin(async (tx) => {
        for (const setting of ['hnsw.iterative_scan = off', 'hnsw.ef_search = 1', 'enable_seqscan = off']) await tx.unsafe(`SET LOCAL ${setting}`);
        return tx`SELECT document_id FROM ${tx('core')}.${tx(partition)} WHERE embedding IS NOT NULL
            ORDER BY (embedding::extensions.halfvec(1536)) OPERATOR(extensions.<=>) (${`[${vectorOf(herText).join(',')}]`}::extensions.halfvec(1536)) LIMIT 1`;
    });
    assert.equal(nearest.length, 1, 'a live passage, the nearest element left');
    assert.deepEqual([await vacuumsOf(w) > before[0]!, await vacuumsOf(b)], [true, before[1]], 'the touched Space\'s partitions vacuumed, the other\'s not');
});

// @lesson -- red with the upkeep's vacuum of a Space left to choose its index cleanup (spaceLexicons.ts, cleanPartitions, a plain VACUUM): in a
// partition past fifty pages one row's death is too few for VACUUM to clean its indexes, and the vector the erasure cleared stays an
// element of the HNSW index. Its rewrites call for an autovacuum's ANALYZE, whose snapshot may put the upkeep off: upkeepServed passes again.
test('@lesson an erasure in a Space whose partition is past fifty pages takes the vector it cleared out of the HNSW index all the same', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    const herText = `TEST ${HER} weighed the quokka cubs.`;
    await written(w, herText, true);
    await written(w, 'TEST The quokka census of the hill.', true);
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    // Its two rows rewritten 200 times, a kilobyte and a half a version, while an older snapshot keeps every version; then vacuumed: the pages stay.
    const holder = await s.sql.reserve();
    try {
        await holder`BEGIN ISOLATION LEVEL REPEATABLE READ`;
        await holder`SELECT 1`;
        for (let n = 0; n < 200; n++) await s.sql`UPDATE ${s.sql('core')}.${s.sql(partition)} SET lexicon = ${`quokka ${hex(700)}`}`;
        await holder`COMMIT`;
    } finally {
        holder.release();
    }
    await s.sql`VACUUM ${s.sql('core')}.${s.sql(partition)}`;
    const [{ pages }] = await s.sql<{ pages: number }[]>`SELECT (pg_catalog.pg_relation_size(${`core.${partition}`}::regclass) / 8192)::int AS pages`;
    assert.ok(pages > 60, `the control: ${pages} pages`);
    const keep = async (texts: readonly TextInPlace[]) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
    assert.deepEqual((await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, keep)).vectorSpaces, [w.clusterId]);
    await upkeepServed(t, s);
    const nearest = await s.sql.begin(async (tx) => {
        for (const setting of ['hnsw.iterative_scan = off', 'hnsw.ef_search = 1', 'enable_seqscan = off']) await tx.unsafe(`SET LOCAL ${setting}`);
        return tx`SELECT document_id FROM ${tx('core')}.${tx(partition)} WHERE embedding IS NOT NULL
            ORDER BY (embedding::extensions.halfvec(1536)) OPERATOR(extensions.<=>) (${`[${vectorOf(herText).join(',')}]`}::extensions.halfvec(1536)) LIMIT 1`;
    });
    assert.equal(nearest.length, 1, 'a live passage, the nearest element left');
});

// @lesson -- a transaction of this database that took its id before the erasure and holds no snapshot now, idle in its transaction, holds
// the vacuum's horizon below the erasure, which no rebuild waits for: the upkeep of the Space the erasure touched is put off, neither
// rebuilt nor vacuumed; once it ends, its next try passes. Red with the transactions' ids left out of the check (snapshotsBefore): served.
test('@lesson a transaction holding its id since before an erasure, with no snapshot, holds the upkeep of its Spaces until it ends', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    await written(w, `TEST ${HER} counted the quokka herd at dawn.`, true);
    const keep = async (texts: readonly TextInPlace[]) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
    const holder = await s.sql.reserve();
    try {
        // The simple protocol, so that no portal keeps the statement's snapshot open after it: the transaction's id alone stays.
        await holder`BEGIN`.simple();
        await holder`SELECT pg_catalog.pg_current_xact_id()`.simple();
        const [{ pid }] = await holder<{ pid: number }[]>`SELECT pg_catalog.pg_backend_pid() AS pid`.simple();
        const [held] = await s.sql<{ xid: boolean; xmin: boolean }[]>`SELECT backend_xid IS NOT NULL AS xid, backend_xmin IS NOT NULL AS xmin
            FROM pg_catalog.pg_stat_activity WHERE pid = ${pid}`;
        assert.deepEqual({ ...held }, { xid: true, xmin: false }, 'the control: an id, no snapshot');
        await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, keep);
        const key = spaceKeyOf(w.projectId, w.clusterId);
        const vacuums = await vacuumsOf(w);
        await upkept(t, () => Date.now() + 1_000);
        const [ask] = await s.sql<{ due: boolean; failure: string | null }[]>`SELECT asked > served AS due, last_failure AS failure FROM core.upkeep_asks
            WHERE kind = 'space' AND target = ${key}`;
        assert.deepEqual([ask?.due, ask?.failure, await vacuumsOf(w)], [true, 'snapshot_held', vacuums], 'put off while the older transaction is open, not vacuumed');
        await holder`COMMIT`;
        await upkeepServed(t, s);
        assert.equal((await s.sql`SELECT 1 FROM core.upkeep_asks WHERE kind = 'space' AND target = ${key}`).length, 0, 'served once it ended, its ask gone');
    } finally {
        await holder`ROLLBACK`.catch(() => {});
        holder.release();
    }
});

// @lesson -- the check runs as the service's role, which is no superuser: a role of the suite's own, with no privilege but its connection,
// sees the snapshot another role holds open since before the horizon, and nothing once it ends. Red where a role read no other role's
// snapshot: the check passes as the service's role while a superuser's older snapshot still reads her rows.
test('@lesson the check of the snapshots older than an erasure sees another role\'s, run as a role that is no superuser', WAITS, async (t: TestContext) => {
    const role = s.name;
    const password = hex(16);
    await s.sql.unsafe(`CREATE ROLE "${role}" LOGIN PASSWORD '${password}'`);
    await s.sql.unsafe(`GRANT CONNECT ON DATABASE "${s.name}" TO "${role}"`);
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    url.username = role;
    url.password = password;
    const plain = connectDatabase(url.toString(), { max: 1 });
    t.after(async () => {
        await plain.close();
        await s.sql.unsafe(`REVOKE CONNECT ON DATABASE "${s.name}" FROM "${role}"`);
        await s.sql.unsafe(`DROP ROLE IF EXISTS "${role}"`);
    });
    const holder = await s.sql.reserve();
    try {
        await holder`BEGIN ISOLATION LEVEL REPEATABLE READ`;
        await holder`SELECT 1`;
        const [{ horizon }] = await s.sql<{ horizon: string }[]>`SELECT pg_catalog.pg_current_xact_id()::text AS horizon`;
        assert.equal(await snapshotsBefore(plain.db, horizon), true, 'a superuser\'s snapshot older than the horizon, seen');
        await holder`COMMIT`;
        // None once it ended, read as that role: once any other older than the horizon -- an autovacuum's ANALYZE -- ends too.
        await snapshotsGone(t, s, horizon, plain.db);
    } finally {
        await holder`ROLLBACK`.catch(() => {});
        holder.release();
    }
});

// @lesson -- a vacuum running since before the horizon holds nothing: Postgres leaves a vacuum's own snapshot out of every horizon, and so
// does the check, so that an autovacuum of a large table holds no erasure for as long as it runs. Red with vacuums counted as holders.
test('@lesson a vacuum running across an erasure\'s horizon does not hold the check of its snapshots', WAITS, async (t: TestContext) => {
    await s.sql`CREATE TABLE public.slow_vacuum AS SELECT g AS id, repeat('x', 200) AS pad FROM generate_series(1, 100000) AS g`;
    await s.sql`DELETE FROM public.slow_vacuum WHERE id % 2 = 0`;
    const url = new URL(maintenanceUrl());
    url.pathname = `/${s.name}`;
    const vacuumer = postgres(url.toString(), { max: 1, onnotice: () => {} });
    t.after(async () => {
        await s.sql`SELECT pg_catalog.pg_cancel_backend(pid) FROM pg_catalog.pg_stat_progress_vacuum WHERE datname = ${s.name}`;
        await vacuumer.end({ timeout: 5 });
        await s.sql`DROP TABLE IF EXISTS public.slow_vacuum`;
    });
    await vacuumer`SET vacuum_cost_delay = 100`;
    await vacuumer`SET vacuum_cost_limit = 1`;
    const [{ pid }] = await vacuumer<{ pid: number }[]>`SELECT pg_catalog.pg_backend_pid() AS pid`;
    const running = vacuumer`VACUUM (DISABLE_PAGE_SKIPPING) public.slow_vacuum`.catch(() => {});
    for (let seen = 0; seen === 0;) {
        seen = (await s.sql`SELECT 1 FROM pg_catalog.pg_stat_progress_vacuum WHERE pid = ${pid} AND phase = 'scanning heap'`).length;
        if (seen === 0) await new Promise((resolve) => setImmediate(resolve));
    }
    const [{ xmin }] = await s.sql<{ xmin: string | null }[]>`SELECT backend_xmin::text AS xmin FROM pg_catalog.pg_stat_activity WHERE pid = ${pid}`;
    assert.ok(xmin !== null, 'the control: the vacuum holds a snapshot of its own');
    const [{ horizon }] = await s.sql<{ horizon: string }[]>`SELECT pg_catalog.pg_current_xact_id()::text AS horizon`;
    // Nothing older than the horizon holds once any other there -- an autovacuum's ANALYZE -- ends, the vacuum still running: red with it held.
    await snapshotsGone(t, s, horizon);
    assert.equal((await s.sql`SELECT 1 FROM pg_catalog.pg_stat_progress_vacuum WHERE pid = ${pid}`).length, 1, 'the control: the vacuum still runs');
    await s.sql`SELECT pg_catalog.pg_cancel_backend(${pid})`;
    await running;
});

// @lesson -- a transaction of another database, its id and its snapshot taken before a person's erasure and open across it, holds nothing
// here: a vacuum's horizon is its own database's, so the check reads this database's backends alone, and the Spaces are done. Red with
// every database's snapshots or transactions read: the erasure held by a transaction that reads none of its rows.
test('@lesson a transaction of another database open across a person\'s erasure holds none of its Spaces', WAITS, async (t: TestContext) => {
    const w = await stageWorld(s);
    await written(w, `TEST ${HER} weighed the quokka cubs.`, true);
    const keep = async (texts: readonly TextInPlace[]) => texts.map(({ text }) => ({ text, pieceKeys: [], entries: [] }));
    const elsewhere = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    try {
        await elsewhere.begin('isolation level repeatable read', async (open) => {
            await open`SELECT pg_catalog.pg_current_xact_id()`;
            const report = await erasePerson(s.db, { projectId: w.projectId, tags: [HER], erasureKeys: [], pieceKeys: [] }, keep);
            assert.deepEqual(report.vectorSpaces, [w.clusterId]);
            assert.ok(await upkeepServed(t, s) > 0, 'its Space served, the other database\'s transaction open');
        });
    } finally {
        await elsewhere.end({ timeout: 5 });
    }
});

// @lesson -- a snapshot taken while the erasure's transaction ran sees none of what it wrote, so it reads the versions it replaced: its xmin
// is that transaction's own, and the check holds it, at the horizon itself. Red with the comparison strict: the step done under it.
test('@lesson a snapshot taken while the erasure\'s transaction ran holds the check of the snapshots older than it, at its horizon', WAITS, async (t: TestContext) => {
    const erasure = await s.sql.reserve();
    const holder = await s.sql.reserve();
    try {
        await erasure`BEGIN`;
        const [{ horizon }] = await erasure<{ horizon: string }[]>`SELECT pg_catalog.pg_current_xact_id()::text AS horizon`;
        await holder`BEGIN ISOLATION LEVEL REPEATABLE READ`;
        await holder`SELECT 1`;
        await erasure`COMMIT`;
        assert.equal(await snapshotsBefore(s.db, horizon), true, 'the snapshot taken while it ran, held');
        await holder`COMMIT`;
        await snapshotsGone(t, s, horizon);
    } finally {
        await erasure`ROLLBACK`.catch(() => {});
        await holder`ROLLBACK`.catch(() => {});
        erasure.release();
        holder.release();
    }
});
