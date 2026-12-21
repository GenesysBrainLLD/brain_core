-- The actor's kind, proved by writing rows: who acted, in the audit log, and who enqueued a job.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/principal.sql
-- Run by tools/db/check.ts against the schema it has just installed. EVERY ASSERTION HERE RAISES, as in verify.sql, each failure collected
-- first, so that one run names each case that disagrees. The principal is a verified subject (packages/kernel-authorization/src/memoryRead.ts):
-- each table's row whose actor is a subject is admitted, and refused by the constraint's NAME under a kind no list holds and under each near
-- miss; a key's form, and the operator's, are held as they are. What a row's other columns add is here; that each kind's column is closed is
-- tools/db/actors.sql's.
-- @lesson -- a row naming no one, NULL in an actor's id or an id of spaces alone, is refused: a CHECK is satisfied by NULL.

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an
-- exact type, made in a schema the database's path names, is chosen over pg_catalog's, and this file
-- counts and compares with them: such a cardinality(text[]) answering 0 passes a file that counts its
-- failures, though every case disagrees. pg_temp last: it is never searched for a function or an
-- operator, and listed, it is searched after the catalog for a type or a relation.
SET LOCAL search_path TO pg_catalog, pg_temp;

-- One insert, undone once judged, through a record built from JSON so each case changes one field of a row that is otherwise complete: a
-- column absent from the JSON is NULL, never defaulted, so every row below names every NOT NULL column. Returns 'admitted', or the
-- SQLSTATE and the constraint that refused it (the message when there is none).
CREATE FUNCTION pg_temp.try_insert(tbl text, r jsonb) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    cname text;
    state text;
    msg text;
BEGIN
    BEGIN
        EXECUTE format('INSERT INTO core.%I SELECT * FROM jsonb_populate_record(NULL::core.%I, $1)', tbl, tbl) USING r;
        RAISE SQLSTATE 'PR001';
    EXCEPTION WHEN SQLSTATE 'PR001' THEN
        RETURN 'admitted';
    END;
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME, state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    RETURN state || ' ' || coalesce(nullif(cname, ''), msg);
END $f$;

-- NULL when an insert ended as expected: 'admitted'; ['NOT NULL', column], a not-null violation (23502) of that column; or a check
-- violation (23514) by one of the constraints named. Otherwise the line that goes into the report. Any other refusal -- a key, a foreign
-- key, NOT NULL on another column -- is a failure: the row got past the constraint under test.
CREATE FUNCTION pg_temp.expect(label text, tbl text, r jsonb, expected text[]) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    got text := pg_temp.try_insert(tbl, r);
BEGIN
    IF expected = ARRAY['admitted'] AND got = 'admitted' THEN
        RETURN NULL;
    END IF;
    IF expected[1] = 'NOT NULL' AND got LIKE '23502 %' AND got LIKE '%"' || expected[2] || '"%' THEN
        RETURN NULL;
    END IF;
    IF expected <> ARRAY['admitted'] AND expected[1] <> 'NOT NULL' AND got LIKE '23514 %' AND substr(got, 7) = ANY (expected) THEN
        RETURN NULL;
    END IF;
    RETURN format('%s: expected %s, got %s', label,
        CASE WHEN expected = ARRAY['admitted'] THEN 'admitted'
             WHEN expected[1] = 'NOT NULL' THEN format('NOT NULL on %s', expected[2])
             ELSE 'refused by ' || array_to_string(expected, ' or ') END,
        got);
END $f$;

-- Each value of `given` in the column `col` of the row `r`, refused by one of `names`; and NULL, refused by NOT NULL.
CREATE FUNCTION pg_temp.refuses(label text, tbl text, r jsonb, col text, given text[], names text[]) RETURNS text[] LANGUAGE sql AS $f$
    SELECT array_agg(pg_temp.expect(format('%s, %s %L', label, col, v), tbl, r || jsonb_build_object(col, v), names))
           || pg_temp.expect(format('%s, no %s', label, col), tbl, r || jsonb_build_object(col, NULL), ARRAY['NOT NULL', col])
      FROM unnest(given) AS v
$f$;

