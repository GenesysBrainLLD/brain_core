// The search's statement (passageSearch.ts) on a database made from the delivered DDL, each layer held alone and the statement whole:
// P1, no row the reader may not read, in either channel and at the join; P2, the places go to readable rows, in each Space; P3 between
// Spaces, a Space's statistics and its vector index its own, each Space's rows read once by its own branch, and inside a Space, declared,
// every row of it counts; a read of no Space reads no page; each written word of the question one lexeme, once; no narrowing on a vector's
// norm; the exact order where a Space's index gives fewer than K; the records no row of it; ties by the passage's address. Documents
// written by a first stage (testing/stageWorld.ts). Invented text. Needs a server.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { randomBytes } from 'node:crypto';
import type { MemoryReader } from '../../../../packages/kernel-authorization/src/index.ts';
import { EMBEDDING_SPACE_STAMP } from '../embedding/space.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import { runStageOne } from '../ingest/document/stageOne.ts';
import { lexiconOfSpace, spaceKeyOf } from '../search/lexical.ts';
import { ANSWER_K, CHANNEL_K, RRF_K, readClasses, searchAnsweringStatement, searchPassages, searchPassagesAnswering, searchStatement, type PassageSearch } from './passageSearch.ts';
import { lexicalChannel, vectorChannel } from './testing/passageChannels.ts';
import { createScratchDatabase, maintenanceUrl, type ScratchDatabase } from './testing/scratchDatabase.ts';
import { searchWorld } from './testing/searchWorld.ts';
import { planOf, scanned, vectorsIn } from './testing/vectorPlans.ts';
import {
    WAITS, claimed, embedder, firstPorts, laterDoubles, laterPorts, receive, stageJob, stageWorld, throughStages, vectorOf, type StageWorld,
} from './testing/stageWorld.ts';
import { runStageThree } from '../ingest/document/stageThree.ts';
import { CLASS_IDENTITIES_MOST, publishGeneration, type IdentityLink } from './identityGenerations.ts';
import { failureCode } from './postgresError.ts';
import { PassageSearchFailure, isTransientStatementFailure } from './statementFailures.ts';
import { withheldWords } from './documentStages.ts';
import { cleanPartitions, rebuildLexicons } from './spaceLexicons.ts';
import { eraseDocument, erasePerson } from './storeErasure.ts';
import { dayAt } from './storeReads.ts';

let s: ScratchDatabase;
before(async () => { s = await createScratchDatabase({ client: 'product' }); });
after(async () => { await s?.drop(); });

const hex = (bytes: number) => randomBytes(bytes).toString('hex');
/** The day the searches read what holds at. */
const TODAY = dayAt(Date.now());
const subject = (id: string): MemoryReader => ({ kind: 'subject', subject: id });

