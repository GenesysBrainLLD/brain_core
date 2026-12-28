// A Space of a customer's size, which the program's own writing is far from: a query that an operator types in the database once the program
// has written, so that the check of an upgrade (docs/architecture/releases.md) meets what depends on a Space's size before a customer does.
// Postgres makes the indexes of a large table with more than one process, which meet in the server's shared memory: for a Space's vectors
// they ask nearly all of what a container has unless it is given more. The rows are invented, their words and vectors the same each time, in
// a project of their own whose owner is nobody the program knows: none of its readings asks for them. Every key, check and trigger of the
// schema holds them; and the query names only what the last release's schema has too, since it is typed in that one's database.

/** The project that the query makes, its owner's account of the same name, and its Space. */
export const LARGE = Object.freeze({ project: 'server-check-large', space: 'large' });

/** Of each document, its passages, and how many of them have a vector: some, since each takes the index of vectors a while. */
const [PASSAGES, WITH_VECTOR] = [50, 2];
/**
 * A passage's words, and the letters of each: a row of 1.4 kB, short of the 2 kB from which Postgres compresses a row or keeps a part of it
 * elsewhere, so that all of it counts in the size of its table.
 */
const [WORDS, LETTERS] = [200, 5];
/** The bytes of a passage, a space between two words: the least that a row of the words' table holds. */
const BYTES = WORDS * (LETTERS + 1) - 1;
/** The setting that says from which size of a table Postgres makes its indexes with more than one process, 8 MB unless set. */
const FROM = 'min_parallel_table_scan_size';
/** How many times that size the words alone come to: three, from which Postgres would add a second process to the first (compute_parallel_worker). */
const TIMES = 3;

const { project, space } = LARGE;
/** The Space's key as the schema makes it, by which its rows are kept and its words' table is named. */
const key = `md5('${project}/${space}')`;

/**
 * The query. The Space is made in a transaction of its own, since its tables are made at that commit; then its rows, all of them or none; and
 * a line says what they come to, beside the size it must pass. Cut short, it is typed again; typed again once it has ended, it is refused, its
 * documents there already, and changes nothing. A subquery that draws words or a vector counts its row in, times zero: one that named no row
 * would be drawn once for them all.
 */
export const largeQuery = (): string => `BEGIN;
INSERT INTO core.users (subject) VALUES ('${project}') ON CONFLICT DO NOTHING;
INSERT INTO core.projects (project_id, owner_id, project_name) VALUES ('${project}', '${project}', 'A large Space of the check') ON CONFLICT DO NOTHING;
INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES ('${project}', '${space}', 'A large Space of the check') ON CONFLICT DO NOTHING;
COMMIT;
BEGIN;
DO $$ BEGIN PERFORM setseed(0.5); END $$;
CREATE TEMPORARY TABLE large ON COMMIT DROP AS
SELECT 'doc_' || md5('${project}/' || d) AS document_id, o AS ordinal,
    (SELECT string_agg(translate(lpad(floor(20000 * power(random(), 3))::text, ${LETTERS}, '0'), '0123456789', 'abcdefghij'), ' ') FROM generate_series(1, ${WORDS} + 0 * (d + o))) AS words
FROM generate_series(1, (SELECT ceil(${TIMES}.0 * pg_size_bytes(current_setting('${FROM}')) / ${PASSAGES * BYTES})::integer)) d, generate_series(1, ${PASSAGES}) o;
INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage, version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark)
SELECT '${project}', '${space}', document_id, 'subject', '${project}', 'pdf_' || substr(document_id, 5, 16), 1, 1, 1, now(), 1, 'person', 'document', repeat('0', 64), ARRAY[1, 1, 0] FROM large WHERE ordinal = 1;
INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key)
SELECT '${project}', document_id, 1, ordinal, 1, words, false, ${key} FROM large;
UPDATE core.documents SET source_fingerprint = core.source_fingerprint(project_id, document_id) WHERE project_id = '${project}';
INSERT INTO core.passage_lexicon (space_key, project_id, cluster_id, document_id, ordinal, owner_kind, owner_id, lexicon, source, embedding_model, embedding)
SELECT ${key}, '${project}', '${space}', document_id, ordinal, 'subject', '${project}', words, 'document', CASE WHEN ordinal <= ${WITH_VECTOR} THEN 'invented' END,
    CASE WHEN ordinal <= ${WITH_VECTOR} THEN (SELECT array_agg(random()::real) FROM generate_series(1, 1536 + 0 * ordinal))::extensions.vector(1536) END FROM large;
COMMIT;
SELECT format('the large Space: %s passages, %s of them with a vector; the table of its words %s, where Postgres makes an index with more than one process from %s on',
    count(*), count(embedding), pg_size_pretty(pg_relation_size(to_regclass('core.passage_lexicon_' || ${key}))), current_setting('${FROM}')) AS made
FROM core.passage_lexicon WHERE space_key = ${key};`;
