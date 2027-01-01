// The search of a project's passages: ONE statement under the read rule (readRule.ts), whose two channels keep their own K and
// are fused by reciprocal rank. Each channel reads each Space the read names in a branch of its own, through that Space's partition of
// core.passage_lexicon and its own index -- BM25 for the words, so that a Space's statistics are its own; HNSW for the vectors, so that
// no other Space's vector decides which passages a Space's scan finds --, the rule on the partition's copy of its document's facts for
// that Space alone, so that the LIMIT reaches the index's scan; where a Space's HNSW scan gives fewer than K, that Space's exact order;
// the question's vector bound once. Every candidate fused is read under the rule, one writer's equal texts one row, then the first
// places, each with its document's brief and day and what displaces it (storeReads.ts, displacementsOf), decided again by the kernel.
// The records are no row of it. Ties go to the passage's address. A question's identities' words are their classes' in the generation
// its request fixed (expansionOf), read by index; one gone refuses the statement, GB013, through a guard its top reads once, so that a
// statement that finds no row is refused as one that finds some.

import { and, asc, desc, eq, sql, type SQL, type SQLWrapper, type Subquery, type WithSubquery } from 'drizzle-orm';
import type { AnyPgColumn, WithSubqueryWithSelection } from 'drizzle-orm/pg-core';
import type { Executor } from '../../../../packages/db/src/index.ts';
import { identitiesOf, lexicalText, lexiconOfSpace, spaceKeyOf } from '../search/lexical.ts';
import { EMBEDDING_DIMENSIONS, IDENTITY_TAG_ANYWHERE, PGVECTOR_SCHEMA } from '../schema/columns.ts';
import { documents, identityRoots, passages } from '../schema/index.ts';
import { anyOf } from './listParameter.ts';
import { jsonbAsStored } from './jsonbAsStored.ts';
import { failureCode } from './postgresError.ts';
import { clearMaterialOf, levelsRead, renderingColumn, servedCounts, servedInClear, writingsRead, type ClearMaterial, type ClearRead } from './clearMaterial.ts';
import { asRegistered, askedUnderTypes, inOneWriting, tagsOfRow } from './nameTags.ts';
import { checkNames, clearColumn, clearRows, readRuleConditions, readsNothing, ruleNames, type ReadFactColumns } from './readRule.ts';
import { InvalidCandidateQuery, PassageSearchFailure } from './statementFailures.ts';
import {
    DOCUMENT_READ_COLUMNS, allowedRows, briefSourcesOf, briefUnitEntries, clearHeldRows, dayOrderOver, decidedMoved, dictionariesOf, displacementsOf, documentFacts,
    documentReadFacts, documentWritten, fieldsOf,
    memoryReadFacts, namedWritesOf, besideShownAgain, inClearFor, pageUnitEntries, readableRows, recordShownAgain, type Beside, type Displacement,
    type DisplacementLink, type Held, type MovedIn, type NamedWriteRow, type NamedWrites, type StoreRead,
} from './storeReads.ts';
import { instantOf } from './instants.ts';

/** Each channel's places: the K rows of its own order the fusion reads. */
export const CHANNEL_K = 40;
/** The passages the search answers with. */
export const ANSWER_K = 10;
/** Reciprocal rank fusion's constant: a row at rank r of a channel weighs 1 / (RRF_K + r). */
export const RRF_K = 60;

/** A search: who reads in which Spaces, the masked question, its vector in the embedding space named, and the registry's generation it reads. */
export type PassageSearch = StoreRead & {
    readonly question: string;
    readonly vector: readonly number[];
    readonly embeddingModel: string;
    /** The generation the request's first statement read (sealedIngestFacts.ts, carriedParts), at the edge its admission's, which its ticket names. */
    readonly generation: number;
    /** The question's names' keys (services/masker/src/identity/names.ts): each reaches the class the generation publishes it for. */
    readonly nameKeys?: readonly string[];
    /** The day its rows' displacements are read at, its caller's today in UTC (storeReads.ts, HoldsAt). */
    readonly day: string;
    /**
     * A model reads its rows (answer/tools.ts): each says what of its records no longer holds (storeReads.ts, Moved), as a search for an answer's
     * always do. Absent, a client alone does, whose rows say none of it, and nothing is read for it.
     */
    readonly forModel?: true;
};

/**
 * The words a question's identities' classes add, in the search's generation, each by index: an identity's root by identity_roots' key,
 * the root's class by identity_roots_root_idx, each other identity's type by entity_identity's key, its words as lexicalText writes one, a
 * name's under each type (nameTags.ts);
 * GB013 where the generation is gone, refusing the statement rather than expanding to nothing.
 */
function expansionOf(db: Executor, search: PassageSearch, ids: readonly string[]) {
    const projectId = search.scope.projectId;
    const generation = sql`${search.generation}::pg_catalog.int8`;
    const asked = sql`${sql.param([...ids])}::pg_catalog.text[]`;
    const keys = sql`${sql.param([...(search.nameKeys ?? [])])}::pg_catalog.text[]`;
    return db.$with('expanded', { words: sql<string>`words`.as('words') }).as(sql`SELECT CASE
        WHEN f.generation > 0 AND NOT EXISTS (SELECT 1 FROM core.identity_generations o WHERE o.project_id = ${projectId} AND o.generation = f.generation)
        THEN core.raise_gb('GB013', NULL)::pg_catalog.text
        ELSE COALESCE((SELECT pg_catalog.string_agg(' ' || pg_catalog.lower(pg_catalog.translate(n.tag, '[_]', '')), '' ORDER BY e.entity_id, n.tag)
            FROM (SELECT DISTINCT k.member FROM (SELECT q.id FROM pg_catalog.unnest(${asked}) AS q(id)
                    UNION SELECT n.entity_id FROM core.identity_names n WHERE n.project_id = ${projectId} AND n.generation = f.generation AND n.key = ANY(${keys})) AS a(id)
                LEFT JOIN core.identity_roots r ON r.project_id = ${projectId} AND r.generation = f.generation AND r.entity_id = a.id
                CROSS JOIN LATERAL (SELECT COALESCE(r.root_id, a.id) AS member UNION ALL SELECT m.entity_id FROM core.identity_roots m
                    WHERE m.project_id = ${projectId} AND m.generation = f.generation AND m.root_id = COALESCE(r.root_id, a.id)) AS k
                WHERE k.member <> ALL (${asked})) AS w
            JOIN core.entity_identity e ON e.project_id = ${projectId} AND e.entity_id = w.member
            CROSS JOIN LATERAL pg_catalog.unnest(${tagsOfRow(sql`e.entity_type`, sql`e.entity_id`)}) AS n(tag)), '') END AS words
        FROM (SELECT ${generation} AS generation) AS f`);
}

/**
 * A partition's columns, in a branch that reads it as `l`: the rule's facts on the copy a first stage wrote beside the words and the vector,
 * and its version withheld, the tombstone, as the change of the profile that withholds it copies it (core.documents.withheld_at).
 */
const LEXICON_READ_COLUMNS: ReadFactColumns = {
    projectId: sql`l.project_id`,
    clusterId: sql`l.cluster_id`,
    ownerKind: sql`l.owner_kind`,
    ownerId: sql`l.owner_id`,
    spacePublication: sql`l.space_publication`,
    id: sql`l.document_id`,
    withheldAt: sql`l.withheld_at`,
    source: sql`l.source`,
};