DO $do$
DECLARE
    born constant timestamptz := '2026-01-01T00:00:00Z';
    project constant text := 'principal_probe';
    space constant text := 'space_probe';
    incarnation constant uuid := '00000000-0000-4000-8000-000000000001';
    subject constant text := 'principal-probe-subject';
    other constant text := 'principal-probe-other';
    -- Every hex digit at least once, so that a format narrowed to letters, or to digits, refuses it.
    api_key constant text := 'key_0123456789abcdef01234567';
    app constant text := 'app_' || repeat('b', 24);
    -- Kinds no list holds: invented ones, and near misses of the list's own.
    nowhere constant text[] := ARRAY['robot', 'oidc', 'Subject', 'SUBJECT', ' subject', 'subject ', 'API_KEY', 'api_key ', 'apikey', 'SYSTEM', ''];
    malformed_keys constant text[] := ARRAY['key_', 'key_' || repeat('a', 23), 'key_' || repeat('a', 25), 'key_' || repeat('A', 24),
        'key_' || repeat('g', 24), 'KEY_' || repeat('a', 24), ' ' || api_key, api_key || ' ', 'x' || api_key, app];
    -- Nothing, spaces, and each character trim() removes, alone.
    no_one constant text[] := ARRAY['', '   '] || ARRAY(SELECT chr(c) FROM unnest(ARRAY[9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195,
        8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279]) AS c);
    audit jsonb;
    audit_key jsonb;
    job jsonb;
    job_key jsonb;
    failures text[] := '{}';
    cases integer;
