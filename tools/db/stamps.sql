-- A timestamp the server stamps is never NULL: three columns, NOT NULL beside their DEFAULT.
--
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/stamps.sql
--
-- Run by tools/db/check.ts on the schema it has just installed. EVERY ASSERTION RAISES, the same rule as verify.sql and deletes.sql,
-- and the file collects every failure before it raises, so one run names each column that disagrees. Its writes are rolled back. No
-- writer here writes one of them NULL, and a NOT NULL narrows the schema, so the file holds what it changes, on each column: NOT NULL
-- with its DEFAULT in the catalog; the column named NULL in an INSERT, and set NULL by an UPDATE, refused by NOT NULL; and a row that
-- does not name it, as every fixture of these tables writes one, given the statement's now().

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an
-- exact type, made in a schema the database's path names, is chosen over pg_catalog's, and this file
-- counts with them. pg_temp last: it is never searched for a function or an operator, and listed, it is
-- searched after the catalog for a type or a relation; this file names its own two functions there.
SET LOCAL search_path TO pg_catalog, pg_temp;

-- One row, written from its JSON: the keys that are columns of the table, a column the row does not
-- name taking its DEFAULT. A key that is no column of the table is refused, by its name: a column taken
-- out of a table, or renamed, is followed here rather than passed over in silence.
CREATE FUNCTION pg_temp.write_row(tbl text, r jsonb) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
    cols text;
    stray text;
BEGIN
    SELECT string_agg(k, ', ' ORDER BY k) INTO stray
      FROM jsonb_object_keys(r) AS k
     WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a
                        WHERE a.attrelid = format('core.%I', tbl)::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attname = k);
    IF stray IS NOT NULL THEN
        RAISE EXCEPTION 'write_row: core.% has no column %', tbl, stray;
    END IF;
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO cols
      FROM pg_attribute a
     WHERE a.attrelid = format('core.%I', tbl)::regclass AND a.attnum > 0 AND NOT a.attisdropped AND r ? a.attname;
    EXECUTE format('INSERT INTO core.%I (%s) SELECT %s FROM jsonb_populate_record(NULL::core.%I, $1)', tbl, cols, cols, tbl) USING r;
END $f$;