const constant = (n: number) => sql.raw(String(n));

/** A passage's document, by its key. */
const ofTheDocument = and(eq(documents.projectId, passages.projectId), eq(documents.documentId, passages.documentId));

/** A Space's branch: its partition, named by the Space's key and never by a caller's text, and the rule for the read in that Space alone. */
function branchOf(search: PassageSearch, clusterId: string) {
    const { partition, index } = lexiconOfSpace(spaceKeyOf(search.scope.projectId, clusterId));
    const rule = readRuleConditions(LEXICON_READ_COLUMNS, search.reader, { projectId: search.scope.projectId, clusterIds: [clusterId] }, search.filters);
    return { table: sql`${sql.identifier('core')}.${sql.identifier(partition)}`, index, rule };
}

/**
 * One Space's lexical rows: its partition's BM25 scan in score order under the rule, the passages that hold a word of the query. A
 * question's own words are a constant the plan folds; with an expansion, words the statement computed once (`computed`), which each
 * place of the scan reads through an init plan, the ordered scan's key, and no row reads again.
 */
function lexicalBranch(search: PassageSearch, clusterId: string, words: SQL, computed: Subquery | null): SQL {
    const { table, index, rule } = branchOf(search, clusterId);
    const extensions = sql.raw(PGVECTOR_SCHEMA); // pg_textsearch lives beside pgvector (schema/emit.ts).
    const query = (of: SQL) => sql`${extensions}.to_bm25query(${of}, ${`core.${index}`}::pg_catalog.text)`;
    const score = sql`l.lexicon OPERATOR(${extensions}.<@>) ${computed === null ? query(words) : sql`(SELECT ${query(sql`w.words`)} FROM ${computed} AS w)`}`;
    return sql`(SELECT l.document_id, l.ordinal, ${score} AS s FROM ${table} AS l
        WHERE ${and(...rule, sql`${score} < 0`)}
        ORDER BY ${score} LIMIT ${constant(CHANNEL_K)})`;
}

/** A row of a Space's vector branch: the passage and its cosine distance to the question. */
const NEAR = { documentId: sql<string>`document_id`.as('document_id'), ordinal: sql<number>`ordinal`.as('ordinal'), d: sql<number>`d`.as('d') };

/**
 * One Space's vector rows: its partition's HNSW scan in distance order under the rule, and, only where the scan gave fewer than K, the
 * exact order -- the distance plus zero, which no index orders --; the rows of whichever ran, of this Space alone.
 */
function vectorBranch(db: Executor, search: PassageSearch, clusterId: string, at: number, question: SQL) {
    const { table, rule } = branchOf(search, clusterId);
    const pgvector = sql.raw(PGVECTOR_SCHEMA);
    const distance = sql`(l.embedding::${pgvector}.halfvec(${constant(EMBEDDING_DIMENSIONS)})) OPERATOR(${pgvector}.<=>) ${question}`;
    const where = and(...rule, sql`l.embedding IS NOT NULL`, sql`l.embedding_model = ${search.embeddingModel}`);
    const index = db.$with(`dense_index_${at}`, NEAR).as(sql`SELECT l.document_id, l.ordinal, ${distance} AS d FROM ${table} AS l
        WHERE ${where} ORDER BY d LIMIT ${constant(CHANNEL_K)}`);
    const exact = db.$with(`dense_exact_${at}`, NEAR).as(sql`SELECT l.document_id, l.ordinal, (${distance}) + 0 AS d FROM ${table} AS l
        WHERE (SELECT pg_catalog.count(*) FROM ${index}) < ${constant(CHANNEL_K)} AND ${where}
        ORDER BY d, l.document_id, l.ordinal LIMIT ${constant(CHANNEL_K)}`);
    const rows = sql`(SELECT document_id, ordinal, d FROM ${index} WHERE (SELECT pg_catalog.count(*) FROM ${index}) >= ${constant(CHANNEL_K)})
        UNION ALL (SELECT document_id, ordinal, d FROM ${exact})`;
    return { ctes: [index, exact], rows };
}

/** The two channels' common table expressions, each ranked from 1 with its own value: what the statement fuses and the lessons read. */
export function channels(db: Executor, search: PassageSearch) {
    checkNames([...ruleNames(search.reader, search.scope, search.filters), search.embeddingModel, search.question]);
    const spaces = [...new Set(search.scope.clusterIds)];
    const ranked = { documentId: sql<string>`document_id`.as('document_id'), ordinal: sql<number>`ordinal`.as('ordinal'), value: sql<number>`value`.as('value'), r: sql<number>`r`.as('r') };
    // The question's vector, bound once: each branch reads it from this expression, an init plan its HNSW scan orders by.
    const asked = db.$with('question', { v: sql`v`.as('v') }).as(sql`SELECT ${`[${search.vector.join(',')}]`}::${sql.raw(PGVECTOR_SCHEMA)}.halfvec(${constant(EMBEDDING_DIMENSIONS)}) AS v`);
    const vectors = spaces.map((clusterId, at) => vectorBranch(db, search, clusterId, at, sql`(SELECT q.v FROM ${asked} AS q)`));
    const near = vectors.length === 0
        ? sql`SELECT NULL::pg_catalog.text AS document_id, NULL::pg_catalog.int4 AS ordinal, NULL::pg_catalog.float8 AS d WHERE false`
        : sql.join(vectors.map((branch) => branch.rows), sql` UNION ALL `);
    // Each Space's K nearest, then the K nearest of them: a cosine distance is one measure in every Space.
    const dense = db.$with('dense', ranked).as(sql`SELECT document_id, ordinal, d AS value, pg_catalog.row_number() OVER (ORDER BY d, document_id, ordinal) AS r
        FROM (SELECT document_id, ordinal, d FROM (${near}) AS u ORDER BY d, document_id, ordinal LIMIT ${constant(CHANNEL_K)}) AS x`);
    const vectorCtes = vectors.length === 0 ? [] : [asked, ...vectors.flatMap((branch) => branch.ctes)];
    // Each Space's K best, then the K best of them; each written word of the question one lexeme, the first place it is written, and
    // where it names an identity and a generation may hold classes, the words they add after its own, read once; a read that reads
    // nothing (readsNothing) expands nothing, its rule folded to false before any guard is read.
    const ids = identitiesOf(search.question);
    const expanded = (ids.length === 0 && (search.nameKeys ?? []).length === 0) || search.generation === 0 || readsNothing(search.reader, search.scope) ? null : expansionOf(db, search, ids);
    const words = sql`core.lexical_query(${lexicalText(askedUnderTypes(search.question))}::pg_catalog.text${expanded === null ? sql`` : sql` || (SELECT x.words FROM ${expanded} AS x)`})`;
    const computed = expanded === null ? null : db.$with('lexical_words', { words: sql<string>`words`.as('words') }).as(sql`SELECT ${words} AS words`);
    const branches = spaces.length === 0
        ? sql`(SELECT NULL::pg_catalog.text AS document_id, NULL::pg_catalog.int4 AS ordinal, NULL::pg_catalog.float8 AS s WHERE false)`
        : sql.join(spaces.map((clusterId) => lexicalBranch(search, clusterId, words, computed)), sql` UNION ALL `);
    const lexical = db.$with('lexical', ranked).as(sql`SELECT document_id, ordinal, s AS value, pg_catalog.row_number() OVER (ORDER BY s, document_id, ordinal) AS r
        FROM (SELECT document_id, ordinal, s FROM (${branches}) AS u ORDER BY s, document_id, ordinal LIMIT ${constant(CHANNEL_K)}) AS x`);
    // The expansion read once where the statement starts, whatever its scans read: a one-time filter of its top, GB013 where it is gone.
    const held = expanded === null ? [] : [sql`(SELECT x.words IS NOT NULL FROM ${expanded} AS x)`];
    return { vectorCtes, expansionCtes: expanded === null || computed === null ? [] : [expanded, computed], held, dense, lexical, ofTheDocument };
}