/** A document of one page by `w`'s writer, or by `subject`, its first stage committed: its passages, their words and their vectors written. */
async function written(w: StageWorld, content: string, publish = true, subject = w.writer) {
    const one = await receive(s, w, { content, page: { sourceDoc: `pdf_${hex(8)}`, number: 1 }, publish, subject });
    const [job] = await claimed(s, [stageJob(one, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed');
    await claimed(s, [stageJob(one, 2)]);
    return one;
}

/** A search of `w`'s project by `reader` in `spaces`, its vector the one the double gives the text `like`. */
function asked(w: StageWorld, reader: MemoryReader, question: string, like = question, spaces: readonly string[] = [w.clusterId]): PassageSearch {
    return { reader, scope: { projectId: w.projectId, clusterIds: spaces }, question, vector: vectorOf(like), embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0,
        day: TODAY };
}

/** A second Space of `w`'s project, its writer and member members of it: a world that writes there. */
async function otherSpace(w: StageWorld, clusterId: string): Promise<StageWorld> {
    const rows = searchWorld(s);
    await rows.space(w.projectId, clusterId);
    await rows.member(w.projectId, clusterId, w.writer);
    await rows.member(w.projectId, clusterId, w.member);
    return { ...w, clusterId };
}

const documentsOf = (rows: ReadonlyArray<{ documentId: string }>) => rows.map((r) => r.documentId);

/** A vector of the space's width, its first coordinate 1 and its second `y`: the nearer the vector `toward(0)` the smaller `y`. */
const toward = (y: number) => [1, y, ...new Array<number>(EMBEDDING_DIMENSIONS - 2).fill(0)];

/** A document's one passage given `vector` in its Space's partition, beside its words: a vector no text of the double makes. */
async function plantVector(w: StageWorld, documentId: string, vector: readonly number[]) {
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    await s.sql`UPDATE ${s.sql('core')}.${s.sql(partition)} SET embedding = ${`[${vector.join(',')}]`}::extensions.vector WHERE document_id = ${documentId}`;
}


test('@lesson P1 in the lexical channel: a passage the reader may not read takes no place, however well it scores; its writer reads it', WAITS, async () => {
    const w = await stageWorld(s);
    const mine = await written(w, 'TEST The quokka quokka ledger of the hill, quokka.', false);
    const shared = await written(w, 'TEST A quokka ledger, published.');
    assert.deepEqual(documentsOf(await lexicalChannel(s.db, asked(w, subject(w.member), 'quokka ledger'))), [shared.documentId]);
    assert.deepEqual(documentsOf(await lexicalChannel(s.db, asked(w, subject(w.writer), 'quokka ledger'))), [mine.documentId, shared.documentId]);
});

test('@lesson P1 in the vector channel: the nearest passage, unpublished, is no row of another member\'s; its writer\'s first', WAITS, async () => {
    const w = await stageWorld(s);
    const text = 'TEST The wombat census, kept private.';
    const mine = await written(w, text, false);
    const shared = await written(w, 'TEST A shared note on the yard.');
    // The question's vector is the private passage's own: distance zero, the first of any order that may read it.
    assert.deepEqual(documentsOf(await vectorChannel(s.db, asked(w, subject(w.member), 'wombat census', text))), [shared.documentId]);
    assert.deepEqual(documentsOf(await vectorChannel(s.db, asked(w, subject(w.writer), 'wombat census', text))), [mine.documentId, shared.documentId]);
});

test('the statement: the passages of both channels fused by reciprocal rank, best first, each with its document\'s facts, text and brief', WAITS, async () => {
    const w = await stageWorld(s);
    const both = await written(w, 'TEST The heron survey of the marsh.');
    const words = await written(w, 'TEST A heron, seen once.');
    const rows = await searchPassages(s.db, asked(w, subject(w.member), 'heron survey', 'TEST The heron survey of the marsh.'));
    assert.equal(rows[0]?.documentId, both.documentId, 'first in both channels, first fused');
    assert.ok(Math.abs(rows[0]!.score - 2 / (RRF_K + 1)) < 1e-12, `${rows[0]!.score}`);
    assert.deepEqual(new Set(documentsOf(rows)), new Set([both.documentId, words.documentId]));
    assert.ok(rows.every((r) => r.projectId === w.projectId && r.clusterId === w.clusterId && typeof r.text === 'string' && r.page === 1));
    assert.ok(rows.length <= ANSWER_K && CHANNEL_K === 40);
});

// @lesson -- red with the answer's source read apart from the search (answer/source.ts, read): a direct answer took a statement more for the
// texts and units of the rows its search had just read.
test('@lesson a search to be answered finds the rows the search finds, and reads beside them in its one statement each row\'s source: its text and its unit\'s entries, its document\'s brief once', WAITS, async () => {
    const w = await stageWorld(s);
    await written(w, 'TEST The heron survey of the marsh.');
    await written(w, 'TEST A heron, seen once.');
    const search = asked(w, subject(w.member), 'heron survey', 'TEST The heron survey of the marsh.');
    const rows = await searchPassages(s.db, search);
    const answering = await searchPassagesAnswering(s.db, search);
    assert.deepEqual(answering.rows, rows, 'the same rows, in the same order');
    assert.deepEqual(answering.source.passages.map(({ documentId, ordinal, text }) => ({ documentId, ordinal, text })), rows.map(({ documentId, ordinal, text }) => ({ documentId, ordinal, text })));
    assert.ok(answering.source.passages.every((p) => Array.isArray(p.entries)), 'each text with its unit\'s entries, which vouch for it at the masker');
    assert.ok(rows.every((row) => !('writes' in row) && !('entries' in row)), 'the source no member of a row');
    assert.deepEqual(answering.source.briefs.map((b) => b.documentId), [...new Set(rows.filter((r) => r.brief !== null).map((r) => r.documentId))], 'a document\'s brief once');
});

// @lesson -- red with a row found that says no write its words, its document's brief or a copy of its words were masked in (passageSearch.ts, placeOf, rowColumns and
// fusedOf): what an answer given of them falls with, once a person they name is erased (answer/tools.ts, foundFragments).
test('@lesson a row found says the write its words were masked in, its document\'s brief\'s and each copy\'s of its words, as the store holds them, to a search and to one to be answered alike', WAITS, async () => {
    const w = await stageWorld(s);
    const [copy, both] = [await written(w, 'TEST The heron survey of the marsh.'), await written(w, 'TEST The heron survey of the marsh.')];
    // Two writes of its own, as a page received in parts leaves them: its passage's and its brief's; and its copy's.
    const [page, brief, before] = ['a1'.repeat(8), 'b2'.repeat(8), 'c3'.repeat(8)] as const;
    for (const ns of [page, brief, before]) {
        await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: w.projectId, ns, owner_kind: 'family', cluster_id: w.clusterId, memory_id: ns.repeat(2), masked_by: 'TEST' })}`;
    }
    for (const [{ documentId }, ns] of [[both, page], [copy, before]] as const) await s.sql`UPDATE core.passages SET tier3_ns = ${ns} WHERE project_id = ${w.projectId} AND document_id = ${documentId}`;
    await s.sql`UPDATE core.documents SET stage = 2, erasure_mark = ${[1, 2, 0]}, brief = ${s.sql.json({ title: 'A survey' })}, brief_ns = ${brief},
        brief_residue = ${s.sql.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })} WHERE project_id = ${w.projectId} AND document_id = ${both.documentId}`;
    const search = asked(w, subject(w.member), 'heron survey', 'TEST The heron survey of the marsh.');
    for (const rows of [await searchPassages(s.db, search), await searchPassages(s.db, { ...search, forModel: true }), (await searchPassagesAnswering(s.db, search)).rows]) {
        assert.deepEqual(rows.map((row) => [row.documentId, row.textNs, row.briefNs, row.alsoSaid.map((also) => [also.documentId, also.write])]), [[both.documentId, page, brief, [[copy.documentId, before]]]]);
    }
});

test('@lesson P1 at the join: a passage whose words\' copy of its document\'s facts says published, where its document says otherwise, is no row: the document decides', WAITS, async () => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The otter count, kept.', false);
    const shared = await written(w, 'TEST The otter count, shared.');
    // The copy written by hand as a publication would read: a state no first stage writes, which the join's own rule answers.
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    await s.sql`UPDATE ${s.sql('core')}.${s.sql(partition)} SET space_publication = jsonb_build_object('version', 1, 'audience', 'space',
        'projectId', project_id, 'clusterId', cluster_id, 'ownerId', owner_id, 'memoryId', document_id, 'sourceDigest', repeat('a', 64))
        WHERE document_id = ${kept.documentId}`;
    assert.ok(documentsOf(await lexicalChannel(s.db, asked(w, subject(w.member), 'otter count'))).includes(kept.documentId), 'the control: its words read as published');
    assert.deepEqual(documentsOf(await searchPassages(s.db, asked(w, subject(w.member), 'otter count', 'nothing near'))), [shared.documentId]);
});

test('@lesson P2: the places go to readable rows: passages the reader may not read, better in both channels, crowd out none it may', WAITS, async () => {
    const w = await stageWorld(s);
    const near = 'TEST The kestrel ledger, kestrel kestrel.';
    for (let n = 0; n < CHANNEL_K + 5; n++) await written(w, `${near} ${n}`, false);
    const readable = [await written(w, 'TEST A kestrel ledger.'), await written(w, 'TEST The ledger of a kestrel, second.'), await written(w, 'TEST A third note.')];
    const lexical = documentsOf(await lexicalChannel(s.db, asked(w, subject(w.member), 'kestrel ledger', `${near} 0`)));
    assert.deepEqual(new Set(lexical), new Set(readable.slice(0, 2).map((d) => d.documentId)), 'the two readable passages that hold its words');
    const vector = documentsOf(await vectorChannel(s.db, asked(w, subject(w.member), 'kestrel ledger', `${near} 0`)));
    assert.deepEqual(new Set(vector), new Set(readable.map((d) => d.documentId)), 'every readable passage with a vector, the nearest unreadable ones aside');
});

// @lesson -- red with a withheld version's words read by the lexical branch (passageSearch.ts, LEXICON_READ_COLUMNS, withheldAt): the
// branch's places taken by words no reader reads, the readable passages crowded out of it.
test('@lesson a version a change of the profile withheld holds no place of the lexical branch: its words crowd out none a reader may read', WAITS, async () => {
    const w = await stageWorld(s);
    const near = 'TEST The heron ledger, heron heron.';
    const withheld: string[] = [];
    for (let n = 0; n < CHANNEL_K + 5; n++) withheld.push((await written(w, `${near} ${n}`)).documentId);
    const readable = [await written(w, 'TEST A heron ledger.'), await written(w, 'TEST The ledger of a heron, second.')].map((d) => d.documentId);
    const read = async () => new Set(documentsOf(await lexicalChannel(s.db, asked(w, subject(w.member), 'heron ledger', `${near} 0`))));
    // The control: every place a withheld version's, each better than a readable passage; which of the tied versions holds each, the index's.
    const before = await read();
    assert.deepEqual([before.size, [...before].every((d) => withheld.includes(d)), readable.some((d) => before.has(d))], [CHANNEL_K, true, false],
        'the control: before the change the withheld versions take every place');
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    await s.sql`UPDATE core.documents SET withheld_at = now() WHERE document_id = ANY(${withheld}::text[])`;
    await s.sql`UPDATE ${s.sql('core')}.${s.sql(partition)} SET withheld_at = now() WHERE document_id = ANY(${withheld}::text[])`;
    assert.deepEqual(await read(), new Set(readable));
});

test('@lesson P3 between Spaces: another Space\'s passages move no score, rank or row of a Space\'s own, read alone or beside it', WAITS, async () => {
    const w = await stageWorld(s);
    await written(w, 'TEST The quokka survey of the hill.');
    await written(w, 'TEST A ledger of the year, the quokka in it.');
    await written(w, 'TEST Another ledger, no animal.');
    const alone = await lexicalChannel(s.db, asked(w, subject(w.member), 'quokka survey ledger'));
    const b = await otherSpace(w, 'space-crowded');
    for (let n = 0; n < 12; n++) await written(b, `TEST quokka quokka survey ${n}`);
    assert.deepEqual(await lexicalChannel(s.db, asked(w, subject(w.member), 'quokka survey ledger')), alone, 'the same rows, ranks and scores');
    // Read beside it, each Space's rows keep the scores their own Space gives them.
    const both = await lexicalChannel(s.db, asked(w, subject(w.member), 'quokka survey ledger', undefined, [w.clusterId, b.clusterId]));
    const ofB = await lexicalChannel(s.db, asked(b, subject(w.member), 'quokka survey ledger'));
    const scores = new Map([...alone, ...ofB].map((r) => [`${r.documentId}#${r.ordinal}`, r.value]));
    assert.ok(both.length > alone.length && both.every((r) => scores.get(`${r.documentId}#${r.ordinal}`) === r.value), JSON.stringify(both));
});

test('@lesson P3 inside a Space, declared: a passage the reader may not read, of the same Space, counts in its statistics and moves a readable passage\'s score', WAITS, async () => {
    const w = await stageWorld(s);
    const shared = await written(w, 'TEST The quokka survey of the hill.');
    const before = (await lexicalChannel(s.db, asked(w, subject(w.member), 'quokka')))[0]!;
    await written(w, 'TEST quokka quokka quokka, private.', false);
    const after = (await lexicalChannel(s.db, asked(w, subject(w.member), 'quokka')))[0]!;
    assert.deepEqual([before.documentId, after.documentId], [shared.documentId, shared.documentId]);
    assert.notEqual(after.value, before.value, 'the Space\'s statistics, readable or not');
});

