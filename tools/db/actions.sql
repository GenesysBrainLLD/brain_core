-- An API key's operations, a closed list, each at most once, proved by writing them.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/actions.sql
-- Run by tools/db/check.ts against the schema it has just installed. EVERY ASSERTION HERE RAISES, as in verify.sql, each failure
-- collected first, so that one run names each case that disagrees, by the constraint's NAME: every list of one to four elements over
-- the four operations, a value that is none and NULL, and the lists no length admits; and the constraint, whole, against a twin.
-- @lesson -- a constraint that names the right values may admit one of them twice, at a length no case writes, and a value written
-- under another cast goes unread: so the twin, and the values read whatever their cast, each comparison seen red in the run.
-- NO PARENT ROW IS WRITTEN: a row every CHECK admits is refused by a foreign key, 23503, which Postgres checks at the statement's end.

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an
-- exact type, made in a schema the database's path names, is chosen over pg_catalog's, and this file
-- counts and compares with them: such a cardinality(text[]) answering 0 passes a file that counts its
-- failures, though every case disagrees. pg_temp last: it is never searched for a function or an
-- operator, and listed, it is searched after the catalog for a type or a relation.
SET LOCAL search_path TO pg_catalog, pg_temp;

-- One key written with the operations `list`, every other column one its CHECKs admit. Returns 'past every CHECK', or the SQLSTATE and
-- what refused it: the constraint, the column of a NOT NULL, or the message.
CREATE FUNCTION pg_temp.try_key(list text[]) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    born constant timestamptz := '2026-01-01T00:00:00Z';
    cname text;
    colname text;
    state text;
    msg text;
BEGIN
    INSERT INTO core.api_keys (key_id, project_id, app_id, token_hash, client_key_jwk, client_key_thumbprint, space_ids, operations, held_by,
                               created_at, expires_at, lineage_id, idempotency_key_digest, request_fingerprint)
        VALUES ('key_' || repeat('a', 24), 'operations_probe', 'app_' || repeat('a', 24), repeat('a', 64),
                jsonb_build_object('kty', 'EC', 'crv', 'P-256', 'x', repeat('A', 43), 'y', repeat('B', 43)),
                '3X7yJP6IymVJFhWQxWH3o0jD90guycY158-lJ_ilXRA', ARRAY['space_probe'], list, 'operations_probe',
                born, born + interval '90 days', 'key_' || repeat('a', 24), repeat('d', 64), repeat('e', 64));
    RETURN 'admitted with no parent row';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME, colname = COLUMN_NAME, state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    IF state = '23503' AND EXISTS (SELECT 1 FROM pg_constraint k
                                    WHERE k.conrelid = 'core.api_keys'::regclass AND k.conname = cname AND k.contype = 'f') THEN
        RETURN 'past every CHECK';
    END IF;
    RETURN state || ' ' || coalesce(nullif(cname, ''), nullif(colname, ''), msg);
END $f$;