/** The fusion's candidates' columns, named apart from the passages' and the documents', which the join beside them holds: an address and a score. */
const fusedColumns = () => ({
    documentId: sql<string>`fused_document_id`.as('fused_document_id'), ordinal: sql<number>`fused_ordinal`.as('fused_ordinal'), score: sql<number>`fused_score`.as('fused_score'),
});

/**
 * A row a fold kept as one writer's equal texts hold it, besides its own: each other passage of them, its address, its day, its read facts and the
 * client's id of its document, which says the memory it is.
 */
export type AlsoSaid = {
    readonly projectId: string; readonly clusterId: string; readonly documentId: string; readonly ownerKind: string; readonly ownerId: string;
    readonly spacePublication: unknown; readonly ordinal: number; readonly version: number; readonly day: string | null; readonly dayStated: boolean | null;
    readonly sourceDoc: string; readonly write?: string | null;
};

/** The places' columns: a row's address and score, what its fold kept beside it, and what its displacement reads of its document. */
const keptColumns = () => ({
    documentId: sql<string>`kept_document_id`.as('kept_document_id'), ordinal: sql<number>`kept_ordinal`.as('kept_ordinal'), score: sql<number>`kept_score`.as('kept_score'),
    alsoSaid: sql<AlsoSaid[]>`also_said`.as('also_said'),
});

/**
 * Where a statement's rows come from: its expressions, the one that names the rows -- the places --, the passage each names, joined to its
 * document by key, and the guard its top reads once; the order they are answered in; each row's displacement (storeReads.ts, displacementsOf).
 */
type RowsSource = {
    readonly ctes: readonly WithSubquery[];
    readonly kept: WithSubqueryWithSelection<ReturnType<typeof keptColumns>, string>;
    readonly passageOf: SQL | undefined;
    readonly ofTheDocument: SQL | undefined;
    readonly held: SQL | undefined;
    readonly order: readonly SQL[];
    readonly besides: SQL<Held | null>;
};

/**
 * The channels, every candidate they fuse to by reciprocal rank -- each channel's K at most --, joined to its passage and its document under
 * the rule, and the ANSWER_K places: one writer's equal texts one row, its latest stated, at the best score among them, the others beside it
 * (`also_said`); different writers' never one. Two texts equal but for the type of a name's tag are equal where the latest writes each name as the
 * registry holds it: else who may be shown the name by the other's tag alone would not be shown it, and each stays a row. The expressions every form of the statement reads first.
 */
function fusedOf(db: Executor, search: PassageSearch, asked: { readonly moved?: boolean; readonly sourced?: boolean } = {}): RowsSource {
    const { vectorCtes, expansionCtes, held, dense, lexical, ofTheDocument } = channels(db, search);
    const projectId = search.scope.projectId;
    const fused = db.$with('fused', fusedColumns()).as(sql`SELECT document_id AS fused_document_id, ordinal AS fused_ordinal, pg_catalog.sum(1.0 / (${constant(RRF_K)} + r))::pg_catalog.float8 AS fused_score
            FROM (SELECT document_id, ordinal, r FROM ${dense} UNION ALL SELECT document_id, ordinal, r FROM ${lexical}) AS u GROUP BY document_id, ordinal`);
    // Who wrote a passage, and its text with a name's tag in one writing; and whether another of theirs differs by such a tag alone, and the latest of them.
    const sameWriting = sql`${documents.ownerKind}, ${documents.ownerId}, ${documents.speaker}, ${documents.host}, ${inOneWriting(passages.text)}`;
    const latest = sql`${documents.statedDay} DESC NULLS LAST, ${documents.versionAt} DESC NULLS LAST, ${documents.versionTicket} DESC NULLS LAST, ${documents.documentId}, ${passages.ordinal}`;
    const found = db.select({
        documentId: sql<string>`${documents.documentId}`.as('candidate_document_id'),
        ordinal: sql<number>`${passages.ordinal}`.as('candidate_ordinal'),
        version: sql<number>`${passages.version}`.as('candidate_version'),
        ownerKind: sql<string>`${documents.ownerKind}`.as('candidate_owner_kind'),
        ownerId: sql<string>`${documents.ownerId}`.as('candidate_owner_id'),
        clusterId: sql<string>`${documents.clusterId}`.as('candidate_cluster_id'),
        writerKey: sql<string | null>`${documents.writerKey}`.as('candidate_writer_key'),
        speaker: sql<string | null>`${documents.speaker}`.as('candidate_speaker'),
        host: sql<string | null>`${documents.host}`.as('candidate_host'),
        score: sql<number>`${fused.score}`.as('candidate_score'),
        text: sql<string>`${passages.text}`.as('candidate_text'),
        age: sql<number>`pg_catalog.row_number() OVER (ORDER BY ${latest})`.as('candidate_age'),
        latest: sql<string | null>`(CASE WHEN pg_catalog.min(${passages.text}) OVER (PARTITION BY ${sameWriting}) <> pg_catalog.max(${passages.text}) OVER (PARTITION BY ${sameWriting})
            THEN pg_catalog.first_value(${passages.text}) OVER (PARTITION BY ${sameWriting} ORDER BY ${latest}) END)`.as('candidate_latest'),
        also: sql<AlsoSaid>`pg_catalog.jsonb_build_object('projectId', ${documents.projectId}, 'clusterId', ${documents.clusterId}, 'documentId', ${documents.documentId},
            'ownerKind', ${documents.ownerKind}, 'ownerId', ${documents.ownerId}, 'spacePublication', ${documents.spacePublication}, 'ordinal', ${passages.ordinal},
            'version', ${passages.version}, 'day', ${documents.statedDay}, 'dayStated', ${documents.dayStated}, 'sourceDoc', ${documents.sourceDoc}, 'write', ${passages.tier3Ns})`.as('candidate_also'),
    }).from(fused)
        .innerJoin(passages, and(eq(passages.projectId, projectId), eq(passages.documentId, fused.documentId), eq(passages.ordinal, fused.ordinal)))
        .innerJoin(documents, ofTheDocument)
        .where(and(...readRuleConditions(DOCUMENT_READ_COLUMNS, search.reader, search.scope, search.filters))).as('found');
    const sameWords = sql`${found.ownerKind}, ${found.ownerId}, ${found.speaker}, ${found.host},
        CASE WHEN ${found.latest} IS NOT NULL AND NOT (${asRegistered(projectId, found.latest)}) THEN ${found.text} ELSE ${inOneWriting(found.text)} END`;
    const candidates = db.$with('candidates').as(db.select({
        ...fieldsOf(found, ['documentId', 'ordinal', 'version', 'ownerKind', 'ownerId', 'clusterId', 'writerKey', 'speaker', 'also'] as const),
        best: sql<number>`pg_catalog.max(${found.score}) OVER (PARTITION BY ${sameWords})`.as('candidate_best'),
        fold: sql<number>`pg_catalog.dense_rank() OVER (ORDER BY ${sameWords})`.as('candidate_fold'),
        copy: sql<number>`pg_catalog.row_number() OVER (PARTITION BY ${sameWords} ORDER BY ${found.age})`.as('candidate_copy'),
    }).from(found));
    const kept = db.$with('kept', keptColumns()).as(sql`SELECT c.candidate_document_id AS kept_document_id, c.candidate_ordinal AS kept_ordinal, c.candidate_best AS kept_score,
            COALESCE((SELECT pg_catalog.jsonb_agg(o.candidate_also ORDER BY o.candidate_copy) FROM ${candidates} AS o
                WHERE o.candidate_fold = c.candidate_fold AND o.candidate_copy > 1), '[]'::pg_catalog.jsonb) AS also_said,
            c.candidate_version AS kept_version, c.candidate_owner_kind AS kept_owner_kind, c.candidate_owner_id AS kept_owner_id,
            c.candidate_cluster_id AS kept_cluster_id, c.candidate_writer_key AS kept_writer_key, c.candidate_speaker AS kept_speaker
        FROM ${candidates} AS c WHERE c.candidate_copy = 1
        ORDER BY c.candidate_best DESC, c.candidate_document_id, c.candidate_ordinal LIMIT ${constant(ANSWER_K)}`);
    const passageOf = and(eq(passages.projectId, projectId), eq(passages.documentId, kept.documentId), eq(passages.ordinal, kept.ordinal));
    const rows = sql`(SELECT k.kept_document_id AS document_id, k.kept_ordinal AS ordinal, k.kept_version AS version, k.kept_owner_kind AS owner_kind,
        k.kept_owner_id AS owner_id, k.kept_cluster_id AS cluster_id, k.kept_writer_key AS writer_key, k.kept_speaker AS speaker FROM ${kept} AS k)`;
    // A read that reads nothing finds no row to displace: none read, no class formed (readRule.ts, readsNothing).
    const besides = readsNothing(search.reader, search.scope) ? sql<Held | null>`NULL::pg_catalog.jsonb`
        : sql<Held | null>`((${displacementsOf(db, search, rows, asked)}) -> (${kept.documentId} || ' ' || ${kept.ordinal}))`;
    return {
        ctes: [...vectorCtes, ...expansionCtes, dense, lexical, fused, candidates, kept], kept, passageOf, ofTheDocument, held: and(...held),
        order: [desc(kept.score), asc(kept.documentId), asc(kept.ordinal)], besides,
    };
}

