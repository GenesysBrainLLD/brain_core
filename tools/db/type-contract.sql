-- core.type_contract_ok(jsonb, jsonb, jsonb, jsonb, text, jsonb, text), the rule of a type's contract (services/core/db/type_contract_ok.sql),
-- rendered of its one description: held to its form, to its pinned path, against a twin made without it, and to its answers on the rule's
-- vectors, the one set its TypeScript validator is held to (type-contract-vectors.sql, written of services/core/src/catalog/contract-vectors.json).
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/type-contract-vectors.sql -f tools/db/type-contract.sql
-- Run by tools/db/check.ts against the schema it has just installed. EVERY ASSERTION HERE RAISES, as in verify.sql and lists.sql, each failure
-- collected first, so that one run names each case that disagrees, and their count held to the vectors', so that a loop over nothing cannot
-- pass. What it makes is rolled back. @lesson -- record_types_contract_chk calls it, and a CHECK passes on NULL: a function that answers NULL,
-- raises, or admits what a rule refuses leaves that constraint reading as written while it admits what it should refuse.

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an exact type, made in
-- a schema the database's path names, would be chosen over pg_catalog's, and this file counts its cases with them: the
-- shadows below are set for a window each, and closed.
SET LOCAL search_path TO pg_catalog, pg_temp;

DO $do$
DECLARE
    fn constant regprocedure := to_regprocedure('core.type_contract_ok(jsonb,jsonb,jsonb,jsonb,text,jsonb,text)');
    -- A type's fields, one of each of the eight types, none a record must state, which every case below varies a document or a member of.
    base constant jsonb := '[{"name": "holder", "type": "entity", "description": "who holds it", "required": false},
                             {"name": "members", "type": "list", "description": "who else", "required": false},
                             {"name": "label", "type": "string", "description": "what it is called", "required": false},
                             {"name": "start_date", "type": "date", "description": "since when", "required": false},
                             {"name": "end_date", "type": "date", "description": "until when", "required": false},
                             {"name": "amount", "type": "amount", "description": "how much", "required": false},
                             {"name": "count", "type": "number", "description": "how many", "required": false},
                             {"name": "code", "type": "identifier", "description": "which one", "required": false},
                             {"name": "active", "type": "boolean", "description": "whether it holds", "required": false}]';
    out_of_case constant jsonb := jsonb_set(base, '{0,name}', '"Holder"');
    twice constant jsonb := base || '[{"name": "holder", "type": "string", "description": "who again", "required": false}]';
    p record;
    c record;
    got boolean;
    shape text;
    shadowed text;
    pinned_first boolean;
    twin_first boolean;
    pinned_after boolean;
    twin_after boolean;
    typed boolean;
    twin_typed text;
    failures text[] := '{}';
    cases integer;
