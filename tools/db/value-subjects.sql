-- core.value_subjects_ok(jsonb, text[]), the form of a row's attribution of its Tier 3 values, its subjects among the row's handles
-- (services/core/db/value_subjects_ok.sql): held to its form, to its pinned path, against a twin made without it, and to its answers, by calling it.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/value-subjects.sql
-- Run by tools/db/check.ts against the schema it has just installed. EVERY ASSERTION HERE RAISES, as in verify.sql and type-contract.sql, each
-- failure collected first and their count held, so that a loop over nothing cannot pass. What it makes is rolled back. The stores' rows are
-- services/core/src/repositories/documentStores.test.ts's, each refused by its constraint's name.
-- @lesson -- an attribution says whose each Tier 3 value of a row is, so that an erasure tells the erased person's from another's. Three
-- CHECKs call the function, and a CHECK passes on NULL: one that answers NULL where it should refuse, raises, or admits leaves them reading as
-- written, which no catalog query tells apart.

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone; the shadows below are set for a window each, and closed.
SET LOCAL search_path TO pg_catalog, pg_temp;

DO $do$
DECLARE
    fn constant regprocedure := to_regprocedure('core.value_subjects_ok(jsonb, text[])');
    -- A person's tag, a second person's, the erasure key of a person left in clear, and a value's tag of each Tier 3 type.
    ada constant text := '[PERSON_' || repeat('a', 16) || ']';
    bo constant text := '[PERSON_' || repeat('b', 16) || ']';
    clear constant text := 'ek1_' || repeat('c', 64);
    amount constant text := '[AMOUNT_' || repeat('d', 16) || '_1]';
    address constant text := '[ADDRESS_' || repeat('d', 16) || '_2]';
    dob constant text := '[DOB_' || repeat('d', 16) || '_3]';
    of_no_type constant jsonb := jsonb_build_object('[SALARY_' || repeat('d', 16) || '_1]', 'nobody');
    twice constant jsonb := jsonb_build_object(amount, jsonb_build_array(ada, ada));
    -- The handles of a row that names every subject the cases below write: the three, and the 17 persons of the lists' bounds.
    everyone constant text[] := ARRAY[ada, bo, clear]
        || ARRAY(SELECT '[PERSON_' || lpad(to_hex(n), 16, '0') || ']' FROM generate_series(1, 17) AS g(n));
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
        RAISE EXCEPTION 'value-subjects.sql: core.value_subjects_ok(jsonb, text[]) is not installed';
    END IF;

    ------------------------------------------------------------------------------------------- 1. its form
    SELECT l.lanname, x.prorettype, x.provolatile, x.proisstrict, x.proparallel, x.proconfig, x.prosecdef, x.prosrc,
           pg_get_function_arguments(x.oid) AS args
      INTO p FROM pg_proc x JOIN pg_language l ON l.oid = x.prolang WHERE x.oid = fn;
    IF NOT (p.lanname = 'plpgsql' AND p.prorettype = 'boolean'::regtype AND p.provolatile = 'i' AND p.proisstrict
            AND p.proparallel = 's' AND p.proconfig IS NOT DISTINCT FROM '{"search_path=pg_catalog, pg_temp"}'::text[]
            AND NOT p.prosecdef AND p.args = 'attribution jsonb, persons text[]') THEN
        shape := format('core.value_subjects_ok is %s returning %s, volatility %s, strict %s, parallel %s, settings %s, security '
            'definer %s, of (%s), where it is PL/pgSQL returning boolean, IMMUTABLE, STRICT, PARALLEL SAFE, with search_path = '
            'pg_catalog, pg_temp, as its caller, of (attribution jsonb, persons text[])',
            p.lanname, p.prorettype::regtype, p.provolatile, p.proisstrict, p.proparallel, coalesce(p.proconfig::text, 'none'),
            p.prosecdef, p.args);
    END IF;

    ------------------------------------------------------------------------------------------- 2. its pin
    -- What the pin is for: in a schema of shadows, a !~(text, text) answering false and an ||(text[], text) appending nothing, named before
    -- pg_catalog and after it, the latter chosen over the catalog's polymorphic ||; and a domain pg_temp.text, which a path not naming pg_temp
    -- searches first for types. The function answers as itself under each; a twin of its body made without the pin, the control, answers
    -- what the shadows say, or is refused by the domain. Undone at once: the cases below run under the file's own path.
    IF p.lanname = 'plpgsql' THEN
        CREATE SCHEMA value_subjects_shadow;
        CREATE FUNCTION value_subjects_shadow.unmatched(text, text) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT false';
        CREATE OPERATOR value_subjects_shadow.!~ (LEFTARG = text, RIGHTARG = text, FUNCTION = value_subjects_shadow.unmatched);
        CREATE FUNCTION value_subjects_shadow.kept(text[], text) RETURNS text[] LANGUAGE sql IMMUTABLE AS 'SELECT $1';
        CREATE OPERATOR value_subjects_shadow.|| (LEFTARG = text[], RIGHTARG = text, FUNCTION = value_subjects_shadow.kept);
        EXECUTE format('CREATE FUNCTION pg_temp.value_subjects_unpinned(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                       p.args, p.prosrc);
        PERFORM set_config('search_path', 'value_subjects_shadow, pg_catalog, pg_temp', true);
        pinned_first := core.value_subjects_ok(of_no_type, everyone);
        twin_first := pg_temp.value_subjects_unpinned(of_no_type, everyone);
        PERFORM set_config('search_path', 'pg_catalog, value_subjects_shadow, pg_temp', true);
        pinned_after := core.value_subjects_ok(twice, everyone);
        twin_after := pg_temp.value_subjects_unpinned(twice, everyone);
        PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
        DROP FUNCTION pg_temp.value_subjects_unpinned(jsonb, text[]);
        DROP OPERATOR value_subjects_shadow.|| (text[], text);
        DROP FUNCTION value_subjects_shadow.kept(text[], text);
        DROP OPERATOR value_subjects_shadow.!~ (text, text);
        DROP FUNCTION value_subjects_shadow.unmatched(text, text);
        DROP SCHEMA value_subjects_shadow;
        CREATE DOMAIN pg_temp.text AS pg_catalog.text CHECK (VALUE = 'shadow');
        EXECUTE format('CREATE FUNCTION pg_temp.value_subjects_untyped(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                       p.args, p.prosrc);
        -- The function was compiled at its first call above, its variables' types resolved then; and the twin at its CREATE, by
        -- PL/pgSQL's validator, under the file's path, a compilation PL/pgSQL keeps for a call whose argument carries no collation,
        -- as jsonb carries none. A change to each one's row, which this makes and leaves as it was, has it compiled again at its
        -- next call, under the path that call is made in.
        ALTER FUNCTION core.value_subjects_ok(pg_catalog.jsonb, pg_catalog.text[]) COST 100;
        ALTER FUNCTION pg_temp.value_subjects_untyped(pg_catalog.jsonb, pg_catalog.text[]) COST 100;
        PERFORM set_config('search_path', 'pg_catalog', true);
        BEGIN
            typed := core.value_subjects_ok(pg_catalog.jsonb_build_object(amount, pg_catalog.jsonb_build_array(ada)), everyone);
        EXCEPTION WHEN check_violation THEN
            typed := NULL;
        END;
        BEGIN
            twin_typed := pg_temp.value_subjects_untyped(pg_catalog.jsonb_build_object(amount, pg_catalog.jsonb_build_array(ada)), everyone)::pg_catalog.text;
        EXCEPTION WHEN check_violation THEN
            twin_typed := 'refused by the domain';
        END;
        PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
        DROP FUNCTION pg_temp.value_subjects_untyped(pg_catalog.jsonb, pg_catalog.text[]);
        DROP DOMAIN pg_temp.text;
        -- And compiled again at its next call, under the file's path: a function the domain reached, the pin gone, would otherwise
        -- keep the dropped type and fail every call below rather than answer it.
        ALTER FUNCTION core.value_subjects_ok(jsonb, text[]) COST 100;
        IF pinned_first IS DISTINCT FROM false OR twin_first IS DISTINCT FROM true OR pinned_after IS DISTINCT FROM false
           OR twin_after IS DISTINCT FROM true OR typed IS DISTINCT FROM true OR twin_typed IS DISTINCT FROM 'refused by the domain' THEN
            shadowed := format('with value_subjects_shadow named before pg_catalog, a value''s tag of no Tier 3 type is %s to the '
                'function and %s to the twin of its body made without the pin; with it named after, a subject twice is %s and %s; '
                'where the function is false and the twin, which the shadows reach, true; and under a path that does not name '
                'pg_temp, with a domain pg_temp.text made, the function is %s, where it is true, and the twin %s, where the domain '
                'is its variables'' type and refuses', coalesce(pinned_first::text, 'NULL'), coalesce(twin_first::text, 'NULL'),
                coalesce(pinned_after::text, 'NULL'), coalesce(twin_after::text, 'NULL'), coalesce(typed::text, 'NULL'),
                coalesce(twin_typed, 'NULL'));
        END IF;
    END IF;
    failures := failures || nullif(concat_ws('; and ', shape, shadowed), '');

    ------------------------------------------------------------------------------------------- 3. its answers
    FOR c IN SELECT * FROM (VALUES
        -- SQL's NULL, the row nobody attributed, which the CHECKs pass; and JSON's null and every other document that is no object.
        ('no attribution, SQL''s NULL', NULL::jsonb, everyone, NULL::boolean),
        ('JSON''s null', 'null', everyone, false),
        ('an array', jsonb_build_array(jsonb_build_object(amount, 'nobody')), everyone, false),
        ('a string', '"nobody"', everyone, false),
        ('a number', '1', everyone, false),
        ('true', 'true', everyone, false),
        ('an empty object, a row of no value', '{}', everyone, true),
        -- A value's tag, the key: a Tier 3 tag of gbtag/1's strict grammar, one of the three types, 16 hex, a counter from 1.
        ('an amount of a person', jsonb_build_object(amount, jsonb_build_array(ada)), everyone, true),
        ('an address of a person', jsonb_build_object(address, jsonb_build_array(ada)), everyone, true),
        ('a date of birth of a person', jsonb_build_object(dob, jsonb_build_array(ada)), everyone, true),
        ('three values, one of each form', jsonb_build_object(amount, jsonb_build_array(ada, bo), address, 'nobody', dob, 'unowned'), everyone, true),
        ('a value''s tag of no Tier 3 type', of_no_type, everyone, false),
        ('a person''s tag for a value', jsonb_build_object(ada, 'nobody'), everyone, false),
        ('a value''s tag in lower case', jsonb_build_object('[amount_' || repeat('d', 16) || '_1]', 'nobody'), everyone, false),
        ('a value''s tag with its hex in upper case', jsonb_build_object('[AMOUNT_' || repeat('D', 16) || '_1]', 'nobody'), everyone, false),
        ('a value''s tag of 15 hex', jsonb_build_object('[AMOUNT_' || repeat('d', 15) || '_1]', 'nobody'), everyone, false),
        ('a value''s tag of 17 hex', jsonb_build_object('[AMOUNT_' || repeat('d', 17) || '_1]', 'nobody'), everyone, false),
        ('a value''s tag of no counter', jsonb_build_object('[AMOUNT_' || repeat('d', 16) || ']', 'nobody'), everyone, false),
        ('a value''s tag of counter 0', jsonb_build_object('[AMOUNT_' || repeat('d', 16) || '_0]', 'nobody'), everyone, false),
        ('a value''s tag of counter 01', jsonb_build_object('[AMOUNT_' || repeat('d', 16) || '_01]', 'nobody'), everyone, false),
        ('a value''s tag of counter 999999', jsonb_build_object('[AMOUNT_' || repeat('d', 16) || '_999999]', 'nobody'), everyone, true),
        ('a value''s tag of counter 1000000', jsonb_build_object('[AMOUNT_' || repeat('d', 16) || '_1000000]', 'nobody'), everyone, false),
        ('a value''s tag without its brackets', jsonb_build_object('AMOUNT_' || repeat('d', 16) || '_1', 'nobody'), everyone, false),
        ('a value''s tag with a word before it', jsonb_build_object('x' || amount, 'nobody'), everyone, false),
        ('a value''s tag with a word after it', jsonb_build_object(amount || 'x', 'nobody'), everyone, false),
        ('a value''s tag on a second line', jsonb_build_object(amount || E'\n' || amount, 'nobody'), everyone, false),
        ('an empty key', jsonb_build_object('', 'nobody'), everyone, false),
        ('a card''s tag for a value', jsonb_build_object('[CARD_1234]', 'nobody'), everyone, false),
        ('[REDACTED] for a value', jsonb_build_object('[REDACTED]', 'nobody'), everyone, false),
        -- An entry: 'nobody', 'unowned', or 1 to 16 distinct subjects.
        ('nobody', jsonb_build_object(amount, 'nobody'), everyone, true),
        ('unowned', jsonb_build_object(amount, 'unowned'), everyone, true),
        ('Nobody, capitalised', jsonb_build_object(amount, 'Nobody'), everyone, false),
        ('another word', jsonb_build_object(amount, 'everybody'), everyone, false),
        ('an empty string', jsonb_build_object(amount, ''), everyone, false),
        ('a person''s tag as a string, not a list', jsonb_build_object(amount, ada), everyone, false),
        ('an entry JSON''s null', jsonb_build_object(amount, NULL::text), everyone, false),
        ('an entry a number', jsonb_build_object(amount, 1), everyone, false),
        ('an entry true', jsonb_build_object(amount, true), everyone, false),
        ('an entry an object', jsonb_build_object(amount, jsonb_build_object('subjects', jsonb_build_array(ada))), everyone, false),
        ('no subject', jsonb_build_object(amount, '[]'::jsonb), everyone, false),
        ('one subject', jsonb_build_object(amount, jsonb_build_array(ada)), everyone, true),
        ('two subjects', jsonb_build_object(amount, jsonb_build_array(ada, bo)), everyone, true),
        ('a person left in clear, by the erasure key', jsonb_build_object(amount, jsonb_build_array(clear)), everyone, true),
        ('a person''s tag and a person in clear', jsonb_build_object(amount, jsonb_build_array(ada, clear)), everyone, true),
        ('16 subjects', jsonb_build_object(amount, (SELECT jsonb_agg('[PERSON_' || lpad(to_hex(n), 16, '0') || ']') FROM generate_series(1, 16) AS g(n))), everyone, true),
        ('17 subjects', jsonb_build_object(amount, (SELECT jsonb_agg('[PERSON_' || lpad(to_hex(n), 16, '0') || ']') FROM generate_series(1, 17) AS g(n))), everyone, false),
        ('a subject twice', twice, everyone, false),
        ('a person in clear twice', jsonb_build_object(amount, jsonb_build_array(clear, clear)), everyone, false),
        -- A subject: a person's tag, or the erasure key of a person in clear; nothing else.
        ('an organisation''s tag for a subject', jsonb_build_object(amount, jsonb_build_array('[ORGANIZATION_' || repeat('a', 16) || ']')), everyone, false),
        ('an e-mail''s tag for a subject', jsonb_build_object(amount, jsonb_build_array('[EMAIL_' || repeat('a', 16) || ']')), everyone, false),
        ('a value''s tag for a subject', jsonb_build_object(amount, jsonb_build_array(dob)), everyone, false),
        ('a pending person for a subject', jsonb_build_object(amount, jsonb_build_array('[PERSON_PENDING_1]')), everyone, false),
        ('a person''s tag in lower case', jsonb_build_object(amount, jsonb_build_array('[person_' || repeat('a', 16) || ']')), everyone, false),
        ('a person''s tag of 15 hex', jsonb_build_object(amount, jsonb_build_array('[PERSON_' || repeat('a', 15) || ']')), everyone, false),
        ('a person''s tag with a word after it', jsonb_build_object(amount, jsonb_build_array(ada || ' and Bo')), everyone, false),
        ('an erasure key of 63 hex', jsonb_build_object(amount, jsonb_build_array('ek1_' || repeat('c', 63))), everyone, false),
        ('an erasure key of 65 hex', jsonb_build_object(amount, jsonb_build_array('ek1_' || repeat('c', 65))), everyone, false),
        ('an erasure key in upper case', jsonb_build_object(amount, jsonb_build_array('EK1_' || repeat('c', 64))), everyone, false),
        ('an erasure key with its hex in upper case', jsonb_build_object(amount, jsonb_build_array('ek1_' || repeat('C', 64))), everyone, false),
        ('a piece''s key for a subject', jsonb_build_object(amount, jsonb_build_array('ec1_' || repeat('c', 64))), everyone, false),
        ('a lookup key for a subject', jsonb_build_object(amount, jsonb_build_array('ml1_' || repeat('c', 64))), everyone, false),
        ('a name in clear for a subject', jsonb_build_object(amount, jsonb_build_array('Avery Quill')), everyone, false),
        ('a subject JSON''s null', jsonb_build_object(amount, jsonb_build_array(NULL::text)), everyone, false),
        ('a subject a number', jsonb_build_object(amount, jsonb_build_array(7)), everyone, false),
        ('one good entry and one bad', jsonb_build_object(amount, jsonb_build_array(ada), dob, 'someone'), everyone, false),
        -- The handles: each subject a person the row names, by its tags or its erasure keys; a value of nobody asks none.
        ('a subject the row''s tags leave out', jsonb_build_object(amount, jsonb_build_array(ada)), ARRAY[bo], false),
        ('a person in clear the row''s keys leave out', jsonb_build_object(amount, jsonb_build_array(clear)), ARRAY[ada, bo], false),
        ('two subjects, one the handles leave out', jsonb_build_object(amount, jsonb_build_array(ada, bo)), ARRAY[ada, clear], false),
        ('a person''s tag and a person in clear, both named', jsonb_build_object(amount, jsonb_build_array(ada, clear)), ARRAY[clear, ada], true),
        ('no handles, a value of nobody', jsonb_build_object(amount, 'nobody', dob, 'unowned'), '{}'::text[], true),
        ('no handles, a value of a person', jsonb_build_object(amount, jsonb_build_array(ada)), '{}'::text[], false),
        ('a NULL among the handles, the subject not', jsonb_build_object(amount, jsonb_build_array(ada)), ARRAY[bo, NULL], false),
        ('the handles SQL''s NULL', jsonb_build_object(amount, 'nobody'), NULL::text[], NULL::boolean)
    ) AS v(what, attribution, persons, want)
    LOOP
        BEGIN
            got := core.value_subjects_ok(c.attribution, c.persons);
            failures := failures || CASE WHEN got IS DISTINCT FROM c.want
                THEN format('%s: core.value_subjects_ok is %s, where it is %s', c.what, coalesce(got::text, 'NULL'), coalesce(c.want::text, 'NULL')) END;
        EXCEPTION WHEN OTHERS THEN
            failures := failures || format('%s: core.value_subjects_ok raised %s (%s), where it is %s', c.what, SQLERRM, SQLSTATE,
                coalesce(c.want::text, 'NULL'));
        END;
    END LOOP;

    cases := cardinality(failures);
    failures := array_remove(failures, NULL);
    -- The count of what the file held, so that a loop over nothing cannot pass: the function's form and its pin, one; its 73 answers.
    IF cases <> 1 + 73 THEN
        failures := failures || format('the file held %s cases, where it holds %s', cases, 1 + 73);
    END IF;
    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'value-subjects.sql: % of % case(s) disagree with the attribution of values as this schema holds it:\n  %',
            cardinality(failures), cases, array_to_string(failures, E'\n  ');
    END IF;
    RAISE NOTICE 'value-subjects.sql: % cases, each as the schema holds the attribution of values, and its pin seen red in a twin', cases;
END $do$;

ROLLBACK;