/**
 * The rows a turn's reply showed, a column of its first statement: each passage at the version shown, by the addresses its row keeps
 * (conversationTurns.ts, ShownRow), with what a row carries and its place in its day among them, the passages its fold kept and each link of
 * what displaced it at its version shown, what stood beside the last gone with it. Read before the gate decides, under no rule (allowedFound).
 */
export function shownRowsColumn(db: Executor, projectId: SQLWrapper, shown: SQL) {
    const copy = db.select({ found: sql`pg_catalog.jsonb_build_object('projectId', ${documents.projectId}, 'clusterId', ${documents.clusterId},
        'documentId', ${documents.documentId}, 'ownerKind', ${documents.ownerKind}, 'ownerId', ${documents.ownerId}, 'spacePublication', ${documents.spacePublication},
        'ordinal', ${passages.ordinal}, 'version', ${passages.version}, 'day', ${documents.statedDay}, 'dayStated', ${documents.dayStated},
        'sourceDoc', ${documents.sourceDoc})`.as('copy') })
        .from(passages).innerJoin(documents, ofTheDocument)
        .where(and(sql`${passages.projectId} = ${projectId}`, sql`${passages.documentId} = a.value ->> 0`, sql`${passages.ordinal} = (a.value ->> 1)::pg_catalog.int4`,
            sql`${passages.version} = (a.value ->> 2)::pg_catalog.int4`));
    // A link of what displaced a row, by the address its row keeps, [document, version, place, day, record]: its passage and document at that
    // version, and the read facts of the record that closed the link before it, none where that record went.
    const record = recordShownAgain(db, projectId, sql`l.value -> 4 ->> 0`, sql`l.value -> 4 ->> 1`);
    const link = db.select({ found: sql`pg_catalog.jsonb_build_object('by', ${documents.documentId}, 'sourceDoc', ${documents.sourceDoc}, 'version', ${documents.version},
        'day', l.value -> 3, 'record', CASE WHEN pg_catalog.jsonb_typeof(l.value -> 4) = 'array' THEN l.value -> 4 END, 'recordFacts', (${record}),
        'projectId', ${documents.projectId}, 'clusterId', ${documents.clusterId}, 'ownerKind', ${documents.ownerKind},
        'ownerId', ${documents.ownerId}, 'spacePublication', ${documents.spacePublication}, 'speaker', ${documents.speaker}, 'host', ${documents.host},
        'now', ${passages.text}, 'nowOrdinal', ${passages.ordinal}, 'nowNs', ${passages.tier3Ns}, 'nowEntries', NULL, 'nowClear', false)`.as('link') })
        .from(passages).innerJoin(documents, ofTheDocument)
        .where(and(sql`${passages.projectId} = ${projectId}`, sql`${passages.documentId} = l.value ->> 0`, sql`${passages.version} = (l.value ->> 1)::pg_catalog.int4`,
            sql`${passages.ordinal} = (l.value ->> 2)::pg_catalog.int4`));
    // Its chain as its row keeps it, the links before the last, then the last.
    const chain = sql`CASE WHEN pg_catalog.jsonb_typeof(s.value -> 5) = 'array' THEN (s.value -> 5 -> 5) || pg_catalog.jsonb_build_array(s.value -> 5) END`;
    // Its last link found, with every link found and how many the row kept: a link not found at its version leaves the chain short.
    const displacing = sql`(SELECT CASE WHEN ${chain} IS NOT NULL THEN COALESCE(k.links -> -1, '{}'::pg_catalog.jsonb)
            || pg_catalog.jsonb_build_object('links', COALESCE(k.links, '[]'::pg_catalog.jsonb), 'kept', pg_catalog.jsonb_array_length(${chain})) END
        FROM (SELECT pg_catalog.jsonb_agg(f.link ORDER BY l.n) AS links FROM pg_catalog.jsonb_array_elements(${chain}) WITH ORDINALITY AS l (value, n)
            CROSS JOIN LATERAL (${link}) AS f) AS k)`;
    const found = db.select({
        place: sql<number>`s.place`.as('place'),
        found: sql`pg_catalog.jsonb_build_object('projectId', ${documents.projectId}, 'clusterId', ${documents.clusterId}, 'documentId', ${documents.documentId},
            'ownerKind', ${documents.ownerKind}, 'ownerId', ${documents.ownerId}, 'spacePublication', ${documents.spacePublication}, 'version', ${passages.version},
            'ordinal', ${passages.ordinal}, 'page', ${passages.page}, 'text', ${passages.text}, 'isTable', ${passages.isTable}, 'score', s.value -> 3, 'brief', ${documents.brief},
            'documentPeriod', ${documents.documentPeriod}, 'documentPeriodLabel', ${documents.documentPeriodLabel}, 'versionAt', ${instantOf(documents.versionAt)},
            'speaker', ${documents.speaker}, 'source', ${documents.source}, 'host', ${documents.host}, 'dayOrder', ${dayOrderOver(documents.versionAt, documents.versionTicket)},
            'day', ${documents.statedDay}, 'dayStated', ${documents.dayStated},
            'alsoSaid', COALESCE((SELECT pg_catalog.jsonb_agg(c.copy ORDER BY a.n) FROM pg_catalog.jsonb_array_elements(COALESCE(s.value -> 4, '[]'::pg_catalog.jsonb))
                WITH ORDINALITY AS a (value, n) CROSS JOIN LATERAL (${copy}) AS c), '[]'::pg_catalog.jsonb),
            'displaced', ${displacing}, 'beside', ${besideShownAgain(db, projectId, sql`COALESCE(s.value -> 6, '[]'::pg_catalog.jsonb)`)},
            'textNs', ${passages.tier3Ns}, 'briefNs', ${documents.briefNs})`.as('found'),
    }).from(sql`pg_catalog.jsonb_array_elements(${shown}) WITH ORDINALITY AS s (value, place)`)
        .innerJoin(passages, and(sql`${passages.projectId} = ${projectId}`, sql`${passages.documentId} = s.value ->> 0`, sql`${passages.ordinal} = (s.value ->> 1)::pg_catalog.int4`,
            sql`${passages.version} = (s.value ->> 2)::pg_catalog.int4`))
        .innerJoin(documents, ofTheDocument)
        .as('shown_found');
    return sql<ShownFound[]>`(SELECT coalesce(pg_catalog.jsonb_agg(${found.found} ORDER BY ${found.place}), '[]'::pg_catalog.jsonb) FROM ${found})`;
}