BEGIN
    IF fn IS NULL THEN
        RAISE EXCEPTION 'type-contract.sql: core.type_contract_ok(jsonb, jsonb, jsonb, jsonb, text, jsonb, text) is not installed';
    END IF;

    ------------------------------------------------------------------------------------------- 1. its form
    SELECT l.lanname, x.prorettype, x.provolatile, x.proisstrict, x.proparallel, x.proconfig, x.prosecdef, x.prosrc,
           pg_get_function_arguments(x.oid) AS args
      INTO p FROM pg_proc x JOIN pg_language l ON l.oid = x.prolang WHERE x.oid = fn;
    IF NOT (p.lanname = 'plpgsql' AND p.prorettype = 'boolean'::regtype AND p.provolatile = 'i' AND NOT p.proisstrict
            AND p.proparallel = 's' AND p.proconfig IS NOT DISTINCT FROM '{"search_path=pg_catalog, pg_temp"}'::text[]
            AND NOT p.prosecdef AND p.args = 'fields jsonb, unit_key jsonb, personal_values jsonb, period jsonb, succession text, subject jsonb, reference text') THEN
        shape := format('core.type_contract_ok is %s returning %s, volatility %s, strict %s, parallel %s, settings %s, security '
            'definer %s, of (%s), where it is PL/pgSQL returning boolean, IMMUTABLE, not STRICT, PARALLEL SAFE, with search_path = '
            'pg_catalog, pg_temp, as its caller, of (fields jsonb, unit_key jsonb, personal_values jsonb, period jsonb, succession text, subject jsonb, reference text)',
            p.lanname, p.prorettype::regtype, p.provolatile, p.proisstrict, p.proparallel, coalesce(p.proconfig::text, 'none'),
            p.prosecdef, p.args);
    END IF;

    ------------------------------------------------------------------------------------------- 2. its pin
    -- What the pin is for: in a schema of shadows, a ~(text, text) answering true and an ||(text[], text) that appends nothing, named
    -- before pg_catalog and after it, the latter chosen over the catalog's polymorphic ||; and a domain pg_temp.text, which a path not naming
    -- pg_temp searches first for types. The function answers as itself under each; a twin of its body made without the pin, the control,
    -- answers what the shadows say, or is refused by the domain. Undone at once: the cases below run under the file's own path.
    IF p.lanname = 'plpgsql' THEN
        CREATE SCHEMA type_contract_shadow;
        CREATE FUNCTION type_contract_shadow.matches(text, text) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT true';
        CREATE OPERATOR type_contract_shadow.~ (LEFTARG = text, RIGHTARG = text, FUNCTION = type_contract_shadow.matches);
        CREATE FUNCTION type_contract_shadow.kept(text[], text) RETURNS text[] LANGUAGE sql IMMUTABLE AS 'SELECT $1';
        CREATE OPERATOR type_contract_shadow.|| (LEFTARG = text[], RIGHTARG = text, FUNCTION = type_contract_shadow.kept);
        EXECUTE format('CREATE FUNCTION pg_temp.type_contract_unpinned(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS %L',
                       p.args, p.prosrc);
        PERFORM set_config('search_path', 'type_contract_shadow, pg_catalog, pg_temp', true);
        pinned_first := core.type_contract_ok(out_of_case, '[]', '[]', NULL, 'each', '[]', NULL);
        twin_first := pg_temp.type_contract_unpinned(out_of_case, '[]', '[]', NULL, 'each', '[]', NULL);
        PERFORM set_config('search_path', 'pg_catalog, type_contract_shadow, pg_temp', true);
        pinned_after := core.type_contract_ok(twice, '[]', '[]', NULL, 'each', '[]', NULL);
        twin_after := pg_temp.type_contract_unpinned(twice, '[]', '[]', NULL, 'each', '[]', NULL);
        PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
        DROP FUNCTION pg_temp.type_contract_unpinned(jsonb, jsonb, jsonb, jsonb, text, jsonb, text);
        DROP OPERATOR type_contract_shadow.|| (text[], text);
        DROP FUNCTION type_contract_shadow.kept(text[], text);
        DROP OPERATOR type_contract_shadow.~ (text, text);
        DROP FUNCTION type_contract_shadow.matches(text, text);
        DROP SCHEMA type_contract_shadow;
        CREATE DOMAIN pg_temp.text AS pg_catalog.text CHECK (VALUE = 'shadow');
        EXECUTE format('CREATE FUNCTION pg_temp.type_contract_untyped(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS %L',
                       p.args, p.prosrc);
        -- The function was compiled at its first call above, its variables' types resolved then; and the twin at its CREATE,
        -- by PL/pgSQL's validator, under the file's path, a compilation PL/pgSQL keeps for a call whose arguments carry no
        -- collation, as jsonb's carry none. A change to each one's row, which this makes and leaves as it was, has it
        -- compiled again at its next call, under the path that call is made in.
        ALTER FUNCTION core.type_contract_ok(pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.text, pg_catalog.jsonb, pg_catalog.text) COST 100;
        ALTER FUNCTION pg_temp.type_contract_untyped(pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.text, pg_catalog.jsonb, pg_catalog.text) COST 100;
        PERFORM set_config('search_path', 'pg_catalog', true);
        BEGIN
            typed := core.type_contract_ok(base, '[]'::pg_catalog.jsonb, '[]'::pg_catalog.jsonb, NULL, 'each', '[]'::pg_catalog.jsonb, NULL);
        EXCEPTION WHEN check_violation THEN
            typed := NULL;
        END;
        BEGIN
            twin_typed := pg_temp.type_contract_untyped(base, '[]'::pg_catalog.jsonb, '[]'::pg_catalog.jsonb, NULL, 'each', '[]'::pg_catalog.jsonb, NULL)::pg_catalog.text;
        EXCEPTION WHEN check_violation THEN
            twin_typed := 'refused by the domain';
        END;
        PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
        DROP FUNCTION pg_temp.type_contract_untyped(pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.jsonb, pg_catalog.text, pg_catalog.jsonb, pg_catalog.text);
        DROP DOMAIN pg_temp.text;
        -- And compiled again at its next call, under the file's path: a function the domain reached, the pin gone, would
        -- otherwise keep the dropped type and fail every call below rather than answer it.
        ALTER FUNCTION core.type_contract_ok(jsonb, jsonb, jsonb, jsonb, text, jsonb, text) COST 100;
        IF pinned_first IS DISTINCT FROM false OR twin_first IS DISTINCT FROM true OR pinned_after IS DISTINCT FROM false
           OR twin_after IS DISTINCT FROM true OR typed IS DISTINCT FROM true OR twin_typed IS DISTINCT FROM 'refused by the domain' THEN
            shadowed := format('with type_contract_shadow named before pg_catalog, a field''s name out of snake case is %s to the '
                'function and %s to the twin of its body made without the pin; with it named after, a field''s name twice is %s and '
                '%s; where the function is false and the twin, which the shadows reach, true; and under a path that does not name '
                'pg_temp, with a domain pg_temp.text made, the function is %s, where it is true, and the twin %s, where the domain '
                'is its variables'' type and refuses', coalesce(pinned_first::text, 'NULL'), coalesce(twin_first::text, 'NULL'),
                coalesce(pinned_after::text, 'NULL'), coalesce(twin_after::text, 'NULL'), coalesce(typed::text, 'NULL'),
                coalesce(twin_typed, 'NULL'));
        END IF;
    END IF;
    failures := failures || nullif(concat_ws('; and ', shape, shadowed), '');

    ------------------------------------------------------------------------------------------- 3. its answers
    FOR c IN SELECT * FROM pg_temp.type_contract_vectors ORDER BY n LOOP
        BEGIN
            got := core.type_contract_ok(c.fields, c.unit_key, c.personal_values, c.period, c.succession, c.subject, c.reference);
            failures := failures || CASE WHEN got IS DISTINCT FROM (c.fault IS NULL)
                THEN format('%s: core.type_contract_ok is %s, where it is %s', c.what, coalesce(got::text, 'NULL'), c.fault IS NULL) END;
        EXCEPTION WHEN OTHERS THEN
            failures := failures || format('%s: core.type_contract_ok raised %s (%s), where it is %s', c.what, SQLERRM, SQLSTATE, c.fault IS NULL);
        END;
    END LOOP;

    cases := cardinality(failures);
    failures := array_remove(failures, NULL);
    -- The count of what the file held, so that a loop over nothing cannot pass: the function's form and its pin, one; and the vectors, as
    -- many as each of their rows says they are.
    IF cases < 2 OR cases <> 1 + (SELECT pg_catalog.max(v.total) FROM pg_temp.type_contract_vectors AS v) THEN
        failures := failures || format('the file held %s cases, where the vectors are %s', cases, (SELECT pg_catalog.max(v.total) FROM pg_temp.type_contract_vectors AS v));
    END IF;
    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'type-contract.sql: % of % case(s) disagree with the contract of a type as this schema holds it:\n  %',
            cardinality(failures), cases, array_to_string(failures, E'\n  ');
    END IF;
    RAISE NOTICE 'type-contract.sql: % cases, each as the schema holds the contract of a type, and its pin seen red in a twin', cases;
END $do$;

ROLLBACK;