// @lesson -- red with the store's reads counted by the plan's nodes that scan it: a function that reads core.documents where the plan
// evaluates its LIMIT reads under no such node; red with an index's own pages counted, which the planner reads for its height or an empty
// one's root, the more once a backend's caches reset -- another file's scratch database taking its DDL in one commit. The lesson reads
// its backend's own counts of each relation of the store: a scan begun of it, a page read of one that is no index.
test('@lesson a read of no Space reads nothing of the store: no relation of it scanned, no page of a table of it read, by its backend\'s own counts, on a connection of the product\'s client that ran it once, its caches reset since', WAITS, async () => {
    const w = await stageWorld(s);
    await written(w, 'TEST The quokka survey of the hill.');
    const statement = searchStatement(s.db, asked(w, subject(w.member), 'quokka survey', undefined, [])).toSQL();
    type Unsafe = { unsafe: (text: string, params: unknown[]) => Promise<Array<Record<string, unknown>>> };
    const client = (s.db as unknown as { $client: { begin: (fn: (tx: Unsafe) => Promise<void>) => Promise<void> } }).$client;
    // The backend's counts of its transaction, relation by relation: of the store, the scans begun and the pages read of each relation
    // that is no index; of the catalog, its pages.
    const counted = async (held: Unsafe) => new Map((await held.unsafe(`SELECT c.oid::pg_catalog.regclass::text AS relation,
        c.relnamespace = 'core'::pg_catalog.regnamespace AS store, CASE WHEN c.relnamespace = 'core'::pg_catalog.regnamespace
            THEN pg_catalog.pg_stat_get_xact_numscans(c.oid) + CASE WHEN c.relkind = 'i' THEN 0 ELSE pg_catalog.pg_stat_get_xact_blocks_fetched(c.oid) END
            ELSE pg_catalog.pg_stat_get_xact_blocks_fetched(c.oid) END AS n
        FROM pg_catalog.pg_class AS c WHERE c.relnamespace IN ('core'::pg_catalog.regnamespace, 'pg_catalog'::pg_catalog.regnamespace)`, []))
        .map((row) => [String(row.relation), { store: row.store === true, n: Number(row.n) }] as const));
    /** The relations of the store, and of the catalog, whose counts `run` moved. */
    const read = async (held: Unsafe, run: () => Promise<unknown>) => {
        const before = await counted(held);
        await run();
        const moved = [...await counted(held)].filter(([relation, { n }]) => n !== before.get(relation)?.n);
        return { store: moved.filter(([, { store }]) => store).map(([relation]) => relation).sort(), catalog: moved.filter(([, { store }]) => !store).length };
    };
    // One connection, a transaction's, which ran the statement once: the pool would hand the run a fresh backend or a warm one.
    await client.begin(async (held) => {
        await held.unsafe(statement.sql, statement.params);
        const warm = await read(held, () => held.unsafe(statement.sql, statement.params));
        // The shared cluster's other files, here: another connection commits some thirty thousand invalidations of the catalog at once.
        await s.sql.unsafe(`DO $$ BEGIN FOR i IN 1..2000 LOOP EXECUTE pg_catalog.format('CREATE TABLE pg_temp.lesson_reset_%s (a pg_catalog.int4)', i); END LOOP; END $$`);
        const reset = await read(held, () => held.unsafe(statement.sql, statement.params));
        assert.deepEqual({ warm: warm.store, reset: reset.store }, { warm: [], reset: [] }, 'a relation of the store read by a read of no Space');
        assert.ok(reset.catalog > warm.catalog, `the control: the catalog read again since the reset, ${reset.catalog} relations against ${warm.catalog}`);
        // The controls: a read of the Space, run once too; a read inside a function, where the plan evaluates a LIMIT, its count held to
        // the table's own scan, since once a vacuum marks its pages all-visible an index-only scan of documents_brief_ns_idx is cheaper;
        // an index probe that finds nothing, its index scanned alone; a row read by its place, its table's page alone.
        const ofSpace = searchStatement(s.db, asked(w, subject(w.member), 'quokka survey')).toSQL();
        await held.unsafe(ofSpace.sql, ofSpace.params);
        assert.ok((await read(held, () => held.unsafe(ofSpace.sql, ofSpace.params))).store.includes('core.documents'), 'a read of the Space');
        await held.unsafe('CREATE FUNCTION pg_temp.lesson_documents() RETURNS pg_catalog.int8 LANGUAGE sql SET enable_seqscan = on SET enable_indexscan = off '
            + 'SET enable_indexonlyscan = off SET enable_bitmapscan = off SET max_parallel_workers_per_gather = 0 AS \'SELECT pg_catalog.count(*) FROM core.documents\'', []);
        assert.deepEqual((await read(held, () => held.unsafe('SELECT 1 LIMIT pg_temp.lesson_documents()', []))).store, ['core.documents'], 'a read inside a function');
        await held.unsafe('DROP FUNCTION pg_temp.lesson_documents()', []);
        const scans = (on: string) => held.unsafe(`SELECT pg_catalog.set_config('enable_seqscan', '${on}', true), pg_catalog.set_config('enable_bitmapscan', '${on}', true)`, []);
        await scans('off');
        const probe = (await read(held, () => held.unsafe('SELECT 1 FROM core.documents WHERE document_id = \'nobody\'', []))).store;
        await scans('on');
        assert.ok(probe.length === 1 && probe[0] !== 'core.documents', `an index probe that finds nothing: ${JSON.stringify(probe)}`);
        assert.deepEqual((await read(held, () => held.unsafe('SELECT 1 FROM core.documents WHERE ctid = \'(0,1)\'::pg_catalog.tid', []))).store, ['core.documents'],
            'a row read by its place');
    });
});

test('@lesson a word the question repeats is one lexeme, counted once: the channel reads "quokka quokka census" as "quokka census"', WAITS, async () => {
    const w = await stageWorld(s);
    await written(w, 'TEST The quokka survey of the hill.');
    await written(w, 'TEST A census of the year, a quokka in it.');
    await written(w, 'TEST The census, no animal.');
    assert.deepEqual(await lexicalChannel(s.db, asked(w, subject(w.member), 'quokka Quokka quokkas census')),
        await lexicalChannel(s.db, asked(w, subject(w.member), 'quokka census')));
});

// @lesson -- red with a word kept beside a compound that holds it (db/lexical_query.sql): "mail e-mail" handed to BM25 whole reads mail
// twice, the second time as the compound's part.
test('@lesson a word a hyphenated compound of the question also holds is one lexeme, counted once: "mail e-mail" is read as "e-mail"', WAITS, async () => {
    for (const [question, read] of [['mail e-mail', 'e-mail'], ['ledger self-ledger ledger', 'self-ledger'], ['quokka quokka census', 'quokka census']] as const) {
        const [row] = await s.sql<Array<{ read: string; repeated: number }>>`SELECT core.lexical_query(${question}) AS read,
            (SELECT pg_catalog.count(*)::int FROM pg_catalog.unnest(pg_catalog.to_tsvector('english', core.lexical_query(${question}))) AS u
              WHERE pg_catalog.cardinality(u.positions) > 1) AS repeated`;
        assert.deepEqual({ ...row }, { read, repeated: 0 }, question);
    }
});

/** The words' channel of `w`'s Space for `question`, through its index's ordered scan, which a Space of many passages is read through. */
const orderedWords = (w: StageWorld, question: string) => s.db.transaction(async (tx) => {
    for (const setting of [sql`SET LOCAL enable_seqscan = off`, sql`SET LOCAL enable_sort = off`]) await tx.execute(setting);
    return lexicalChannel(tx, asked(w, subject(w.writer), question));
});

/** A Space's index of words rebuilt, as the upkeep rebuilds it: said so, neither put off nor cut short, and the index another file than it was. */
async function wordsRebuilt(key: string): Promise<void> {
    const file = async () => (await s.sql<{ file: number }[]>`SELECT pg_relation_filenode(${`core.${lexiconOfSpace(key).index}`}::regclass) AS file`)[0]!.file;
    const was = await file();
    assert.deepEqual(await rebuildLexicons(s.db, [key]), { rebuilt: [key], held: [], putOff: [] });
    assert.notEqual(await file(), was);
}

// @lesson -- red on a pg_textsearch before 1.6: the words written since the index last took some in are weighed by another length of their passage
// than the one the index keeps, so that one question gives two orders, before they go into it and after.
test('@lesson the words just written are weighed as the index weighs them: of two passages that hold the question\'s word once, their lengths one to the index, neither scores better, before their words go into it and after', WAITS, async () => {
    const w = await stageWorld(s);
    const long = (words: number) => `The quokka ${Array.from({ length: words }, (_, k) => `reed${k}`).join(' ')}.`;
    for (const words of [91, 88]) await written(w, long(words));
    const scores = async () => (await orderedWords(w, 'quokka')).map((row) => Number(row.value).toFixed(4));
    const fresh = await scores();
    assert.deepEqual([fresh.length, fresh[0]], [2, fresh[1]]);
    await wordsRebuilt(spaceKeyOf(w.projectId, w.clusterId));
    assert.deepEqual(await scores(), fresh);
});

// @lesson -- red on a pg_textsearch before 1.7: where a row of a page was withheld in place, a merge of the index's parts after a rebuild takes the
// rows of that page out of their order, and gives one's words to another: the passage that holds both words comes after one that holds one.
test('@lesson the passage that holds both words of the question comes first where its Space had documents deleted, a version withheld and its index rebuilt before it was written, and the index\'s parts were merged since', WAITS, async () => {
    const w = await stageWorld(s);
    const key = spaceKeyOf(w.projectId, w.clusterId);
    const { index, partition } = lexiconOfSpace(key);
    const before: string[] = [];
    for (const words of ['willow', 'heron', 'heron', 'willow', 'heron', 'willow']) before.push((await written(w, words)).documentId);
    for (const gone of [0, 3]) assert.deepEqual(await eraseDocument(s.db, { projectId: w.projectId, documentId: before[gone]! }), { erased: true });
    await s.sql.unsafe(`VACUUM core.${partition}`);
    await s.db.transaction((tx) => withheldWords(tx, w.projectId, [{ spaceKey: key, documentId: before[5]! }], '2026-12-01T00:00:00Z'));
    await cleanPartitions(s.db, [key]);
    await wordsRebuilt(key);
    const [both, one] = [await written(w, 'heron marsh'), await written(w, 'marsh')];
    await s.sql`SELECT bm25_spill_index(${`core.${index}`})`;
    await s.sql`SELECT bm25_force_merge(${`core.${index}`})`;
    const found = await orderedWords(w, 'heron marsh');
    assert.deepEqual([found[0]?.documentId, new Set(documentsOf(found))], [both.documentId, new Set([both.documentId, one.documentId, before[1], before[2], before[4]])]);
});