/** A link of what displaced a turn's row, as its first statement reads it again: the record that closed the link before it with its read facts, none where it went. */
export type ShownLink = DisplacementLink & {
    readonly recordFacts: { readonly projectId: string; readonly clusterId: string; readonly memoryId: string; readonly ownerKind: string; readonly ownerId: string;
        readonly deletedAt: string | null; readonly deletionClaim: string | null; readonly spacePublication: unknown } | null;
};

/** A row a turn's reply showed, as its first statement reads it again (shownRowsColumn): a row found in clear's columns, before the kernel decides it. */
export type ShownFound = Omit<FoundInClear, 'mine' | 'clear' | 'alsoSaid' | 'displaced' | 'beside' | 'moved'> & { readonly alsoSaid: readonly AlsoSaid[];
    readonly displaced: (Partial<ShownLink> & { readonly links: readonly ShownLink[]; readonly kept: number }) | null; readonly beside: readonly Beside[] };

/** Whether the kernel allows a link of what displaced a turn's row: its document, and the record that closed the link before it where one did. */
const linkAllowed = (read: StoreRead) => (link: ShownLink): boolean => link.record === null || (link.recordFacts !== null
    && allowedRows([link.recordFacts], (r) => memoryReadFacts({ ...r, deletedAt: r.deletedAt === null ? null : new Date(r.deletedAt) }), read).length === 1);

/**
 * The rows a turn's reply showed, read again by their keys before the gate decided its read, decided by the kernel now: those it allows with
 * every link of what displaced them found at its version and allowed -- a chain cut anywhere proving nothing the row could be shown by --, each
 * with the passages its fold kept that it allows still and what stands beside it that it allows still.
 */
export function allowedFound(rows: readonly ShownFound[], read: StoreRead) {
    return allowedRows(rows, documentReadFacts, read).flatMap((row) => {
        const links = row.displaced === null ? []
            : allowedRows(row.displaced.links, displacingFacts, read).filter(linkAllowed(read)).map(({ recordFacts: _, ...link }) => link);
        if (row.displaced !== null && links.length !== row.displaced.kept) return [];
        return [{ ...row, alsoSaid: allowedRows(row.alsoSaid, documentReadFacts, read), displaced: links.length === 0 ? null : { ...links.at(-1)!, links },
            beside: allowedRows(row.beside, besideFacts, read), moved: [] }];
    });
}

/** The search's one statement, unrun: the channels fused, the first ANSWER_K passages joined to their documents under the rule. */
export function searchStatement(db: Executor, search: PassageSearch) {
    return rowsStatement(db, fusedOf(db, search, { moved: search.forModel === true }));
}

/**
 * A place's passage and its document, read by their keys for the place `kept` names, laterally -- its one row a fence the planner keeps --:
 * one lookup a place, whatever it estimates of the places; its columns as a row carries them, its receipt and ticket, and `extra`.
 */
function placeOf<E extends Record<string, SQL.Aliased | AnyPgColumn>>(db: Executor, passageOf: SQL | undefined, ofTheDocument: SQL | undefined, extra: E) {
    return db.select({
        ...documentFacts,
        spacePublication: jsonbAsStored(documents.spacePublication).as('space_publication'),
        version: passages.version,
        ordinal: passages.ordinal,
        page: passages.page,
        text: passages.text,
        isTable: passages.isTable,
        brief: jsonbAsStored(documents.brief).as('brief'),
        documentPeriod: documents.documentPeriod,
        documentPeriodLabel: documents.documentPeriodLabel,
        ...documentWritten,
        receivedAt: sql<string | null>`${documents.versionAt}`.as('received_at'),
        versionTicket: documents.versionTicket,
        day: documents.statedDay,
        dayStated: documents.dayStated,
        textNs: passages.tier3Ns,
        briefNs: documents.briefNs,
        ...extra,
    }).from(passages).innerJoin(documents, ofTheDocument).where(passageOf).limit(1).as('place');
}

/** A row's columns, of its place and of what the statement read beside it: its score, its day's place, its text's write and its brief's, the fold's and the displacement's. */
function rowColumns(place: ReturnType<typeof placeOf<Record<never, never>>>, { kept, besides }: Pick<RowsSource, 'kept' | 'besides'>) {
    return {
        projectId: place.projectId, clusterId: place.clusterId, documentId: place.documentId, ownerKind: place.ownerKind, ownerId: place.ownerId,
        spacePublication: place.spacePublication, version: place.version, ordinal: place.ordinal, page: place.page, text: place.text, isTable: place.isTable,
        score: kept.score, brief: place.brief, documentPeriod: place.documentPeriod, documentPeriodLabel: place.documentPeriodLabel, versionAt: place.versionAt,
        speaker: place.speaker, source: place.source, host: place.host, dayOrder: dayOrderOver(place.receivedAt, place.versionTicket), day: place.day,
        dayStated: place.dayStated, textNs: place.textNs, briefNs: place.briefNs, alsoSaid: kept.alsoSaid, besides,
    };
}

/** The statement of a source's rows, unrun: each place's passage and document, in the source's order. */
function rowsStatement(db: Executor, source: RowsSource) {
    const place = placeOf(db, source.passageOf, source.ofTheDocument, {});
    return db.with(...source.ctes).select(rowColumns(place, source)).from(source.kept).innerJoinLateral(place, sql`true`).where(source.held).orderBy(...source.order);
}

/** A link of what displaces a row: its document, as the kernel reads it. */
const displacingFacts = (link: DisplacementLink) => documentReadFacts({ ...link, documentId: link.by });
/** What stands beside a row, as the kernel reads it: its record's facts, else its document's. */
const besideFacts = (beside: Beside) => documentReadFacts({ ...beside, documentId: beside.record ?? beside.by });