BEGIN
    INSERT INTO core.users (subject) VALUES (subject);
    INSERT INTO core.projects (project_id, incarnation_id, owner_id, project_name) VALUES (project, incarnation, subject, 'Principal probe');
    INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (project, space, 'Principal probe');

    ----------------------------------------------------------- audit_logs: who acted
    audit := jsonb_build_object('id', '00000000-0000-4000-8000-0000000000a1', 'project_id', project, 'actor_kind', 'subject', 'actor_id', subject,
        'action', 'app_created', 'target_collection', 'apps', 'target_doc_path', 'apps:probe', 'severity', 'normal', 'occurred_at', born,
        'expires_at', born + interval '365 days');
    audit_key := audit || jsonb_build_object('actor_kind', 'api_key', 'actor_id', api_key);
    failures := failures
        || pg_temp.expect('audit_logs, a subject', 'audit_logs', audit, ARRAY['admitted'])
        || pg_temp.expect('audit_logs, the operator', 'audit_logs', audit || jsonb_build_object('actor_kind', 'system'), ARRAY['admitted'])
        || pg_temp.expect('audit_logs, an API key', 'audit_logs', audit_key, ARRAY['admitted'])
        || pg_temp.refuses('audit_logs, a subject', 'audit_logs', audit, 'actor_kind', nowhere, ARRAY['audit_logs_actor_kind_chk'])
        || pg_temp.refuses('audit_logs, an API key', 'audit_logs', audit_key, 'actor_id', malformed_keys || subject, ARRAY['audit_logs_actor_id_chk'])
        || pg_temp.refuses('audit_logs, a subject', 'audit_logs', audit, 'actor_id', no_one, ARRAY['audit_logs_actor_id_chk'])
        || pg_temp.refuses('audit_logs, the operator', 'audit_logs', audit || jsonb_build_object('actor_kind', 'system'), 'actor_id', no_one,
                           ARRAY['audit_logs_actor_id_chk']);

    ----------------------------------------------------------- ingest_jobs: who enqueued
    job := jsonb_build_object('job_id', 'job_' || repeat('a', 32), 'project_id', project, 'cluster_id', space, 'memory_id', repeat('a', 32),
        'actor_kind', 'subject', 'actor_id', subject, 'owner_kind', 'subject', 'owner_id', subject, 'idempotency_key_digest', repeat('c', 64),
        'request_fingerprint', repeat('d', 64), 'project_incarnation_id', incarnation, 'state', 'queued', 'attempts', 0, 'deferrals', 0, 'busy_deferrals', 0,
        'available_at', born, 'enqueued_at', born, 'kind', 'stage', 'document_id', 'doc_' || repeat('a', 32), 'document_version', 1, 'stage', 1,
        'receipt_ticket', 1, 'administered', false);
    job_key := job || jsonb_build_object('actor_kind', 'api_key', 'actor_id', api_key, 'key_id', api_key, 'owner_kind', 'app', 'owner_id', app);
    failures := failures
        || pg_temp.expect('ingest_jobs, a subject', 'ingest_jobs', job, ARRAY['admitted'])
        || pg_temp.expect('ingest_jobs, an API key', 'ingest_jobs', job_key, ARRAY['admitted'])
        || pg_temp.expect('ingest_jobs, an API key of another''s lineage', 'ingest_jobs', job_key || jsonb_build_object('key_id', 'key_' || repeat('c', 24)),
                          ARRAY['admitted'])
        || pg_temp.expect('ingest_jobs, an API key for its app''s end user', 'ingest_jobs',
                          job_key || jsonb_build_object('owner_kind', 'app_end_user', 'owner_id', app || '/' || other), ARRAY['admitted'])
        || pg_temp.expect('ingest_jobs, a subject in another''s namespace', 'ingest_jobs', job || jsonb_build_object('owner_id', other),
                          ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.expect('ingest_jobs, a subject in a namespace of another case', 'ingest_jobs', job || jsonb_build_object('owner_id', upper(subject)),
                          ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.expect('ingest_jobs, a subject in a namespace with a space after', 'ingest_jobs', job || jsonb_build_object('owner_id', subject || ' '),
                          ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.expect('ingest_jobs, a subject in an app''s namespace', 'ingest_jobs',
                          job || jsonb_build_object('actor_id', app, 'owner_kind', 'app', 'owner_id', app), ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.expect('ingest_jobs, a subject in an end user''s namespace', 'ingest_jobs',
                          job || jsonb_build_object('actor_id', app || '/' || other, 'owner_kind', 'app_end_user', 'owner_id', app || '/' || other),
                          ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.expect('ingest_jobs, a key in a subject''s namespace', 'ingest_jobs',
                          job_key || jsonb_build_object('owner_kind', 'subject', 'owner_id', api_key), ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.expect('ingest_jobs, a key that names no key', 'ingest_jobs', job_key || jsonb_build_object('key_id', NULL),
                          ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.expect('ingest_jobs, a subject that names a key', 'ingest_jobs', job || jsonb_build_object('key_id', api_key),
                          ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.refuses('ingest_jobs, a subject', 'ingest_jobs', job, 'actor_kind', nowhere || ARRAY['system'], ARRAY['ingest_jobs_actor_kind_chk'])
        || pg_temp.refuses('ingest_jobs, an API key', 'ingest_jobs', job_key, 'actor_id', malformed_keys || subject, ARRAY['ingest_jobs_actor_chk'])
        || pg_temp.expect('ingest_jobs, no actor_id', 'ingest_jobs', job || jsonb_build_object('actor_id', NULL), ARRAY['NOT NULL', 'actor_id']);
    -- A subject's job is in its own namespace, so an id that names no one is written as both.
    FOR i IN 1..cardinality(no_one) LOOP
        failures := failures
            || pg_temp.expect(format('ingest_jobs, a subject %L in its own namespace', no_one[i]), 'ingest_jobs',
                              job || jsonb_build_object('actor_id', no_one[i], 'owner_id', no_one[i]), ARRAY['ingest_jobs_actor_chk']);
    END LOOP;
    FOR i IN 1..cardinality(malformed_keys) LOOP
        failures := failures || pg_temp.expect(format('ingest_jobs, a key_id %L', malformed_keys[i]), 'ingest_jobs',
            job_key || jsonb_build_object('key_id', malformed_keys[i]), ARRAY['ingest_jobs_actor_chk']);
    END LOOP;

    cases := cardinality(failures);
    failures := array_remove(failures, NULL);
    -- The count of the cases, so a file that wrote none cannot pass: audit_logs' 3, 12, 12, 28 and 28, and ingest_jobs' 12, 13, 12, 1, 27 and 10.
    IF cases <> 3 + 12 + 12 + 28 + 28 + 12 + 13 + 12 + 1 + 27 + 10 THEN
        failures := failures || format('the file wrote %s cases, where it holds %s', cases, 3 + 12 + 12 + 28 + 28 + 12 + 13 + 12 + 1 + 27 + 10);
    END IF;
    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'principal.sql: % of % case(s) disagree with the actor kinds this schema declares:\n  %',
            cardinality(failures), cases, array_to_string(failures, E'\n  ');
    END IF;
END $do$;

ROLLBACK;