-- A statement, undone once judged: 'admitted', or its SQLSTATE and the column or the constraint
-- that refused it.
CREATE FUNCTION pg_temp.judged(stmt text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    col text;
    cname text;
    state text;
    msg text;
BEGIN
    BEGIN
        EXECUTE stmt;
        RAISE SQLSTATE 'ST001';
    EXCEPTION
        WHEN SQLSTATE 'ST001' THEN RETURN 'admitted';
        WHEN OTHERS THEN
            GET STACKED DIAGNOSTICS col = COLUMN_NAME, cname = CONSTRAINT_NAME, state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
            RETURN state || ' ' || coalesce(nullif(col, ''), nullif(cname, ''), msg);
    END;
END $f$;

DO $stamps$
DECLARE
    pid    CONSTANT text := 'stamps_probe';
    owner  CONSTANT text := 'stamps_probe_owner';
    -- Each table's row, written without its stamps, and the condition that finds it again.
    rows   CONSTANT jsonb := jsonb_build_object(
        'clusters', jsonb_build_object('project_id', 'stamps_probe', 'cluster_id', 'stamps_space', 'cluster_name', 'Stamps probe'),
        'enclave_wraps', jsonb_build_object('project_id', 'stamps_probe', 'purpose', 1, 'scope', '', 'counter', 0,
            'key_id', repeat('b', 42) || 'A', 'ciphertext', decode(repeat('00', 60), 'hex')));
    found_by CONSTANT jsonb := jsonb_build_object('clusters', 'project_id = ''stamps_probe''', 'enclave_wraps', 'project_id = ''stamps_probe''');
    tables CONSTANT text[] := ARRAY['clusters', 'enclave_wraps'];
    stamps CONSTANT text[] := ARRAY['clusters.created_at', 'enclave_wraps.created_at', 'enclave_wraps.updated_at'];
    stamp  text;
    tbl    text;
    col    text;
    required boolean;
    dflt   text;
    got    text;
    at     timestamptz;
    written text[] := '{}';
    failures text[] := '{}';
BEGIN
    ---------------------------------------------------------------------------------
    -- 1. The catalog: each column NOT NULL, its DEFAULT now().
    ---------------------------------------------------------------------------------
    FOREACH stamp IN ARRAY stamps LOOP
        tbl := split_part(stamp, '.', 1);
        col := split_part(stamp, '.', 2);
        SELECT a.attnotnull, pg_get_expr(d.adbin, d.adrelid) INTO required, dflt
          FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
         WHERE a.attrelid = format('core.%I', tbl)::regclass AND a.attname = col AND NOT a.attisdropped;
        IF NOT FOUND THEN
            failures := failures || format('core.%s: no such column', stamp);
            CONTINUE;
        END IF;
        IF NOT required THEN
            failures := failures || format('core.%s is nullable', stamp);
        END IF;
        IF dflt IS DISTINCT FROM 'now()' THEN
            failures := failures || format('core.%s defaults to %s, not now()', stamp, coalesce(dflt, 'nothing'));
        END IF;
    END LOOP;

    ---------------------------------------------------------------------------------
    -- 2. The column named NULL in an INSERT of the row below, refused by NOT NULL on it.
    ---------------------------------------------------------------------------------
    INSERT INTO core.users (subject) VALUES (owner);
    INSERT INTO core.projects (project_id, owner_id, project_name)
        VALUES (pid, owner, 'Stamps probe');
    FOREACH tbl IN ARRAY tables LOOP
        FOREACH stamp IN ARRAY stamps LOOP
            CONTINUE WHEN split_part(stamp, '.', 1) <> tbl;
            col := split_part(stamp, '.', 2);
            got := pg_temp.judged(format('SELECT pg_temp.write_row(%L, %L::jsonb)', tbl, (rows -> tbl) || jsonb_build_object(col, NULL)));
            IF got IS DISTINCT FROM '23502 ' || col THEN
                failures := failures || format('core.%s written NULL: expected NOT NULL on %s, got %s', stamp, col, got);
            END IF;
        END LOOP;
        ---------------------------------------------------------------------------------
        -- 3. The row written without its stamps, as each fixture of these tables writes one:
        --    each stamp is the statement's now().
        ---------------------------------------------------------------------------------
        BEGIN
            PERFORM pg_temp.write_row(tbl, rows -> tbl);
            written := written || tbl;
        EXCEPTION WHEN OTHERS THEN
            failures := failures || format('core.%s: a row written without its stamps was refused: %s (%s)', tbl, SQLERRM, SQLSTATE);
        END;
    END LOOP;
    FOREACH stamp IN ARRAY stamps LOOP
        tbl := split_part(stamp, '.', 1);
        col := split_part(stamp, '.', 2);
        CONTINUE WHEN NOT tbl = ANY (written);
        EXECUTE format('SELECT %I FROM core.%I WHERE %s', col, tbl, found_by ->> tbl) INTO at;
        IF at IS DISTINCT FROM now() THEN
            failures := failures || format('core.%s of a row written without it: expected now(), %s, got %s', stamp, now(), coalesce(at::text, 'NULL'));
        END IF;
    END LOOP;

    ---------------------------------------------------------------------------------
    -- 4. And the column set NULL by an UPDATE of that row, refused by NOT NULL on it.
    ---------------------------------------------------------------------------------
    FOREACH stamp IN ARRAY stamps LOOP
        tbl := split_part(stamp, '.', 1);
        col := split_part(stamp, '.', 2);
        CONTINUE WHEN NOT tbl = ANY (written);
        got := pg_temp.judged(format('UPDATE core.%I SET %I = NULL WHERE %s', tbl, col, found_by ->> tbl));
        IF got IS DISTINCT FROM '23502 ' || col THEN
            failures := failures || format('core.%s updated to NULL: expected NOT NULL on %s, got %s', stamp, col, got);
        END IF;
    END LOOP;

    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'stamps.sql: % case(s) disagree with the server''s timestamps this schema declares:\n  %',
            cardinality(failures), array_to_string(failures, E'\n  ');
    END IF;
END
$stamps$;

ROLLBACK;