/** What a row's statement read beside it, split: what displaces it, what stands beside its statement, and what of its records no longer holds. */
const splitOf = <T extends { readonly besides: Held | null }>({ besides, ...row }: T) => ({ ...row, displaced: besides?.displaced ?? null, beside: besides?.beside ?? [],
    moved: besides?.moved ?? [] });

/**
 * The rows a search's statement returned, each decided again by the kernel, and with it what the statement read beside it under the rule:
 * the passages its fold kept beside it, its displacing document, what stands beside its statement and what holds now in the place of what of
 * its records no longer does, each of which the kernel must allow too, each marked as its reader's own.
 */
function decidedRows<T extends Parameters<typeof documentReadFacts>[0] & { readonly alsoSaid: readonly AlsoSaid[]; readonly besides: Held | null }>(
    rows: readonly T[], read: StoreRead) {
    return readableRows(rows.map(splitOf), documentReadFacts, read).map((row) => ({
        ...row, alsoSaid: readableRows(row.alsoSaid, documentReadFacts, read), displaced: decidedDisplacement(row.displaced, read),
        beside: readableRows(row.beside, besideFacts, read), moved: decidedMoved(row.moved, read),
    }));
}
/** What displaces a row, each link of its chain decided again by the kernel: the last, with them all. */
function decidedDisplacement(displaced: Displacement | null, read: StoreRead) {
    if (displaced === null) return null;
    const links = readableRows(displaced.links, displacingFacts, read);
    return { ...links.at(-1)!, links };
}

/** A source's rows, each with its document's brief: the statement's rows, each decided again by the kernel. */
async function rowsRead(db: Executor, source: () => RowsSource, read: StoreRead) {
    let rows: Awaited<ReturnType<typeof rowsStatement>>;
    try {
        rows = await rowsStatement(db, source());
    } catch (error) {
        // A name the read binds wrong is its caller's defect, raised before any statement; anything else is the statement's, by its code.
        throw error instanceof InvalidCandidateQuery ? error : new PassageSearchFailure(failureCode(error));
    }
    return decidedRows(rows, read);
}

/** The search's passages, best first, each with its document's brief: the statement's rows, each decided again by the kernel. */
export async function searchPassages(db: Executor, search: PassageSearch) {
    return rowsRead(db, () => fusedOf(db, search, { moved: search.forModel === true }), search);
}

/**
 * The search's one statement for a request to be answered, unrun: its rows as the masked form finds them, each with its source as an answer's
 * masking reads it (answer/source.ts), its page's unit's entries and write's namespace, its brief's entries, namespace and sources; on the
 * first row, the writes those name (a brief's, those its document's pages write), their dictionaries in the read's Spaces and their Spaces' wraps,
 * and the classes of the identities its model is shown, in the rows or `beside` them, which a row of nothing else answers where none is found.
 * A model reads its rows: each says what of its records no longer holds, the passages that state what does among its source.
 */
export function searchAnsweringStatement(db: Executor, search: PassageSearch, beside: readonly string[] = []) {
    const source = fusedOf(db, search, { moved: true, sourced: true });
    const place = placeOf(db, source.passageOf, source.ofTheDocument, {
        entries: sql<string[] | null>`(${pageUnitEntries(db)})`.as('entries'),
        briefEntries: sql<string[] | null>`(${briefUnitEntries(db)})`.as('brief_entries'),
        briefSources: sql<string[] | null>`(${briefSourcesOf(db)})`.as('brief_sources'),
        sourceDoc: documents.sourceDoc,
    });
    const found = db.$with('found').as(db.select({
        ...rowColumns(place, source),
        score: sql<number>`${source.kept.score}`.as('score'),
        dayOrder: dayOrderOver(place.receivedAt, place.versionTicket).as('day_order'),
        alsoSaid: sql<AlsoSaid[]>`${source.kept.alsoSaid}`.as('also_said'),
        besides: source.besides.as('besides'),
        textNs: sql<string | null>`${place.textNs}`.as('text_ns'), entries: place.entries, briefNs: sql<string | null>`${place.briefNs}`.as('brief_ns'),
        briefEntries: place.briefEntries, briefSources: place.briefSources, sourceDoc: sql<string>`${place.sourceDoc}`.as('source_doc'),
        place: sql<number>`pg_catalog.row_number() OVER (ORDER BY ${sql.join([...source.order], sql`, `)})`.as('place'),
    }).from(source.kept).innerJoinLateral(place, sql`true`).where(source.held));
    const ctes = source.ctes;
    // A brief's source is named where a page of its own document writes it, as a later read names it (storeReads.ts, readSearchSource).
    const ownPage = db.select({ one: sql`1` }).from(passages)
        .where(and(eq(passages.projectId, sql`f.project_id`), eq(passages.documentId, sql`f.document_id`), eq(passages.tier3Ns, sql`s.ns`)));
    const named = sql`SELECT f.text_ns FROM ${found} f WHERE f.text_ns IS NOT NULL
        UNION SELECT f.brief_ns FROM ${found} f WHERE f.brief_ns IS NOT NULL
        UNION SELECT f.besides -> 'displaced' ->> 'nowNs' FROM ${found} f WHERE f.besides -> 'displaced' ->> 'nowNs' IS NOT NULL
        UNION SELECT p ->> 'ns' FROM ${found} f CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(f.besides -> 'movedIn') AS p WHERE p ->> 'ns' IS NOT NULL
        UNION SELECT s.ns FROM ${found} f CROSS JOIN LATERAL pg_catalog.unnest(f.brief_sources) AS s(ns) WHERE EXISTS (${ownPage})`;
    const { dictionaries, joined } = dictionariesOf(db, search, (ns) => sql`${ns} IN (${named})`);
    const writes = sql<NamedWriteRow[] | null>`(SELECT pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('ns', ${dictionaries.ns}, 'memoryId', ${joined.memoryId}, 'space', ${joined.space},
        'pieces', ${joined.pieces}, 'wraps', ${joined.wraps}) ORDER BY ${dictionaries.ns}, ${joined.memoryId}, ${joined.space}) FROM ${dictionaries})`;
    return db.with(...ctes, found, dictionaries).select({
        ...Object.fromEntries(FOUND_ANSWERING.map((key) => [key, found[key]])) as Pick<typeof found, (typeof FOUND_ANSWERING)[number]>,
        writes: sql<NamedWriteRow[] | null>`CASE WHEN ${found.place} = 1 THEN ${writes} END`,
        classes: search.generation === 0 ? sql<null>`NULL::pg_catalog.jsonb`
            : sql<Record<string, string> | null>`CASE WHEN COALESCE(${found.place}, 1) = 1 THEN ${classesShown(found, search, beside)} END`,
    }).from(sql`(SELECT 1) AS one`).leftJoin(found, sql`true`).orderBy(asc(found.place));
}

/** The id of each identity whose tag the rows found write, `f`, in their texts, their briefs and what stands beside them, once a tag. */
const writtenBy = (found: SQLWrapper) => sql`SELECT pg_catalog.substr(t.m[1], pg_catalog.length(t.m[1]) - 16, 16) FROM ${found} f
            CROSS JOIN LATERAL pg_catalog.regexp_matches(pg_catalog.concat_ws(' ', f.text, f.brief, f.besides), ${sql.raw(`'(${IDENTITY_TAG_ANYWHERE})'`)}, 'g') AS t(m)`;

/**
 * The root of each identity that is not its own in the search's generation, by its id, of those whose tags the rows found or the question
 * show and those of `beside`: each by a probe of identity_roots' key, for a join would read the generation's.
 */
