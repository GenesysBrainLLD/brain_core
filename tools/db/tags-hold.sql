-- core.tags_hold(text[], text[], text), a row's tags holding every identity its texts name: held to its form and to its answers by
-- calling it as the schema's CHECKs call it (psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/tags-hold.sql). Run by
-- tools/db/check.ts against the schema it installed. EVERY ASSERTION HERE RAISES, as in verify.sql and value-subjects.sql, each
-- failure collected first; what it makes is rolled back. @lesson -- a row whose text names a person by a tag its tags leave out is
-- never found by her erasure, which finds a row by her handles: three CHECKs hold it (passages_tags_hold_chk, documents_tags_hold_chk,
-- memories_tags_hold_chk), each calling it (services/core/db/tags_hold.sql), and a CHECK passes on NULL, so a function that answered
-- NULL, raised, or admitted a text naming a tag its row's tags lack would leave them reading as written. Held: its form and the one
-- pattern its CHECKs pass; its pinned path, against a twin made without it; its answers, case by case; and the count of what it held,
-- so that a loop over nothing cannot pass. The stores' rows are services/core/src/repositories/documentStores.test.ts's; every type of
-- tag gbtag/1 mints, stageNets.test.ts's beside it.

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone; the shadows below are set for a window each, and closed.
SET LOCAL search_path TO pg_catalog, pg_temp;

DO $do$
DECLARE
    fn constant regprocedure := to_regprocedure('core.tags_hold(text[], text[], text)');
    -- Two persons' tags, an organization's and an e-mail's; a value's tag, a card's, a pending person, and the placeholder.
    ada constant text := '[PERSON_' || repeat('a', 16) || ']';
    bo constant text := '[PERSON_' || repeat('b', 16) || ']';
    acme constant text := '[ORGANIZATION_' || repeat('c', 16) || ']';
    mail constant text := '[EMAIL_' || repeat('d', 16) || ']';
    amount constant text := '[AMOUNT_' || repeat('e', 16) || '_1]';
    card constant text := '[CARD_*1234]';
    pending constant text := '[PERSON_PENDING_1]';
    -- One hundred persons' tags, each its own, as a long text names them.
    hundred constant text[] := ARRAY(SELECT '[PERSON_' || lpad(to_hex(n), 16, '0') || ']' FROM generate_series(1, 100) AS g(n));
    pattern text;
    patterns text[];
    p record;
    c record;
    got boolean;
    shape text;
    called text;
    shadowed text;
    pinned_first boolean;
    twin_first boolean;
    typed boolean;
    twin_typed text;
    failures text[] := '{}';
    cases integer;