-- NULL when the key written with `list` ends as `expected`; otherwise the line that goes into the report.
CREATE FUNCTION pg_temp.expect(list text[], expected text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    got text := pg_temp.try_key(list);
BEGIN
    RETURN CASE WHEN got = expected THEN NULL ELSE format('the operations %s: expected %s, got %s', coalesce(list::text, 'NULL'), expected, got) END;
END $f$;

-- The values the installed constraint names: every string in its definition, whatever cast follows it, each once, in one order; the empty
-- list when there is no such constraint.
CREATE FUNCTION pg_temp.named_values() RETURNS text[] LANGUAGE sql STABLE AS $f$
    SELECT coalesce(array_agg(DISTINCT replace(m[1], '''''', '''') ORDER BY replace(m[1], '''''', '''')), '{}')
      FROM pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''((?:[^'']|'''')*)''', 'g') AS m
     WHERE c.conrelid = 'core.api_keys'::regclass AND c.conname = 'api_keys_operations_chk'
$f$;

-- The twin: the constraint written again, by hand, on a TEMP table of its table's name holding the column it reads. Changing it is two
-- edits, the schema and the twin, and a list loosened in the schema alone is red here.
CREATE TEMP TABLE api_keys (
    operations text[],
    CONSTRAINT api_keys_operations_chk CHECK (cardinality(operations) BETWEEN 1 AND 4 AND core.all_distinct(operations)
        AND operations <@ ARRAY['ingest', 'search', 'chat', 'history'])
);

-- NULL when the installed constraint is the twin, both as Postgres prints them, so that spelling does not matter and any other change
-- does; otherwise the line that goes into the report.
CREATE FUNCTION pg_temp.twin_disagreement() RETURNS text LANGUAGE sql STABLE AS $f$
    SELECT CASE WHEN i.oid IS NULL THEN 'api_keys_operations_chk: core.api_keys does not have it'
                WHEN pg_get_expr(i.conbin, i.conrelid) <> pg_get_expr(k.conbin, k.conrelid)
                THEN format('api_keys_operations_chk: installed %s, twin %s', pg_get_expr(i.conbin, i.conrelid), pg_get_expr(k.conbin, k.conrelid)) END
      FROM pg_constraint k
      LEFT JOIN pg_constraint i ON i.conrelid = 'core.api_keys'::regclass AND i.conname = k.conname AND i.contype = 'c'
     WHERE k.conrelid = 'pg_temp.api_keys'::regclass AND k.contype = 'c'
$f$;

-- The installed constraint widened by `term`, what `read` then answers, in a block rolled back: 'values', the values it names, or 'twin',
-- whether it still is its twin. NULL with the reason when it cannot run.
CREATE FUNCTION pg_temp.widened(term text, read text, OUT answer text, OUT stopped text) LANGUAGE plpgsql AS $f$
BEGIN
    BEGIN
        EXECUTE format('ALTER TABLE core.api_keys DROP CONSTRAINT api_keys_operations_chk, ADD CONSTRAINT api_keys_operations_chk CHECK ((%s) OR (%s))',
                       (SELECT pg_get_expr(c.conbin, c.conrelid) FROM pg_constraint c
                         WHERE c.conrelid = 'core.api_keys'::regclass AND c.conname = 'api_keys_operations_chk'), term);
        answer := CASE read WHEN 'values' THEN pg_temp.named_values()::text ELSE coalesce(pg_temp.twin_disagreement(), 'the twin') END;
        RAISE SQLSTATE 'OP001';
    EXCEPTION
        WHEN SQLSTATE 'OP001' THEN NULL;
        WHEN OTHERS THEN stopped := SQLERRM;
    END;
END $f$;

DO $do$
DECLARE
    -- The operations, written out here rather than read from the constraint, so the two sides of every case are independent.
    four constant text[] := ARRAY['ingest', 'search', 'chat', 'history'];
    symbols constant text[] := four || ARRAY['Search', NULL];
    past constant text := 'past every CHECK';
    refused constant text := '23514 api_keys_operations_chk';
    not_a_list constant text := '23514 api_keys_operations_list_ck';
    list text[];
    held text;
    cases integer;
    swept_past integer := 0;
    failures text[] := '{}';
    standing text;
    named text[] := pg_temp.named_values();
    control record;
BEGIN
    -- Every list of one to four elements over the six symbols, each with the verdict of the rule: every element an operation, none twice.
    FOR list IN
        SELECT ARRAY[a.x] FROM unnest(symbols) a(x)
        UNION ALL SELECT ARRAY[a.x, b.x] FROM unnest(symbols) a(x), unnest(symbols) b(x)
        UNION ALL SELECT ARRAY[a.x, b.x, c.x] FROM unnest(symbols) a(x), unnest(symbols) b(x), unnest(symbols) c(x)
        UNION ALL SELECT ARRAY[a.x, b.x, c.x, d.x] FROM unnest(symbols) a(x), unnest(symbols) b(x), unnest(symbols) c(x), unnest(symbols) d(x)
    LOOP
        held := CASE WHEN num_nulls(VARIADIC list) = 0 AND list <@ four
                      AND (SELECT count(DISTINCT e) FROM unnest(list) e) = cardinality(list) THEN past ELSE refused END;
        swept_past := swept_past + (held = past)::int;
        failures := failures || pg_temp.expect(list, held);
    END LOOP;
    -- The sweep's own count, so a loop that ran over nothing cannot pass: 6 + 36 + 216 + 1296 lists, 4 + 12 + 24 + 24 of them past.
    IF cardinality(failures) <> 1554 OR swept_past <> 64 THEN
        failures := failures || format('the sweep wrote %s lists, %s of them expected past every CHECK, where the rule gives 1554 and 64',
                                       cardinality(failures), swept_past);
    END IF;
    failures := failures
        || pg_temp.expect('{}', refused) || pg_temp.expect(four || 'search'::text, refused) || pg_temp.expect(four || four, refused)
        || pg_temp.expect('{""}', refused) || pg_temp.expect('{"search "}', refused) || pg_temp.expect('{searches}', refused)
        || pg_temp.expect('{{search,chat}}', not_a_list) || pg_temp.expect('{{search},{chat}}', not_a_list)
        || pg_temp.expect('{{search,search}}', refused) || pg_temp.expect(NULL, '23502 operations');

    -- What no case enumerates: the values the constraint holds, as a set, and the constraint whole.
    IF named IS DISTINCT FROM ARRAY(SELECT x FROM unnest(four) AS u(x) ORDER BY x) THEN
        failures := failures || format('the constraint names the operations %s, where a key has %s', named, four);
    END IF;
    standing := pg_temp.twin_disagreement();
    failures := failures || standing;
    cases := cardinality(failures);
    failures := array_remove(failures, NULL);

    -- Each comparison seen red, in a block rolled back: a fifth value written under another cast, and lists of three no longer distinct. A
    -- control that cannot run is reported when the comparison it controls is clean.
    control := pg_temp.widened('operations @> ARRAY[''admin''::varchar]::text[]', 'values');
    IF control.stopped IS NOT NULL AND cardinality(failures) = 0 THEN
        failures := failures || format('the control of the values could not run: %s', control.stopped);
    ELSIF control.stopped IS NULL AND NOT control.answer::text[] @> ARRAY['admin'] THEN
        failures := failures || format('the values were not seen red: with admin::varchar admitted beside them, read as %s', control.answer);
    END IF;
    control := pg_temp.widened('cardinality(operations) = 3 AND operations <@ ARRAY[''ingest'', ''search'', ''chat'', ''history'']', 'twin');
    IF control.stopped IS NOT NULL AND cardinality(failures) = 0 THEN
        failures := failures || format('the control of the twin could not run: %s', control.stopped);
    ELSIF control.stopped IS NULL AND control.answer = 'the twin' THEN
        failures := failures || 'the twin was not seen red: with lists of three not distinct admitted, the constraint was read as its twin'::text;
    END IF;

    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'actions.sql: % of % case(s) disagree with an API key''s operations as this schema holds them:\n  %',
            cardinality(failures), cases, array_to_string(failures, E'\n  ');
    END IF;
    RAISE NOTICE 'actions.sql: % cases, each as the schema holds it; the constraint its twin; and the comparisons seen red', cases;
END $do$;

ROLLBACK;