const classesShown = (found: SQLWrapper, search: PassageSearch, beside: readonly string[]) => sql`(SELECT pg_catalog.jsonb_object_agg(c.id, c.root) FROM (
    SELECT i.id, (SELECT r.root_id FROM core.identity_roots r WHERE r.project_id = ${search.scope.projectId}::pg_catalog.text
        AND r.generation = ${search.generation}::pg_catalog.int8 AND r.entity_id = i.id) AS root
    FROM (${writtenBy(found)}
        UNION SELECT b.id FROM pg_catalog.unnest(${sql.param([...identitiesOf(search.question), ...beside])}::pg_catalog.text[]) AS b(id)) AS i(id)) AS c WHERE c.root IS NOT NULL)`;

/** The same of `ids`, the identities that an agent's step shows and no statement of its request asked of yet (answer/serve.ts): one statement, by that key. */
export async function readClasses(db: Executor, { scope, generation }: Pick<PassageSearch, 'scope' | 'generation'>, ids: readonly string[]): Promise<ReadonlyMap<string, string>> {
    const rows = await db.select({ id: identityRoots.entityId, root: identityRoots.rootId }).from(identityRoots)
        .where(and(eq(identityRoots.projectId, scope.projectId), eq(identityRoots.generation, generation), anyOf(identityRoots.entityId, ids)));
    return new Map(rows.map(({ id, root }) => [id, root]));
}

/** The columns of a row found for a request to be answered: a row's, and its source's. */
const FOUND_ANSWERING = ['projectId', 'clusterId', 'documentId', 'ownerKind', 'ownerId', 'spacePublication', 'version', 'ordinal', 'page', 'text', 'isTable', 'score', 'brief',
    'documentPeriod', 'documentPeriodLabel', 'versionAt', 'speaker', 'source', 'host', 'dayOrder', 'day', 'dayStated', 'alsoSaid', 'besides', 'textNs', 'entries', 'briefNs',
    'briefEntries', 'briefSources', 'sourceDoc'] as const;

/** A row found for a request to be answered, as searchAnsweringStatement answers it where one is. */
type FoundAnswering = Awaited<ReturnType<typeof rowsStatement>>[number] & Pick<Awaited<ReturnType<typeof searchAnsweringStatement>>[number], 'entries' | 'briefEntries' | 'briefSources' | 'writes' | 'classes'>
    & { readonly sourceDoc: string };

/**
 * What an answer's masking reads of the rows found as its source: each row's and its brief's units' entries and namespaces, whether its
 * reader reads it in clear, and the writes they name.
 */
export type FoundSource = NamedWrites & {
    readonly passages: ReadonlyArray<{
        readonly documentId: string; readonly ordinal: number; readonly text: string; readonly namespace: string | null; readonly entries: readonly string[]; readonly clear: boolean;
    }>;
    readonly briefs: ReadonlyArray<{
        readonly documentId: string; readonly brief: unknown; readonly namespace: string | null; readonly named: readonly string[]; readonly entries: readonly string[];
        readonly clear: boolean;
    }>;
};

/**
 * The search's passages for a request to be answered, best first, each decided again by the kernel, and their source (searchAnsweringStatement);
 * the memory each document they show is, by its id, where it is one (`mem_` and its id, documents_source_doc_chk): a row's, each copy its
 * fold kept, the one that displaces it, those of what stands beside it and those of what holds now in the place of what of it no longer does;
 * and the classes, in the search's generation, of the identities whose tags the rows or the question show, and of those shown `beside` them.
 */
export async function searchPassagesAnswering(db: Executor, search: PassageSearch, beside: readonly string[] = []): Promise<{
    readonly rows: Awaited<ReturnType<typeof searchPassages>>; readonly memories: ReadonlyMap<string, string>; readonly source: FoundSource; readonly classes: ReadonlyMap<string, string>;
}> {
    let read: Awaited<ReturnType<typeof searchAnsweringStatement>>;
    try {
        read = await searchAnsweringStatement(db, search, beside);
    } catch (error) {
        throw error instanceof InvalidCandidateQuery ? error : new PassageSearchFailure(failureCode(error));
    }
    const readable = decidedRows(read.filter((row) => row.documentId !== null) as FoundAnswering[], search);
    const briefs = new Map<string, FoundSource['briefs'][number]>();
    for (const row of readable) {
        if (row.brief !== null && !briefs.has(row.documentId)) {
            briefs.set(row.documentId, {
                documentId: row.documentId, brief: row.brief, namespace: row.briefNs, named: row.briefSources ?? [], entries: row.briefEntries ?? [], clear: inClearFor(row, search),
            });
        }
    }
    const rows = readable.map(({ entries: _e, briefEntries: _be, briefSources: _bs, writes: _w, classes: _c, sourceDoc: _d, ...row }) => row);
    // The rows' passages, then each displacing passage the model is shown beside its row, then each that states what holds now, each once.
    const passagesOf = new Map<string, FoundSource['passages'][number]>();
    for (const row of readable) {
        passagesOf.set(`${row.documentId} ${row.ordinal}`, { documentId: row.documentId, ordinal: row.ordinal, text: row.text, namespace: row.textNs, entries: row.entries ?? [],
            clear: inClearFor(row, search) });
    }
    for (const { displaced: d } of readable) {
        if (d !== null && !passagesOf.has(`${d.by} ${d.nowOrdinal}`)) {
            passagesOf.set(`${d.by} ${d.nowOrdinal}`, { documentId: d.by, ordinal: d.nowOrdinal, text: d.now, namespace: d.nowNs, entries: d.nowEntries ?? [], clear: inClearFor(d, search) });
        }
    }
    for (const p of readableRows(read.flatMap((row) => row.besides?.movedIn ?? []), (one: MovedIn) => documentReadFacts({ ...one, documentId: one.by }), search)) {
        if (!passagesOf.has(`${p.by} ${p.ordinal}`)) {
            passagesOf.set(`${p.by} ${p.ordinal}`, { documentId: p.by, ordinal: p.ordinal, text: p.text, namespace: p.ns, entries: p.entries ?? [], clear: inClearFor(p, search) });
        }
    }
    const memories = new Map<string, string>();
    const memoryOf = (documentId: string, sourceDoc: string | null) => { if (sourceDoc?.startsWith('mem_') === true) memories.set(documentId, sourceDoc.slice('mem_'.length)); };
    for (const row of readable) {
        memoryOf(row.documentId, row.sourceDoc);
        for (const copy of row.alsoSaid) memoryOf(copy.documentId, copy.sourceDoc);
        if (row.displaced !== null) memoryOf(row.displaced.by, row.displaced.sourceDoc);
        for (const b of row.beside) memoryOf(b.by, b.sourceDoc);
        for (const { now } of row.moved) for (const n of now) memoryOf(n.by, n.sourceDoc);
    }
    return {
        rows,
        memories,
        classes: new Map(Object.entries(read[0]!.classes ?? {})),
        source: {
            passages: [...passagesOf.values()],
            briefs: [...briefs.values()],
            ...namedWritesOf(read[0]!.writes ?? []),
        },
    };
}

/** A search for rows served in clear: whom to and what its audit line names, and its rows' bound, the request's own. */
export type SearchInClear = ClearRead & { readonly limit: number };