BEGIN
    IF fn IS NULL THEN
        RAISE EXCEPTION 'tags-hold.sql: core.tags_hold(text[], text[], text) is not installed';
    END IF;

    ------------------------------------------------------------------------------------------- 1. its form, and its callers' pattern
    SELECT l.lanname, x.prorettype, x.provolatile, x.proisstrict, x.proparallel, x.proconfig, x.prosecdef, x.prosrc,
           pg_get_function_arguments(x.oid) AS args
      INTO p FROM pg_proc x JOIN pg_language l ON l.oid = x.prolang WHERE x.oid = fn;
    IF NOT (p.lanname = 'plpgsql' AND p.prorettype = 'boolean'::regtype AND p.provolatile = 'i' AND NOT p.proisstrict
            AND p.proparallel = 's' AND p.proconfig IS NOT DISTINCT FROM '{"search_path=pg_catalog, pg_temp"}'::text[]
            AND NOT p.prosecdef AND p.args = 'tags text[], texts text[], pattern text') THEN
        shape := format('core.tags_hold is %s returning %s, volatility %s, strict %s, parallel %s, settings %s, security definer %s, '
            'of (%s), where it is PL/pgSQL returning boolean, IMMUTABLE, not STRICT, PARALLEL SAFE, with search_path = pg_catalog, '
            'pg_temp, as its caller, of (tags text[], texts text[], pattern text)',
            p.lanname, p.prorettype::regtype, p.provolatile, p.proisstrict, p.proparallel, coalesce(p.proconfig::text, 'none'),
            p.prosecdef, p.args);
    END IF;
    -- The pattern each CHECK passes, its last argument, a literal of the call: the three pass one.
    patterns := ARRAY(
        SELECT (regexp_match(pg_get_expr(k.conbin, k.conrelid), 'core\.tags_hold\([^'']*''((?:[^'']|'''')*)''::text\)'))[1]
          FROM pg_constraint k
         WHERE k.contype = 'c' AND k.connamespace = 'core'::regnamespace
           AND k.conname IN ('passages_tags_hold_chk', 'documents_tags_hold_chk', 'memories_tags_hold_chk')
         ORDER BY k.conname);
    IF cardinality(patterns) = 3 AND (SELECT count(DISTINCT x) FROM unnest(patterns) AS x) = 1 AND patterns[1] IS NOT NULL THEN
        pattern := replace(patterns[1], '''''', '''');
    ELSE
        called := format('the three CHECKs pass %s, where they pass one pattern', coalesce(patterns::text, 'none'));
    END IF;

    ------------------------------------------------------------------------------------------- 2. its pin
    -- In a schema of shadows, a ~(text, text) answering false, before pg_catalog on the caller's path; and a domain pg_temp.text, which
    -- a path that does not name pg_temp searches first for types: the function answers as itself under each, where a twin of its body
    -- made without the pin, the control, answers what the shadow says or is refused by the domain. Undone at once: the cases below run
    -- under the file's own path.
    IF p.lanname = 'plpgsql' AND pattern IS NOT NULL THEN
        CREATE SCHEMA tags_hold_shadow;
        CREATE FUNCTION tags_hold_shadow.matched(text, text) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT false';
        CREATE OPERATOR tags_hold_shadow.~ (LEFTARG = text, RIGHTARG = text, FUNCTION = tags_hold_shadow.matched);
        EXECUTE format('CREATE FUNCTION pg_temp.tags_hold_unpinned(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS %L', p.args, p.prosrc);
        PERFORM set_config('search_path', 'tags_hold_shadow, pg_catalog, pg_temp', true);
        pinned_first := core.tags_hold(ARRAY[bo], ARRAY['Met ' || ada || '.'], pattern);
        twin_first := pg_temp.tags_hold_unpinned(ARRAY[bo], ARRAY['Met ' || ada || '.'], pattern);
        PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
        DROP FUNCTION pg_temp.tags_hold_unpinned(text[], text[], text);
        DROP OPERATOR tags_hold_shadow.~ (text, text);
        DROP FUNCTION tags_hold_shadow.matched(text, text);
        DROP SCHEMA tags_hold_shadow;
        CREATE DOMAIN pg_temp.text AS pg_catalog.text CHECK (VALUE = 'shadow');
        EXECUTE format('CREATE FUNCTION pg_temp.tags_hold_untyped(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS %L', p.args, p.prosrc);
        -- The function was compiled at its first call above, its variables' types resolved then; and the twin at its CREATE, by
        -- PL/pgSQL's validator, under the file's path. A change to each one's row, which this makes and leaves as it was, has it
        -- compiled again at its next call, under the path that call is made in.
        ALTER FUNCTION core.tags_hold(pg_catalog.text[], pg_catalog.text[], pg_catalog.text) COST 100;
        ALTER FUNCTION pg_temp.tags_hold_untyped(pg_catalog.text[], pg_catalog.text[], pg_catalog.text) COST 100;
        PERFORM set_config('search_path', 'pg_catalog', true);
        BEGIN
            typed := core.tags_hold(ARRAY[ada], ARRAY['Met ' || ada || '.'], pattern);
        EXCEPTION WHEN check_violation THEN
            typed := NULL;
        END;
        BEGIN
            twin_typed := pg_temp.tags_hold_untyped(ARRAY[ada], ARRAY['Met ' || ada || '.'], pattern)::pg_catalog.text;
        EXCEPTION WHEN check_violation THEN
            twin_typed := 'refused by the domain';
        END;
        PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
        DROP FUNCTION pg_temp.tags_hold_untyped(pg_catalog.text[], pg_catalog.text[], pg_catalog.text);
        DROP DOMAIN pg_temp.text;
        -- And compiled again at its next call, under the file's path: a function the domain reached, the pin gone, would otherwise
        -- keep the dropped type and fail every call below rather than answer it.
        ALTER FUNCTION core.tags_hold(text[], text[], text) COST 100;
        IF pinned_first IS DISTINCT FROM false OR twin_first IS DISTINCT FROM true OR typed IS DISTINCT FROM true
           OR twin_typed IS DISTINCT FROM 'refused by the domain' THEN
            shadowed := format('with tags_hold_shadow named before pg_catalog, a text naming a tag its tags lack is %s to the function '
                'and %s to the twin of its body made without the pin, where the function is false and the twin, which the shadow '
                'reaches, true; and under a path that does not name pg_temp, with a domain pg_temp.text made, the function is %s, '
                'where it is true, and the twin %s, where the domain is its variables'' type and refuses',
                coalesce(pinned_first::text, 'NULL'), coalesce(twin_first::text, 'NULL'), coalesce(typed::text, 'NULL'),
                coalesce(twin_typed, 'NULL'));
        END IF;
    END IF;
    failures := failures || nullif(concat_ws('; and ', shape, called, shadowed), '');

    ------------------------------------------------------------------------------------------- 3. its answers
    IF pattern IS NOT NULL THEN
        FOR c IN SELECT * FROM (VALUES
            -- No tag, and a tag held or not.
            ('a text naming no tag, no tags', '{}'::text[], ARRAY['The minutes.'], true),
            ('the empty text', '{}'::text[], ARRAY[''], true),
            ('no text', '{}'::text[], '{}'::text[], true),
            ('a person''s tag, held', ARRAY[ada], ARRAY['Met ' || ada || '.'], true),
            ('a person''s tag, not held', '{}'::text[], ARRAY['Met ' || ada || '.'], false),
            ('a person''s tag, another person''s held', ARRAY[bo], ARRAY['Met ' || ada || '.'], false),
            ('an organization''s tag, held', ARRAY[acme], ARRAY[acme || ' reports.'], true),
            ('an organization''s tag, not held', ARRAY[ada], ARRAY[acme || ' reports.'], false),
            ('an e-mail''s tag, not held', ARRAY[ada], ARRAY['Write to ' || mail], false),
            ('tags beyond what the texts name', ARRAY[ada, bo, acme], ARRAY['Met ' || ada || '.'], true),
            -- Found wherever it stands.
            ('at the start', ARRAY[bo], ARRAY[ada || ' met ' || bo], false),
            ('at the end', ARRAY[bo], ARRAY[bo || ' met ' || ada], false),
            ('inside a word', ARRAY[bo], ARRAY['x' || ada || 'y'], false),
            ('beside a held one, no space between', ARRAY[bo], ARRAY[bo || ada], false),
            ('after the placeholder', ARRAY[bo], ARRAY['[REDACTED]' || ada], false),
            ('inside a JSON document''s text', ARRAY[bo], ARRAY[jsonb_build_object('title', 'The chair', 'parties', jsonb_build_array(jsonb_build_object('tag', ada)))::text], false),
            ('a JSON document''s key', ARRAY[bo], ARRAY[jsonb_build_object(ada, 'chair')::text], false),
            ('in the second text', ARRAY[bo], ARRAY[bo || ' met.', 'And ' || ada || '.'], false),
            ('in the second text, held', ARRAY[bo, ada], ARRAY[bo || ' met.', 'And ' || ada || '.'], true),
            ('twice, held', ARRAY[ada], ARRAY[ada || ' and ' || ada], true),
            ('after a character outside the basic plane', ARRAY[bo], ARRAY[chr(128512) || ada], false),
            ('after a character outside the basic plane, held', ARRAY[ada], ARRAY[chr(128512) || ada || chr(128512) || ada], true),
            ('a hundred, each held', hundred, ARRAY[array_to_string(hundred, ' ')], true),
            ('a hundred, the last not held', hundred[1:99], ARRAY[array_to_string(hundred, ' ')], false),
            -- A tag form that is no strict tag of an identity names nobody, and is never asked.
            ('a value''s tag', '{}'::text[], ARRAY['Paid ' || amount], true),
            ('a card''s tag', '{}'::text[], ARRAY['Paid by ' || card], true),
            ('a pending person', '{}'::text[], ARRAY['Who is ' || pending || '?'], true),
            ('the placeholder', '{}'::text[], ARRAY['Met [REDACTED].'], true),
            ('a tag whose hex is in capitals', '{}'::text[], ARRAY['[PERSON_' || repeat('A', 16) || ']'], true),
            ('a tag of 15 hex', '{}'::text[], ARRAY['[PERSON_' || repeat('a', 15) || ']'], true),
            ('a tag of 17 hex', '{}'::text[], ARRAY['[PERSON_' || repeat('a', 17) || ']'], true),
            ('a tag of a type gbtag has not', '{}'::text[], ARRAY['[SALARY_' || repeat('a', 16) || ']'], true),
            ('a tag in lower case', '{}'::text[], ARRAY['[person_' || repeat('a', 16) || ']'], true),
            ('a tag whose bracket the masker escaped', '{}'::text[], ARRAY[chr(10214) || 'PERSON_' || repeat('a', 16) || ']'], true),
            -- An element of the tags that is no one tag, whole, holds none: written out of the text, it would cut a tag in two.
            ('a part of a tag among the tags, the tag not held', ARRAY[repeat('a', 16)], ARRAY['Met ' || ada || '.'], false),
            ('two tags written as one element, the text naming both', ARRAY[ada || bo], ARRAY['Met ' || ada || bo || '.'], false),
            -- SQL's NULL.
            ('a NULL text, skipped', ARRAY[ada], ARRAY[NULL, 'Met ' || ada || '.'], true),
            ('a NULL list of texts', '{}'::text[], NULL::text[], true),
            ('a NULL list of tags, a text naming none', NULL::text[], ARRAY['The minutes.'], true),
            ('a NULL list of tags, a text naming one', NULL::text[], ARRAY['Met ' || ada || '.'], false),
            ('a NULL element of the tags beside the one named', ARRAY[NULL, ada], ARRAY['Met ' || ada || '.'], true),
            ('a NULL element of the tags alone', ARRAY[NULL::text], ARRAY['Met ' || ada || '.'], false),
            ('a tag in the second text, NULL the first', ARRAY[bo], ARRAY[NULL, ada], false)
        ) AS v(what, tags, texts, want)
        LOOP
            BEGIN
                got := core.tags_hold(c.tags, c.texts, pattern);
                failures := failures || CASE WHEN got IS DISTINCT FROM c.want
                    THEN format('%s: core.tags_hold is %s, where it is %s', c.what, coalesce(got::text, 'NULL'), c.want::text) END;
            EXCEPTION WHEN OTHERS THEN
                failures := failures || format('%s: core.tags_hold raised %s (%s), where it is %s', c.what, SQLERRM, SQLSTATE, c.want::text);
            END;
        END LOOP;
        -- And a pattern no CHECK passes: none, and one that matches the empty string, each read as finding no tag it can vouch for.
        BEGIN
            got := core.tags_hold(ARRAY[ada], ARRAY['Met ' || ada || '.'], NULL);
            failures := failures || CASE WHEN got IS DISTINCT FROM false THEN format('a NULL pattern: core.tags_hold is %s, where it is false', coalesce(got::text, 'NULL')) END;
            got := core.tags_hold(ARRAY[ada], ARRAY['Met ' || ada || '.'], 'x*');
            failures := failures || CASE WHEN got IS DISTINCT FROM false THEN format('a pattern of the empty string: core.tags_hold is %s, where it is false', coalesce(got::text, 'NULL')) END;
        EXCEPTION WHEN OTHERS THEN
            failures := failures || format('a pattern no CHECK passes: core.tags_hold raised %s (%s)', SQLERRM, SQLSTATE);
        END;
    END IF;

    cases := cardinality(failures);
    failures := array_remove(failures, NULL);
    -- The count of what the file held, so that a loop over nothing cannot pass: the function's form, its callers' pattern and its pin,
    -- one; its 43 answers; the two patterns no CHECK passes.
    IF cases <> 1 + 43 + 2 THEN
        failures := failures || format('the file held %s cases, where it holds %s', cases, 1 + 43 + 2);
    END IF;
    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'tags-hold.sql: % of % case(s) disagree with the tags'' holding as this schema holds it:\n  %',
            cardinality(failures), cases, array_to_string(failures, E'\n  ');
    END IF;
    RAISE NOTICE 'tags-hold.sql: % cases, each as the schema holds a row''s tags to its texts, and its pin seen red in a twin', cases;
END $do$;

ROLLBACK;