test('@lesson the vector channel narrows on no vector\'s norm: a passage whose vector is zero in half precision still stands in the exact order, last', WAITS, async () => {
    const w = await stageWorld(s);
    const kept = await written(w, 'TEST The heron survey of the marsh.');
    const zero = await written(w, 'TEST A passage of no direction.');
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    await s.sql`UPDATE ${s.sql('core')}.${s.sql(partition)} SET embedding = ${`[${new Array(1536).fill(0).join(',')}]`}::extensions.vector WHERE document_id = ${zero.documentId}`;
    assert.deepEqual(documentsOf(await vectorChannel(s.db, asked(w, subject(w.member), 'heron', 'TEST The heron survey of the marsh.'))),
        [kept.documentId, zero.documentId]);
});

test('@lesson the vector channel takes the exact order where the index gives fewer than K: its K rows the nearest readable ones', WAITS, async () => {
    const w = await stageWorld(s);
    for (let n = 0; n < 6; n++) await written(w, `TEST The cormorant log, entry ${n}.`);
    const search = asked(w, subject(w.member), 'cormorant', 'TEST The cormorant log, entry 3.');
    const exact = await vectorChannel(s.db, search);
    assert.equal(exact.length, 6);
    // The index taken and made to give one row: the statement reads the exact order, the same rows.
    const narrowed = await s.db.transaction(async (tx) => {
        for (const setting of [sql`SET LOCAL hnsw.iterative_scan = off`, sql`SET LOCAL hnsw.ef_search = 1`, sql`SET LOCAL enable_seqscan = off`, sql`SET LOCAL enable_sort = off`]) {
            await tx.execute(setting);
        }
        const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
        const plan = await tx.execute<{ 'QUERY PLAN': string }>(sql`EXPLAIN (COSTS OFF) SELECT 1 FROM ${sql.identifier('core')}.${sql.identifier(partition)} WHERE embedding IS NOT NULL
            ORDER BY (embedding::extensions.halfvec(1536)) OPERATOR(extensions.<=>) (${`[${vectorOf('TEST The cormorant log, entry 3.').join(',')}]`}::extensions.halfvec(1536)) LIMIT ${sql.raw(String(CHANNEL_K))}`);
        assert.match([...plan].map((line) => line['QUERY PLAN']).join('\n'), new RegExp(`Index Scan using ${partition}_embedding_idx`), 'the control: the Space\'s index answers the order');
        return vectorChannel(tx, search);
    });
    assert.deepEqual(narrowed, exact);
});

test('@lesson the records are no row of the search: its rows are the fusion of its two channels and nothing else, a record holding every word of the question', WAITS, async () => {
    const w = await stageWorld(s);
    const person = `[PERSON_${'d6'.repeat(8)}]`;
    const doubles = laterDoubles([person]);
    const signed = await receive(s, w, { content: `TEST ${person} signed the lease of the depot.`, page: { sourceDoc: `pdf_${hex(8)}`, number: 1 }, publish: true });
    assert.equal((await runStageThree(laterPorts(w, s.db, doubles), await throughStages(s, w, signed, 3, doubles))).kind, 'committed');
    const [record] = await s.sql<{ content: string }[]>`SELECT content FROM core.memories WHERE document_id = ${signed.documentId}`;
    assert.match(record?.content ?? '', /meeting .* attended, by the call/, 'the control: a record whose statement holds the question');
    const garden = 'TEST Another page, of the garden.';
    await written(w, garden);
    const search = asked(w, subject(w.member), 'meeting attended call', garden);
    const fused = new Map<string, number>();
    for (const row of [...await lexicalChannel(s.db, search), ...await vectorChannel(s.db, search)]) {
        const key = `${row.documentId}#${row.ordinal}`;
        fused.set(key, (fused.get(key) ?? 0) + 1 / (RRF_K + Number(row.r)));
    }
    const expected = [...fused].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, ANSWER_K);
    const rows = await searchPassages(s.db, search);
    assert.deepEqual(rows.map((r) => `${r.documentId}#${r.ordinal}`), expected.map(([key]) => key));
    assert.ok(rows.every((r, i) => Math.abs(r.score - expected[i]![1]) < 1e-12));
});

// @lesson -- red with the places taken before any fold (passageSearch.ts, fusedOf): one writer's words written twice take two places, the
// earlier saying nothing of the later; with a fold of every writer's equal texts, another's words -- another subject's, her own agent's, a
// host's -- read as the first writer's; and with the folded row scored as its latest copy alone, a better copy's place lost.
test('@lesson one writer\'s equal texts are one row, its latest stated at the best score among them, the others also said with their days; another writer\'s equal text a row of its own, a person\'s agent or a host another writer; ties by the passage\'s address', WAITS, async () => {
    const w = await stageWorld(s);
    const text = 'TEST The same egret note.';
    const [first, second, agent, host] = [await written(w, text), await written(w, text), await written(w, text), await written(w, text)];
    const theirs = await written(w, text, true, w.member);
    // The same subject as another writer: her agent, declared; a host that wrote for her. The later copy found by its words alone, the
    // earlier by both channels: the better place the earlier's.
    await s.sql`UPDATE core.documents SET speaker = 'agent' WHERE project_id = ${w.projectId} AND document_id IN ${s.sql([agent.documentId, host.documentId])}`;
    await s.sql`UPDATE core.documents SET host = ${'a1'.repeat(32)} WHERE project_id = ${w.projectId} AND document_id = ${host.documentId}`;
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    await s.sql`UPDATE ${s.sql('core')}.${s.sql(partition)} SET embedding = NULL, embedding_model = NULL WHERE document_id = ${second.documentId}`;
    const search = asked(w, subject(w.member), 'egret note', text);
    const fused = new Map<string, number>();
    for (const row of [...await lexicalChannel(s.db, search), ...await vectorChannel(s.db, search)]) fused.set(row.documentId, (fused.get(row.documentId) ?? 0) + 1 / (RRF_K + Number(row.r)));
    const rows = await searchPassages(s.db, search);
    assert.deepEqual(documentsOf(rows).sort(), [second, agent, host, theirs].map((d) => d.documentId).sort(), 'one row of the writer\'s two, its latest; one of each other writer');
    const day = rows[0]!.versionAt!.slice(0, 10);
    assert.ok(fused.get(first.documentId)! > fused.get(second.documentId)!, 'the control: the earlier copy the better placed');
    const expected = [{ documentId: second.documentId, score: fused.get(first.documentId)!, alsoSaid: [{ documentId: first.documentId, ordinal: 1, day, dayStated: false }] },
        ...[agent, host, theirs].map((d) => ({ documentId: d.documentId, score: fused.get(d.documentId)!, alsoSaid: [] }))]
        .sort((a, b) => b.score - a.score || (a.documentId < b.documentId ? -1 : 1));
    assert.deepEqual(rows.map((r) => ({ documentId: r.documentId, alsoSaid: r.alsoSaid.map(({ documentId, ordinal, day: d, dayStated }) => ({ documentId, ordinal, day: d, dayStated })) })),
        expected.map(({ documentId, alsoSaid }) => ({ documentId, alsoSaid })));
    assert.ok(rows.every((r, i) => Math.abs(r.score - expected[i]!.score) < 1e-12), `${JSON.stringify(rows.map((r) => r.score))} for ${JSON.stringify(expected.map((e) => e.score))}`);
});