/** The columns of a row found, as the rows' expression holds them and the statement answers them. */
const FOUND_ROW = ['projectId', 'clusterId', 'documentId', 'ownerKind', 'ownerId', 'spacePublication', 'version', 'ordinal', 'page', 'text', 'isTable', 'score', 'brief',
    'documentPeriod', 'documentPeriodLabel', 'versionAt', 'speaker', 'source', 'host', 'dayOrder', 'day', 'dayStated', 'alsoSaid', 'besides', 'textNs', 'briefNs', 'clear'] as const;

/**
 * The search's one statement in clear, unrun: its rows as the masked form finds them, with their writings' namespaces, the first `limit`,
 * beside the levels' one row, alone where none is found; the first with what their rendering reads (clearMaterial.ts), the levels read
 * once among it; and the request's audit line, written whatever it finds where the levels leave a family out.
 */
export function searchInClearStatement(db: Executor, search: PassageSearch, clear: SearchInClear) {
    return inClearStatement(db, fusedOf(db, search), search, clear);
}

/** A source's rows in clear, unrun (searchInClearStatement): in its order, its first `limit` served. */
function inClearStatement(db: Executor, source: RowsSource, search: StoreRead, clear: SearchInClear) {
    const projectId = search.scope.projectId;
    const levels = db.$with('levels', { switches: sql<unknown>`switches`.as('switches') }).as(sql`${levelsRead(db, projectId, clear, search.scope.clusterIds)}`);
    const place = placeOf(db, source.passageOf, source.ofTheDocument, {
        clear: clearColumn(DOCUMENT_READ_COLUMNS, search.reader, search.scope.clusterIds).as('clear'),
    });
    const found = db.$with('found').as(db.select({
        ...rowColumns(place, source),
        score: sql<number>`${source.kept.score}`.as('score'),
        dayOrder: dayOrderOver(place.receivedAt, place.versionTicket).as('day_order'),
        alsoSaid: sql<AlsoSaid[]>`${source.kept.alsoSaid}`.as('also_said'),
        besides: source.besides.as('besides'),
        textNs: sql<string | null>`${place.textNs}`.as('text_ns'), briefNs: sql<string | null>`${place.briefNs}`.as('brief_ns'), clear: place.clear,
        place: sql<number>`pg_catalog.row_number() OVER (ORDER BY ${sql.join([...source.order], sql`, `)})`.as('place'),
    }).from(source.kept).innerJoinLateral(place, sql`true`).where(source.held));
    const ctes = source.ctes;
    // A row served whose material is let out: the clear's alone, where its predicate is a condition (readRule.ts, clearRows), the passage
    // that displaces it where its own document is the clear's too, and the writes of each value beside it where its record is.
    const served = sql`f.place <= ${clear.limit}::pg_catalog.int8`;
    const servedClear = clearRows(DOCUMENT_READ_COLUMNS, search.reader, search.scope.clusterIds) === undefined ? served : sql`${served} AND f.clear`;
    const named = sql`SELECT n.ns FROM ${found} f CROSS JOIN LATERAL (VALUES (f.text_ns), (f.brief_ns),
            (CASE WHEN (f.besides -> 'displaced' ->> 'nowClear')::pg_catalog.bool THEN f.besides -> 'displaced' ->> 'nowNs' END)) AS n(ns)
        WHERE ${servedClear} AND n.ns IS NOT NULL
        UNION SELECT n.ns FROM ${found} f CROSS JOIN LATERAL pg_catalog.jsonb_array_elements(COALESCE(f.besides -> 'beside', '[]'::pg_catalog.jsonb)) AS b
            CROSS JOIN LATERAL (VALUES (b.value ->> 'writing'), (b.value ->> 'pageWriting')) AS n(ns)
        WHERE ${servedClear} AND (b.value ->> 'clear')::pg_catalog.bool AND n.ns IS NOT NULL`;
    const writings = db.$with('writings', { ns: sql<string>`ns`.as('ns') }).as(sql`${writingsRead(projectId, search.scope.clusterIds, named)}`);
    const counts = servedCounts(sql`(SELECT pg_catalog.count(*) FROM ${found} f WHERE ${served})`, sql`(SELECT pg_catalog.count(*) FROM ${writings})`, sql`0`);
    const audit = db.$with('served_audit', { id: sql<string>`id`.as('id') }).as(sql`${servedInClear(projectId, clear, levels, counts)}`);
    const columns = Object.fromEntries(FOUND_ROW.map((key) => [key, found[key]])) as Pick<typeof found, (typeof FOUND_ROW)[number]>;
    return db.with(...ctes, levels, found, writings, audit).select({
        ...columns,
        rendering: sql<unknown>`CASE WHEN coalesce(${found.place}, 1) = 1 THEN ${renderingColumn(projectId, sql`${writings}`, sql`${audit}`, sql`${writtenBy(found)} WHERE ${servedClear}`)} END`,
    }).from(sql`${levels} AS l`).leftJoin(found, sql`${found.place} <= ${clear.limit}::pg_catalog.int8`).orderBy(asc(found.place));
}

/** A row the search in clear found: as the masked form finds it, with its writings' namespaces. */
export type FoundInClear = Awaited<ReturnType<typeof searchPassages>>[number] & {
    readonly textNs: string | null; readonly briefNs: string | null; readonly clear: boolean;
};

/**
 * The search's rows in clear and what their rendering reads, in its one statement, the request's audit line among its writes: the rows as
 * searchPassages answers them, each with its writings' namespaces; the material, the levels read again among it, whether or not a row came
 * back.
 */
export async function searchPassagesInClear(db: Executor, search: PassageSearch, clear: SearchInClear): Promise<{
    readonly rows: FoundInClear[]; readonly material: ClearMaterial;
}> {
    return inClearRead(db, () => fusedOf(db, search), search, clear);
}

/** What displaces a row found in clear, each link held as the statement marked its passage for the clear: the last, with them all. */
function clearDisplacement(displaced: Displacement, search: StoreRead) {
    const links = clearHeldRows(displaced.links.map((link) => ({ ...link, clear: link.nowClear })), displacingFacts, search);
    return { ...links.at(-1)!, links };
}

async function inClearRead(db: Executor, source: () => RowsSource, search: StoreRead, clear: SearchInClear): Promise<{
    readonly rows: FoundInClear[]; readonly material: ClearMaterial;
}> {
    let rows: Awaited<ReturnType<typeof inClearStatement>>;
    try {
        rows = await inClearStatement(db, source(), search, clear);
    } catch (error) {
        throw error instanceof InvalidCandidateQuery ? error : new PassageSearchFailure(failureCode(error));
    }
    // The levels' row stands alone where no row was found: its columns of a row all none.
    const found = (rows.filter((row) => row.documentId !== null) as unknown as Array<Omit<FoundInClear, 'displaced' | 'beside' | 'moved'> & { readonly besides: Held | null }>)
        .map(splitOf);
    // Each row the clear's or not as the statement marked it, its displacing passage and what stands beside it alike, which the kernel must read so too.
    const held = clearHeldRows(found, documentReadFacts, search).map((row) => ({
        ...row, alsoSaid: readableRows(row.alsoSaid, documentReadFacts, search),
        displaced: row.displaced === null ? null : clearDisplacement(row.displaced, search),
        beside: clearHeldRows(row.beside, besideFacts, search), moved: [],
    }));
    return { rows: held, material: clearMaterialOf(rows[0]!.rendering, clear) };
}