// @lesson -- red with two texts told apart by the type of a name's tag (passageSearch.ts, sameWords): what a card's line said and a sentence said again takes
// two places, neither beside the other. Red with the two one row where the latest writes the name under another type than the registry holds it under (nameTags.ts, asRegistered): whoever may
// be shown the name by the other's tag alone is shown it no more.
test('@lesson one writer\'s texts that differ by the tag under which they write one name are one text, where the latest writes it as the registry holds it; else, and by another name, two', WAITS, async () => {
    const w = await stageWorld(s);
    const [shop, other] = [hex(8), hex(8)];
    const text = (tag: string) => `TEST The dunlin count of ${tag}.`;
    const line = await receive(s, w, { content: text(`[LOCATION_${shop}]`), inPart: [shop], publish: true });
    const [job] = await claimed(s, [stageJob(line, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed');
    await claimed(s, [stageJob(line, 2)]);
    const [again, apart] = [await written(w, text(`[ORGANIZATION_${shop}]`)), await written(w, text(`[ORGANIZATION_${other}]`))];
    const rows = await searchPassages(s.db, asked(w, subject(w.member), 'dunlin count', text('a shop')));
    const folded = (found: typeof rows) => new Map(found.map((row) => [row.documentId, row.alsoSaid.map((also) => also.documentId)]));
    assert.deepEqual(folded(rows), new Map([[again.documentId, [line.documentId]], [apart.documentId, []]]));
    const held = async (type: string, partsOnly: boolean) => {
        await s.sql`UPDATE core.entity_identity SET entity_type = ${type}, parts_only = ${partsOnly} WHERE project_id = ${w.projectId} AND entity_id = ${shop}`;
        return folded(await searchPassages(s.db, asked(w, subject(w.member), 'dunlin count', text('a shop'))));
    };
    assert.deepEqual(await held('LOCATION', false), new Map([[again.documentId, []], [line.documentId, []], [apart.documentId, []]]), 'a place to the registry, and the latest writes a firm');
    assert.deepEqual(await held('LOCATION', true), new Map([[again.documentId, [line.documentId]], [apart.documentId, []]]), 'of no type yet: neither says more than the other');
});

// @lesson -- red with the places taken before the fold (passageSearch.ts, fusedOf): a writer's copies of one text took every place, the
// other texts read nowhere.
test('@lesson a writer\'s copies of one text take one place: the fold reads every candidate of both channels before the ten places, and the other texts keep theirs', WAITS, async () => {
    const w = await stageWorld(s);
    const copy = 'TEST The bittern ledger, copied.';
    const copies = [];
    for (let n = 0; n < ANSWER_K + 2; n++) copies.push(await written(w, copy));
    const others = [await written(w, 'TEST A bittern seen at the ledger pond.'), await written(w, 'TEST The ledger of the bittern count.')];
    const rows = await searchPassages(s.db, asked(w, subject(w.member), 'bittern ledger', copy));
    const ofCopy = rows.filter((r) => r.text === copy);
    assert.equal(ofCopy.length, 1, 'one row of the copies');
    assert.deepEqual([ofCopy[0]!.documentId, ...ofCopy[0]!.alsoSaid.map((a) => a.documentId)].sort(), copies.map((d) => d.documentId).sort(), 'every copy, its row or beside it');
    assert.ok(others.every((d) => rows.some((r) => r.documentId === d.documentId)), 'the other texts keep their places');
});
test('@lesson where the search reads: the extension beside pgvector, which the product\'s path does not name; a Space\'s index on the column lexicon, no expression', WAITS, async () => {
    const w = await stageWorld(s);
    const [ext] = await s.sql<{ nsp: string }[]>`SELECT extnamespace::regnamespace::text AS nsp FROM pg_catalog.pg_extension WHERE extname = 'pg_textsearch'`;
    assert.equal(ext?.nsp, 'extensions');
    const [path] = await s.db.execute<{ search_path: string }>(sql`SHOW search_path`);
    assert.equal(path?.search_path, 'pg_catalog, pg_temp');
    const { partition, index } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const [shape] = await s.sql<{ expressions: boolean; columns: string }[]>`SELECT i.indexprs IS NOT NULL AS expressions,
            (SELECT string_agg(a.attname, ',') FROM unnest(i.indkey) AS k(n) JOIN pg_catalog.pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = k.n) AS columns
        FROM pg_catalog.pg_index i WHERE i.indexrelid = ${`core.${index}`}::regclass AND i.indrelid = ${`core.${partition}`}::regclass`;
    assert.deepEqual({ ...shape }, { expressions: false, columns: 'lexicon' });
});

test('@lesson a passage whose vector an erasure cleared is found by its words and by no vector', WAITS, async () => {
    const w = await stageWorld(s);
    const person = `[PERSON_${hex(8)}]`;
    const one = await written(w, `TEST ${person} kept the quokka ledger of the hill.`);
    const erased = await erasePerson(s.db, { projectId: w.projectId, tags: [person], erasureKeys: [], pieceKeys: [] },
        async () => { throw new Error('the masker is asked nothing: she is erased by her tag'); });
    assert.deepEqual(erased.vectorsCleared.map((p) => p.documentId), [one.documentId], 'the erasure cleared the passage\'s vector');
    const [stored] = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE project_id = ${w.projectId} AND document_id = ${one.documentId}`;
    const reader = subject(w.member);
    // The question's vector the one the passage's text as the erasure left it is made of: nothing nearer could be asked.
    assert.deepEqual(documentsOf(await vectorChannel(s.db, asked(w, reader, 'quokka ledger', stored!.text))), [], 'no vector of it is searched');
    assert.deepEqual(documentsOf(await lexicalChannel(s.db, asked(w, reader, 'quokka ledger'))), [one.documentId], 'its words still find it');
});

// @lesson -- red with the search's statement failing as the driver's error (passageSearch.ts): its route could not tell a failure of
// the way to the database, which a retry may meet no more, from the statement's own, and answered each 500.
test('@lesson a search whose statement fails is a PassageSearchFailure with its code alone: a database with no schema, a server that refuses the connection; its message names no question', async () => {
    // The cluster's maintenance database, which holds no schema of the core's: nothing made for it, so no other suite's role meets it.
    const bare = postgres(maintenanceUrl(), { max: 1, onnotice: () => {} });
    const refused = postgres('postgresql://postgres@127.0.0.1:9/nowhere', { max: 1, connect_timeout: 5, onnotice: () => {} });
    const search: PassageSearch = { reader: subject('TEST-reader'), scope: { projectId: 'prj-secret', clusterIds: ['space-secret'] }, question: 'TEST the secret heron',
        vector: vectorOf('TEST the secret heron'), embeddingModel: EMBEDDING_SPACE_STAMP, generation: 0, day: TODAY };
    try {
        for (const [db, code] of [[drizzle(bare), 'BARE'], [drizzle(refused), 'ECONNREFUSED']] as const) {
            await assert.rejects(searchPassages(db, search), (error: unknown) => {
                assert.ok(error instanceof PassageSearchFailure, String(error));
                if (code === 'BARE') assert.match(String(error.code), /^[0-9A-Z]{5}$/, 'a SQLSTATE');
                else assert.equal(error.code, code);
                for (const said of ['secret', 'heron', 'prj-secret', 'space-secret']) assert.ok(!error.message.includes(said), error.message);
                assert.equal((error as { cause?: unknown }).cause, undefined);
                return true;
            });
        }
    } finally {
        await refused.end({ timeout: 5 });
        await bare.end({ timeout: 5 });
    }
});

// @lesson -- red with every Space's branch reading the first Space's partition (lexicalBranch, `search.scope.clusterIds[0]`): the first
// Space's rows read twice and the second's never, every other lesson green.
test('@lesson two Spaces read together: each Space\'s lexical branch reads its own partition, each Space\'s rows once, whichever Space is named first', WAITS, async () => {
    const w = await stageWorld(s);
    const b = await otherSpace(w, 'space-opal-second');
    const ids = [(await written(w, 'TEST The invented opal census.')).documentId, (await written(b, 'TEST The invented opal census.')).documentId].sort();
    for (const spaces of [[w.clusterId, b.clusterId], [b.clusterId, w.clusterId]]) {
        assert.deepEqual(documentsOf(await lexicalChannel(s.db, asked(w, subject(w.member), 'opal census', undefined, spaces))).sort(), ids, spaces.join(', '));
    }
});

// @lesson -- red with every Space's vector branch reading the first Space's partition and its index (vectorBranch, `clusterIds[0]`).
test('@lesson two Spaces read together: each Space\'s vector branch reads its own partition and index, each Space\'s rows once, whichever is named first', WAITS, async () => {
    const w = await stageWorld(s);
    const b = await otherSpace(w, 'space-agate-second');
    const text = 'TEST The invented agate census.';
    const ids = [(await written(w, text)).documentId, (await written(b, text)).documentId].sort();
    for (const spaces of [[w.clusterId, b.clusterId], [b.clusterId, w.clusterId]]) {
        assert.deepEqual(documentsOf(await vectorChannel(s.db, asked(w, subject(w.member), 'agate census', text, spaces))).sort(), ids, spaces.join(', '));
    }
});

// @lesson -- red with one HNSW index for the passages of every Space (passages_embedding_hnsw on core.passages): the channel's scans read
// a relation and an index that hold every Space's vectors, so that another Space's vectors decide which passages of a Space it finds.
// The plan's relations hold that red: where the shared index gives fewer than K, the exact order answers the same rows.
test('@lesson P3 for vectors: each Space\'s branch scans its own partition and its HNSW index, no relation that holds another Space\'s vectors; a crowd of vectors in a Space it does not read moves none of its rows', WAITS, async () => {
    const w = await stageWorld(s);
    const b = await otherSpace(w, 'space-tern-second');
    const crowd = await otherSpace(w, 'space-tern-crowd');
    const text = 'TEST The tern census of the estuary.';
    for (let n = 0; n < 3; n++) {
        await written(w, `${text} ${n}`);
        await written(b, `${text} ${n + 3}`);
    }
    const search = asked(w, subject(w.member), 'tern census', text, [w.clusterId, b.clusterId]);
    const alone = await vectorChannel(s.db, search);
    assert.equal(alone.length, 6, 'the control: every passage of the two Spaces read');
    // The question's own vector, a dozen times, in a Space the read does not name: nearer than any passage of the two it names.
    for (let n = 0; n < 12; n++) await written(crowd, text);
    assert.deepEqual(await vectorChannel(s.db, search), alone, 'the same rows, ranks and distances');
    const own = [w, b].map((space) => lexiconOfSpace(spaceKeyOf(space.projectId, space.clusterId)).partition).sort();
    const { tables, indexes } = await vectorsIn(s, scanned(await planOf(s, searchStatement(s.db, search).toSQL())));
    assert.deepEqual([tables, indexes], [own, own], 'the relations of the plan that hold vectors, and the tables its HNSW scans are on');
});

// @lesson -- red with the exact order dropped from a Space's branch (vectorBranch, its index's rows alone): a Space whose index finds
// no readable row among its first ones, beside a Space whose index gives K, gave no row, where its exact order holds readable ones.
// Red too with the exact order run where the index gave K (its rows twice), and with a LIMIT other than K in the words' channel.
test('@lesson P2 for each Space: a Space whose index gives fewer than K readable rows reads its exact order, beside a Space whose index gives K', WAITS, async () => {
    const x = await stageWorld(s);
    const y = await otherSpace(x, 'space-skua-second');
    // In x, K + 2 readable passages; in y, K + 5 the reader may not read, nearer than anything, then 3 it may read, nearer than x's.
    for (let n = 0; n < CHANNEL_K + 2; n++) await plantVector(x, (await written(x, `TEST The skua log, entry ${n}.`)).documentId, toward(0.5 + n / 100));
    const hidden: string[] = [];
    for (let n = 0; n < CHANNEL_K + 5; n++) {
        const one = await written(y, `TEST The skua log, kept ${n}.`, false);
        await plantVector(y, one.documentId, toward((n + 1) / 1000));
        hidden.push(one.documentId);
    }
    const readable: string[] = [];
    for (let n = 0; n < 3; n++) {
        const one = await written(y, `TEST The skua log, shared ${n}.`);
        await plantVector(y, one.documentId, toward(0.3 + n / 100));
        readable.push(one.documentId);
    }
    const question = (spaces: readonly string[]): PassageSearch => ({ ...asked(x, subject(x.member), 'skua log', 'unused', spaces), vector: toward(0) });
    const k = sql.raw(String(CHANNEL_K));
    const nearest = (space: StageWorld) => sql`SELECT document_id FROM ${sql.identifier('core')}.${sql.identifier(lexiconOfSpace(spaceKeyOf(space.projectId, space.clusterId)).partition)}
        WHERE embedding IS NOT NULL ORDER BY (embedding::extensions.halfvec(1536)) OPERATOR(extensions.<=>) (${`[${toward(0).join(',')}]`}::extensions.halfvec(1536)) LIMIT ${k}`;
    const narrowed = (spaces: readonly string[]) => s.db.transaction(async (tx) => {
        // The index taken and made to give its first K: a partition this small is otherwise read whole and sorted.
        for (const setting of [sql`SET LOCAL hnsw.iterative_scan = off`, sql`SET LOCAL hnsw.ef_search = ${k}`, sql`SET LOCAL enable_seqscan = off`, sql`SET LOCAL enable_sort = off`]) {
            await tx.execute(setting);
        }
        // The controls: each Space's index, alone and unfiltered, gives its K nearest; y's, every one a passage the reader may not read.
        const first = await tx.execute<{ document_id: string }>(nearest(y));
        assert.ok(first.length === CHANNEL_K && [...first].every((row) => hidden.includes(row.document_id)), 'y\'s index gives no readable row among its first');
        assert.equal((await tx.execute<{ document_id: string }>(nearest(x))).length, CHANNEL_K, 'x\'s index gives K');
        return vectorChannel(tx, question(spaces));
    });
    for (const spaces of [[x.clusterId, y.clusterId], [y.clusterId, x.clusterId]]) {
        const rows = documentsOf(await narrowed(spaces));
        assert.deepEqual([rows.length, new Set(rows).size], [CHANNEL_K, CHANNEL_K], spaces.join(', '));
        assert.deepEqual(rows.slice(0, 3), readable, `y's readable passages, the nearest: ${spaces.join(', ')}`);
    }
    // The words' channel over the same Spaces keeps K as well: K + 5 passages the reader may read there hold the question's words.
    assert.equal((await lexicalChannel(s.db, question([x.clusterId, y.clusterId]))).length, CHANNEL_K);
});

/** A generation of `w`'s project published with `links`: its number. */
const published = (w: StageWorld, links: readonly IdentityLink[]) => s.db.transaction((tx) => publishGeneration(tx, w.projectId, links));

// @lesson -- red with the lexical channel reading no class (passageSearch.ts, the query without expansionOf), with an expansion of the
// project's newest generation in place of the one its request fixed, and with the root's members left out: a class's other tags unread.
test('@lesson a question\'s identity reads the words of its class in the generation its request fixed: another identity of the class is found, its own root\'s; a generation that links it to none, or none published, its own words alone', WAITS, async () => {
    const w = await stageWorld(s);
    const [a, b, c] = [hex(8), hex(8), hex(8)];
    const tag = (id: string) => `[PERSON_${id}]`;
    const [ofA, ofB, ofC] = [await written(w, `TEST ${tag(a)} signed the heron lease.`), await written(w, `TEST ${tag(b)} filed the osprey report.`),
        await written(w, `TEST ${tag(c)} kept the plover ledger.`)];
    const found = async (question: string, generation: number) =>
        new Set(documentsOf(await lexicalChannel(s.db, { ...asked(w, subject(w.writer), question), generation })));
    assert.deepEqual(await found(`Who is ${tag(a)}?`, 0), new Set([ofA.documentId]), 'none published: its own');
    const one = await published(w, [{ id: b, root: a }]);
    const two = await published(w, [{ id: c, root: a }]);
    assert.deepEqual(await found(`Who is ${tag(a)}?`, one), new Set([ofA.documentId, ofB.documentId]), 'a root: the identity under it');
    assert.deepEqual(await found(`Who is ${tag(b)}?`, one), new Set([ofA.documentId, ofB.documentId]), 'an identity under a root: the root\'s class');
    assert.deepEqual(await found(`Who is ${tag(b)}?`, two), new Set([ofB.documentId]), 'a later generation that links it to none: its own');
    assert.deepEqual(await found(`Who is ${tag(a)}?`, two), new Set([ofA.documentId, ofC.documentId]), 'each request its own generation\'s class');
});

// @lesson -- red with a question's name read under its own tag's type alone (nameTags.ts, askedUnderTypes), or the names of its class under the type the
// registry holds alone (passageSearch.ts, expansionOf): a statement, written before a context gave the shop its type, is found by no question.
test('@lesson a question that names a name finds the passages that write it under each type a name takes, whichever type the question writes, at no generation and in its class\'s; a value\'s tag, its own alone', WAITS, async () => {
    const w = await stageWorld(s);
    const [shop, firm] = [hex(8), hex(8)];
    const line = await receive(s, w, { content: `TEST CARD [LOCATION_${shop}] paid for the heron.`, inPart: [shop], publish: true });
    const [job] = await claimed(s, [stageJob(line, 1)]);
    assert.equal((await runStageOne(firstPorts(w, s.db, embedder()), job!)).kind, 'committed');
    await claimed(s, [stageJob(line, 2)]);
    const [contract, other] = [await written(w, `TEST [ORGANIZATION_${shop}] sells the osprey.`), await written(w, `TEST [ORGANIZATION_${firm}] keeps the plover.`)];
    const texts = await s.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE project_id = ${w.projectId} ORDER BY text`;
    assert.ok(texts.some((p) => p.text.includes(`[LOCATION_${shop}]`)) && texts.some((p) => p.text.includes(`[ORGANIZATION_${shop}]`)), 'the control: one name, two types');
    const found = async (question: string, generation: number) => new Set(documentsOf(await lexicalChannel(s.db, { ...asked(w, subject(w.writer), question), generation })));
    for (const type of ['LOCATION', 'ORGANIZATION', 'PERSON']) assert.deepEqual(await found(`Who is [${type}_${shop}]?`, 0), new Set([line.documentId, contract.documentId]), type);
    assert.deepEqual(await found(`Who is [EMAIL_${shop}]?`, 0), new Set(), 'another class\'s tag');
    const linked = await published(w, [{ id: firm, root: shop }]);
    assert.deepEqual(await found(`Who is [ORGANIZATION_${firm}]?`, linked), new Set([line.documentId, contract.documentId, other.documentId]), 'by the class');
});

// @lesson -- red with the keys unread (passageSearch.ts, expansionOf without core.identity_names), or read at another generation than its
// request's: a question's partial name, an identity of its own that no document writes, finds none of the class its documents wrote it in.
test('@lesson a question\'s keys read the words of the class its request\'s generation publishes each for, by the key\'s identity\'s root; a key of another generation, nothing; the keys read by their index', WAITS, async () => {
    const w = await stageWorld(s);
    const [a, b, q] = [hex(8), hex(8), hex(8)];
    const tag = (id: string) => `[PERSON_${id}]`;
    const [ofA, ofB] = [await written(w, `TEST ${tag(a)} signed the curlew lease.`), await written(w, `TEST ${tag(b)} filed the curlew report.`)];
    const [key, other] = [`nk1_${'5'.repeat(64)}`, `nk1_${'6'.repeat(64)}`];
    // The keys of one generation many, so that their read is planned as a project's: each of a, past the two the lesson reads.
    const filler = Array.from({ length: 3_000 }, (_, i) => ({ key: `nk1_${(i + 1).toString(16).padStart(64, '0')}`, entity: a }));
    const one = await s.db.transaction((tx) => publishGeneration(tx, w.projectId, [{ id: b, root: a }], undefined, { at: 1, keys: [{ key, entity: b }, ...filler] }));
    const two = await s.db.transaction((tx) => publishGeneration(tx, w.projectId, [], undefined, { at: 2, keys: [{ key: other, entity: a }] }));
    const search = (keys: readonly string[], generation: number, question = `Who is ${tag(q)}?`): PassageSearch =>
        ({ ...asked(w, subject(w.writer), question), generation, nameKeys: keys });
    const found = async (keys: readonly string[], generation: number) => new Set(documentsOf(await lexicalChannel(s.db, search(keys, generation))));
    assert.deepEqual(await found([], one), new Set(), 'no key: its own words alone, which no passage holds');
    assert.deepEqual(await found([key], one), new Set([ofA.documentId, ofB.documentId]), 'the key\'s identity, by its root: its whole class');
    assert.deepEqual(await found([key], two), new Set(), 'a generation that publishes the key for none');
    assert.deepEqual(await found([other], two), new Set([ofA.documentId]), 'each request its own generation\'s keys');
    assert.ok((await searchPassages(s.db, search([key], one, 'Who signed?'))).some((r) => r.documentId === ofA.documentId), 'a question of no identity, its keys alone');
    await s.sql`ANALYZE core.identity_names`;
    type Node = { 'Node Type'?: string; 'Relation Name'?: string; 'Index Name'?: string; Plans?: Node[] };
    const nodes = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(nodes)];
    const all = nodes(await planOf(s, searchStatement(s.db, search([key], one)).toSQL()) as Node);
    assert.deepEqual(all.filter((n) => n['Relation Name'] === 'identity_names').map((n) => n['Index Name']), ['identity_names_pk'], 'by the key, never a scan');
});

/** Identities of `w`'s project that no passage of it writes, in its registry. */
const registered = async (w: StageWorld, ids: readonly string[]) => {
    for (const id of ids) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'ORGANIZATION', ${id + hex(24)})`;
    }
};

// @lesson -- red with the classes of the rows' words alone read, their briefs', the question's or a conversation's left out (passageSearch.ts,
// classesShown), or read past their project or the request's generation: a model is not told that two names it is shown are one firm's, or is
// told so of two that its request's generation holds apart. And with the classes read on a row found alone (searchAnsweringStatement): a question that
// finds none, of two names its conversation shows, was counted as of two firms.
test('@lesson a search to be answered reads in its one statement the root of each identity that its rows, their briefs, its question or what is shown beside them name, whether a row is found or none, in the generation its request fixed, and of no other; none of one that is its own root, none where no generation is published; a plain search asks for none', WAITS, async () => {
    const [w, elsewhere] = [await stageWorld(s), await stageWorld(s)];
    const tag = (id: string) => `[ORGANIZATION_${id}]`;
    const [root, inWords, inBrief, inQuestion, inThread, unshown, alone] = Array.from({ length: 7 }, () => hex(8)) as [string, string, string, string, string, string, string];
    const one = await written(w, `TEST ${tag(inWords)} signed the avocet lease with ${tag(alone)}, ${tag(inWords)} the avocet deed.`);
    const ns = hex(8);
    await s.sql`INSERT INTO core.tier3_namespaces ${s.sql({ project_id: w.projectId, ns, owner_kind: 'family', cluster_id: w.clusterId, memory_id: ns.repeat(2), masked_by: 'TEST' })}`;
    await s.sql`UPDATE core.documents SET stage = 2, erasure_mark = ${[1, 2, 0]}, brief = ${s.sql.json({ title: `The lease of ${tag(inBrief)}` })}, brief_ns = ${ns},
        tags = (SELECT pg_catalog.array_agg(t.tag ORDER BY t.tag) FROM pg_catalog.unnest(tags || ${tag(inBrief)}::pg_catalog.text) AS t(tag)),
        brief_residue = ${s.sql.json({ unread: 0, dropped: 0, tooLong: 0, bare: 0, cut: 0, said: 0 })} WHERE project_id = ${w.projectId} AND document_id = ${one.documentId}`;
    await registered(w, [root, inBrief, inQuestion, inThread, unshown]);
    await registered(elsewhere, [root, alone]);
    const members = [inWords, inBrief, inQuestion, inThread, unshown];
    const first = await published(w, members.map((id) => ({ id, root })));
    const second = await published(w, [{ id: inWords, root: alone }]);
    const search = (generation: number): PassageSearch => ({ ...asked(w, subject(w.writer), `Which avocet lease did ${tag(inQuestion)} sign?`), generation });
    const read = async (generation: number, beside: readonly string[] = []) => {
        const { rows, classes } = await searchPassagesAnswering(s.db, search(generation), beside);
        assert.deepEqual([rows.map((row) => row.documentId), rows.some((row) => 'classes' in row)], [[one.documentId], false], 'the fixture: its row, which says nothing of classes');
        return [...classes].sort();
    };
    const under = (ids: readonly string[]) => ids.map((id) => [id, root]).sort();
    assert.deepEqual(await read(first, [inThread, alone]), under([inWords, inBrief, inQuestion, inThread]), 'each shown, by its root, which nothing shows; never one unshown');
    assert.deepEqual(await read(first), under([inWords, inBrief, inQuestion]), 'nothing shown beside them');
    assert.deepEqual(await read(second, [inThread]), [[inWords, alone]], 'the request\'s own generation\'s');
    assert.deepEqual(await read(0, [inThread]), [], 'none published');
    // A Space that holds no passage: no row, and the question's and the conversation's all the same.
    const quiet = await otherSpace(w, 'space-avocet-quiet');
    const empty = async (generation: number) => {
        const { rows, classes, memories, source } = await searchPassagesAnswering(s.db, { ...search(generation), scope: { projectId: w.projectId, clusterIds: [quiet.clusterId] } }, [inThread, alone]);
        assert.deepEqual([rows, [...memories], source], [[], [], { passages: [], briefs: [], writes: [], sourceKeys: [] }], 'nothing found, and nothing of its source');
        return [...classes].sort();
    };
    assert.deepEqual([await empty(first), await empty(second), await empty(0)], [under([inQuestion, inThread]), [], []], 'no row, and each shown by its root all the same');
    // The same links in another project alone: nothing of theirs here.
    const other = await published(elsewhere, [{ id: alone, root }]);
    assert.ok(other === first && !(await read(first, [alone])).some(([id]) => id === alone), 'another project\'s, at a generation of one number: none');
    // What a step of an agent asks beside them (answer/serve.ts): those asked, and no other.
    assert.deepEqual([...await readClasses(s.db, { scope: search(first).scope, generation: first }, [unshown, alone])], [[unshown, root]]);
    const asks = (statement: { toSQL: () => { readonly sql: string } }) => /jsonb_object_agg\(c\.id, c\.root\)/u.test(statement.toSQL().sql);
    assert.deepEqual([asks(searchAnsweringStatement(s.db, search(first))), asks(searchStatement(s.db, search(first))), asks(searchAnsweringStatement(s.db, search(0), [inThread]))],
        [true, false, false], 'a plain search, and one where no generation is published, look for none');
});

// @lesson -- red with the expansion reading a generation gone as one that links nothing (passageSearch.ts, no GB013): its request answered
// with fewer rows, a person's other tags unread, where it is refused and asked again; with the guard read by a scan's row alone
// (passageSearch.ts, `held`): a search of a Space that holds no passage answered no row from a generation gone; and with a read of no
// Space expanding its identity (readsNothing): the guard folded away beside the rule's false, its words' channel alone refused.
test('@lesson a search whose generation is gone past its bound is refused GB013, a failure its route answers as one that may clear, never expanded to nothing, whether its scans find rows or none; a question naming no identity reads no generation', WAITS, async () => {
    const w = await stageWorld(s);
    const quiet = await otherSpace(w, 'space-heron-quiet');
    const [a, b] = [hex(8), hex(8)];
    await written(w, `TEST [PERSON_${a}] signed the egret lease.`);
    await written(w, `TEST [PERSON_${b}] filed the egret report.`);
    const old = await published(w, [{ id: b, root: a }]);
    const current = await published(w, []);
    await published(w, []);
    await s.sql`UPDATE core.identity_generations SET published_at = published_at - '1 hour'::pg_catalog.interval WHERE project_id = ${w.projectId}`;
    await published(w, []);
    assert.deepEqual((await s.sql`SELECT generation FROM core.identity_generations WHERE project_id = ${w.projectId} AND generation = ${old}`).length, 0, 'the fixture: gone');
    await assert.rejects(searchPassages(s.db, { ...asked(w, subject(w.writer), `Who is [PERSON_${a}]?`), generation: old }),
        (error: unknown) => error instanceof PassageSearchFailure && error.code === 'GB013' && isTransientStatementFailure(error.code));
    assert.ok((await searchPassages(s.db, { ...asked(w, subject(w.writer), 'TEST the egret lease'), generation: old })).length > 0, 'no identity, no generation read');
    assert.ok((await searchPassages(s.db, { ...asked(w, subject(w.writer), `Who is [PERSON_${a}]?`), generation: current })).length > 0, 'asked again at a generation kept');
    // A Space that holds no passage: no scan reads a row, and the statement is refused all the same, the words' channel read alone too.
    const none = (question: string, generation: number): PassageSearch => ({ ...asked(w, subject(w.writer), question, question, [quiet.clusterId]), generation });
    await assert.rejects(searchPassages(s.db, none(`Who is [PERSON_${a}]?`, old)), (error: unknown) => error instanceof PassageSearchFailure && error.code === 'GB013', 'rows none');
    await assert.rejects(async () => lexicalChannel(s.db, none(`Who is [PERSON_${a}]?`, old)), (error: unknown) => failureCode(error) === 'GB013', 'the words\' channel, rows none');
    assert.deepEqual([(await searchPassages(s.db, none(`Who is [PERSON_${a}]?`, current))).length, (await searchPassages(s.db, none('TEST the egret lease', old))).length], [0, 0],
        'rows none, served: at a generation kept, and with no identity named');
    // A read of no Space reads nothing, no generation either: its statement expands nothing, and it and the words' channel are served empty.
    const nowhere: PassageSearch = { ...asked(w, subject(w.writer), `Who is [PERSON_${a}]?`, `Who is [PERSON_${a}]?`, []), generation: old };
    assert.doesNotMatch(searchStatement(s.db, nowhere).toSQL().sql, /identity_roots|identity_generations/u, 'a read of no Space: no generation read');
    assert.deepEqual([(await searchPassages(s.db, nowhere)).length, (await lexicalChannel(s.db, nowhere)).length], [0, 0], 'a read of no Space: nothing read, nothing refused');
});

test('a search\'s expansion is bounded by a class of 257 identities, the most one holds, and reads it by index: asked of one member, every other is found, each identity\'s root by identity_roots\' key, its root\'s class by identity_roots_root_idx, each other identity\'s type by entity_identity\'s key, each by its generation; its time measured', WAITS, async (t) => {
    const w = await stageWorld(s);
    const [a, b, z, lone] = [hex(8), hex(8), hex(8), hex(8)];
    await written(w, `TEST [PERSON_${a}] signed the dunlin lease.`);
    await written(w, `TEST [PERSON_${b}] filed the dunlin report.`);
    // A class of 257 under z beside the one of a and b, its statistics read, so that the plan is the one a project's rows are given.
    const others = Array.from({ length: CLASS_IDENTITIES_MOST - 1 }, () => hex(8));
    const [ofZ, ofLast] = [await written(w, `TEST [PERSON_${z}] kept the dunlin ledger.`), await written(w, `TEST [PERSON_${others.at(-1)!}] read the dunlin ledger.`)];
    for (const id of [lone, ...others.slice(0, -1)]) {
        await s.sql`INSERT INTO core.entity_identity (project_id, entity_id, entity_class, entity_type, commitment) VALUES (${w.projectId}, ${id}, 'name', 'PERSON', ${id + hex(24)})`;
    }
    const generation = await published(w, [{ id: b, root: a }, ...others.map((id) => ({ id, root: z }))]);
    await s.sql`ANALYZE core.identity_roots, core.identity_generations, core.entity_identity`;
    const member = { ...asked(w, subject(w.writer), `Who is [PERSON_${others[0]!}]?`), generation };
    const found = new Set(documentsOf(await lexicalChannel(s.db, member)));
    assert.ok(found.has(ofZ.documentId) && found.has(ofLast.documentId), 'asked of one member, the class\'s root and its last member are found');
    const plan = await planOf(s, searchStatement(s.db, member).toSQL());
    type Node = { 'Node Type'?: string; 'Relation Name'?: string; 'Index Name'?: string; 'Index Cond'?: string; 'Subplan Name'?: string; Plans?: Node[] };
    const nodes = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(nodes)];
    const all = nodes(plan as Node);
    // The expansion's own reads: the rows' displacements read the classes too, each unit's (storeReads.ts, displacementsOf).
    const read = nodes(all.find((n) => n['Subplan Name'] === 'CTE expanded')!).filter((n) => n['Index Name']?.startsWith('identity_roots') === true);
    assert.deepEqual(read.map((n) => [n['Index Name'], /generation = /.test(String(n['Index Cond'])), /(entity_id|root_id) = /.exec(String(n['Index Cond']))?.[1]]).sort(),
        [['identity_roots_pk', true, 'entity_id'], ['identity_roots_root_idx', true, 'root_id']], 'an identity\'s root by the whole key, once; its root\'s class by its index');
    const answering = nodes(await planOf(s, searchAnsweringStatement(s.db, member, others.slice(0, 40)).toSQL()) as Node);
    assert.ok(![...all, ...answering].some((n) => n['Relation Name'] === 'identity_roots' && n['Node Type'] === 'Seq Scan'), 'no scan of the generations\' rows, nor for the classes a model is told');
    assert.ok(all.some((n) => n['Relation Name'] === 'entity_identity' && n['Index Name'] === 'entity_identity_pk'), 'the types by the registry\'s key');
    // The time of the search asked of a member of the class of 257, beside one asked of an identity of no class: what the machine gives, said.
    const median = async (search: PassageSearch) => {
        const ms: number[] = [];
        for (let i = 0; i < 7; i++) { const t0 = process.hrtime.bigint(); await searchPassages(s.db, search); ms.push(Number(process.hrtime.bigint() - t0) / 1e6); }
        return ms.sort((x, y) => x - y)[3]!;
    };
    const [ofClass, ofNone] = [await median(member), await median({ ...asked(w, subject(w.writer), `Who is [PERSON_${lone}]?`), generation })];
    t.diagnostic(`the search's median of 7, asked of a member of a class of 257: ${ofClass.toFixed(2)} ms; of an identity of no class: ${ofNone.toFixed(2)} ms`);
    assert.ok(ofClass > 0 && ofNone > 0);
});

// @lesson -- red with the expanded query a row's expression (passageSearch.ts, lexicalBranch): its words read again at each row the Space's
// BM25 scan gives, by its filter, its order or its output, which a question's own words, a constant the plan folds, never are.
test('@lesson with an expansion each Space\'s BM25 scan orders by its words computed once, an init plan, and no row reads them; its rows those of the class; with none, by the constant the plan folds', WAITS, async () => {
    const w = await stageWorld(s);
    const [a, b] = [hex(8), hex(8)];
    const [ofA, ofB] = [await written(w, `TEST [PERSON_${a}] signed the plover lease.`), await written(w, `TEST [PERSON_${b}] filed the plover report.`)];
    const generation = await published(w, [{ id: b, root: a }]);
    const { partition } = lexiconOfSpace(spaceKeyOf(w.projectId, w.clusterId));
    const question = `Who is [PERSON_${a}]?`;
    type Node = { 'Index Name'?: string; 'Order By'?: string; Filter?: string; Output?: string[]; Plans?: Node[] };
    const nodes = (node: Node): Node[] => [node, ...(node.Plans ?? []).flatMap(nodes)];
    // Under the settings planOf takes, the Space's index taken, which a Space of many reads through; the plan with every node's output.
    const scanOf = async (at: PassageSearch['generation']) => {
        const statement = searchStatement(s.db, { ...asked(w, subject(w.writer), question), generation: at }).toSQL();
        const [row] = await s.sql.begin(async (held) => {
            await held.unsafe('SET LOCAL enable_seqscan = off');
            await held.unsafe('SET LOCAL enable_sort = off');
            return held.unsafe(`EXPLAIN (COSTS OFF, VERBOSE, FORMAT JSON) ${statement.sql}`, [...statement.params] as never[]);
        });
        const scans = nodes((row!['QUERY PLAN'] as Array<{ Plan: Node }>)[0]!.Plan).filter((n) => n['Index Name'] === `${partition}_bm25`);
        assert.equal(scans.length, 1, JSON.stringify(row));
        return scans[0]!;
    };
    const found = (at: PassageSearch['generation']) => s.db.transaction(async (tx) => {
        for (const setting of [sql`SET LOCAL enable_seqscan = off`, sql`SET LOCAL enable_sort = off`]) await tx.execute(setting);
        return new Set(documentsOf(await lexicalChannel(tx, { ...asked(w, subject(w.writer), question), generation: at })));
    });
    const scan = await scanOf(generation);
    assert.match(String(scan['Order By']), /<@> \(InitPlan \d+\)\.col1\)$/u, `the words computed once, ${JSON.stringify(scan)}`);
    // The extension's planner has the filter take the scan's own score, by a function given the query beside it: read from there too.
    assert.match(String(scan.Filter), /bm25_text_bm25query_score\(\w+\.lexicon, \(InitPlan \d+\)\.col1, [^<]+\) < '0'::double precision\)/u, 'the filter\'s too');
    assert.doesNotMatch(JSON.stringify([scan['Order By'], scan.Filter, scan.Output]), /lexical_query|to_bm25query/u, 'no row reads them');
    assert.deepEqual(await found(generation), new Set([ofA.documentId, ofB.documentId]), 'the class\'s rows, through the ordered scan');
    assert.match(String((await scanOf(0))['Order By']), /<@> '[^']+'::bm25query\)$/u, 'no expansion: the constant the plan folds');
    assert.deepEqual(await found(0), new Set([ofA.documentId]), 'no expansion: its own words alone');
});
