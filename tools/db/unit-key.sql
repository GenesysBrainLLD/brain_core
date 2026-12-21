-- core.ascending_set(jsonb), the one form of a record's unit key's participants (services/core/db/ascending_set.sql), and memories_unit_key_chk,
-- which calls it and holds the key's bounds: held to their form, to the function's pinned path, against twins made without it, and to their answers,
-- by calling the function and by writing rows.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/unit-key.sql
-- Run by tools/db/check.ts against the schema it has just installed. EVERY ASSERTION HERE RAISES, as in verify.sql, each failure collected first and
-- their count held. What it makes is rolled back. services/core/src/repositories/documentStores.test.ts writes the stores' rows through every other
-- constraint; tools/db/value-subjects.sql holds a value's 16 subjects and its 17.
-- @lesson -- a unit key whose participants are a list in its writer's order is two keys of one unit, and one with no bound of its own is cut by its
-- writer or refused by no rule a reader can name; and a function a CHECK calls fails silently where it answers NULL or admits what it should refuse.

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone; the shadows below are set for a window each, and closed.
SET LOCAL search_path TO pg_catalog, pg_temp;

-- A row of core.memories with `key` for its unit key and `tags` and `keys` for its handles, of the document, the passage and the write the
-- file writes below, rolled back by a private SQLSTATE: 'admitted', or the name of the CHECK that refused it.
CREATE FUNCTION pg_temp.unit_key_row(key jsonb, tags text[], keys text[] DEFAULT '{}') RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    got text;
    cname text;
BEGIN
    BEGIN
        INSERT INTO core.memories (project_id, cluster_id, memory_id, owner_kind, owner_id, memory_type, type_version, document_id,
                                   document_version, source_fingerprint, passage_ordinal, erasure_mark, unit_key, tags, erasure_keys, tier3_ns)
        VALUES ('prj-unit-key', 'space-unit-key', repeat('a', 32), 'subject', 'writer-unit-key', 'event', 1, 'doc_' || repeat('a', 32),
                1, repeat('f', 64), 1, 0, key, tags, keys, repeat('a', 16));
        got := 'admitted';
        RAISE SQLSTATE 'UK001';
    EXCEPTION
        WHEN SQLSTATE 'UK001' THEN NULL;
        WHEN check_violation THEN
            GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME;
            got := cname;
    END;
    RETURN got;
END $f$;

DO $do$
DECLARE
    fn constant regprocedure := to_regprocedure('core.ascending_set(jsonb)');
    -- A person's tag by its number, as the cases below name them, and an erasure key of a person left in clear.
    clear constant text := 'ek1_' || repeat('c', 64);
    p record;
    c record;
    got boolean;
    row_got text;
    shape text;
    shadowed text;
    pinned_order boolean;
    twin_order boolean;
    pinned_typed boolean;
    twin_typed boolean;
    en_us name;
    pinned_collated boolean;
    twin_collated boolean;
    failures text[] := '{}';
    cases integer;
BEGIN
    IF fn IS NULL THEN
        RAISE EXCEPTION 'unit-key.sql: core.ascending_set(jsonb) is not installed';
    END IF;

    ------------------------------------------------------------------------------------------- 1. its form
    SELECT l.lanname, x.prorettype, x.provolatile, x.proisstrict, x.proparallel, x.proconfig, x.prosecdef, x.prosrc,
           pg_get_function_arguments(x.oid) AS args
      INTO p FROM pg_proc x JOIN pg_language l ON l.oid = x.prolang WHERE x.oid = fn;
    IF NOT (p.lanname = 'plpgsql' AND p.prorettype = 'boolean'::regtype AND p.provolatile = 'i' AND p.proisstrict
            AND p.proparallel = 's' AND p.proconfig IS NOT DISTINCT FROM '{"search_path=pg_catalog, pg_temp"}'::text[]
            AND NOT p.prosecdef AND p.args = 'list jsonb') THEN
        shape := format('core.ascending_set is %s returning %s, volatility %s, strict %s, parallel %s, settings %s, security definer %s, '
            'of (%s), where it is PL/pgSQL returning boolean, IMMUTABLE, STRICT, PARALLEL SAFE, with search_path = pg_catalog, pg_temp, '
            'as its caller, of (list jsonb)', p.lanname, p.prorettype::regtype, p.provolatile, p.proisstrict, p.proparallel,
            coalesce(p.proconfig::text, 'none'), p.prosecdef, p.args);
    END IF;

    ------------------------------------------------------------------------------------------- 2. its pin
    -- What the pin is for, in the same case: in a schema of shadows a caller's path names before pg_catalog, a >(text, text) answering
    -- true, which the body's comparison of two elements would take, and a jsonb_typeof(jsonb) answering 'array', which its check of
    -- each element would. A twin of the body made without the pin, the control, is first called under its shadow, its plans made there,
    -- and answers what the shadow says; the function answers as itself. Undone at once: the cases below run under the file's path.
    IF p.lanname = 'plpgsql' THEN
        CREATE SCHEMA unit_key_shadow;
        CREATE FUNCTION unit_key_shadow.always(text, text) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT true';
        CREATE OPERATOR unit_key_shadow.> (LEFTARG = text, RIGHTARG = text, FUNCTION = unit_key_shadow.always);
        EXECUTE format('CREATE FUNCTION pg_temp.ascending_set_ordered(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                       p.args, p.prosrc);
        PERFORM set_config('search_path', 'unit_key_shadow, pg_catalog, pg_temp', true);
        pinned_order := core.ascending_set('["b", "a"]');
        twin_order := pg_temp.ascending_set_ordered('["b", "a"]');
        PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
        DROP FUNCTION pg_temp.ascending_set_ordered(jsonb);
        DROP OPERATOR unit_key_shadow.> (text, text);
        DROP FUNCTION unit_key_shadow.always(text, text);

        CREATE FUNCTION unit_key_shadow.jsonb_typeof(jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$SELECT 'array'$$;
        EXECUTE format('CREATE FUNCTION pg_temp.ascending_set_typed(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                       p.args, p.prosrc);
        PERFORM set_config('search_path', 'unit_key_shadow, pg_catalog, pg_temp', true);
        pinned_typed := core.ascending_set('["a", "b"]');
        twin_typed := pg_temp.ascending_set_typed('["a", "b"]');
        PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
        DROP FUNCTION pg_temp.ascending_set_typed(jsonb);
        DROP FUNCTION unit_key_shadow.jsonb_typeof(jsonb);

        -- The collation: the cluster's libc collation of en_US, under its first name of the three a system's locales give it.
        SELECT coll.collname INTO en_us FROM pg_collation coll
         WHERE coll.collprovider = 'c' AND coll.collname IN ('en_US.utf8', 'en_US.UTF-8', 'en_US')
           AND coll.collencoding IN (-1, (SELECT db.encoding FROM pg_database db WHERE db.datname = current_database()))
         ORDER BY coll.collname LIMIT 1;
        IF en_us IS NOT NULL THEN
            EXECUTE format('CREATE COLLATION unit_key_shadow."C" FROM pg_catalog.%I', en_us);
            EXECUTE format('CREATE FUNCTION pg_temp.ascending_set_collated(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                           p.args, p.prosrc);
            PERFORM set_config('search_path', 'unit_key_shadow, pg_catalog, pg_temp', true);
            pinned_collated := core.ascending_set('["B", "a"]');
            twin_collated := pg_temp.ascending_set_collated('["B", "a"]');
            PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
            DROP FUNCTION pg_temp.ascending_set_collated(jsonb);
            DROP COLLATION unit_key_shadow."C";
        END IF;
        DROP SCHEMA unit_key_shadow;
        IF pinned_order IS DISTINCT FROM false OR twin_order IS DISTINCT FROM true OR pinned_typed IS DISTINCT FROM true
           OR twin_typed IS DISTINCT FROM false OR pinned_collated IS DISTINCT FROM true OR twin_collated IS DISTINCT FROM false THEN
            shadowed := format('with unit_key_shadow named before pg_catalog, a list in descending order is %s to the function and %s to '
                'the twin of its body made without the pin, where it is false and true; a list of strings under a jsonb_typeof '
                'that answers array %s and %s, where it is true and false; and ["B", "a"] under a collation "C" made from %s %s and %s, '
                'where it is true and false', coalesce(pinned_order::text, 'NULL'), coalesce(twin_order::text, 'NULL'),
                coalesce(pinned_typed::text, 'NULL'), coalesce(twin_typed::text, 'NULL'),
                coalesce(quote_ident(en_us), 'no libc collation of en_US, which the cluster lacks'), coalesce(pinned_collated::text, 'NULL'),
                coalesce(twin_collated::text, 'NULL'));
        END IF;
    END IF;
    failures := failures || nullif(concat_ws('; and ', shape, shadowed), '');

    ------------------------------------------------------------------------------------------- 3. its answers
    FOR c IN SELECT * FROM (VALUES
        -- SQL's NULL, which a CHECK passes, and which memories_unit_key_chk never hands it; and every document that is no array.
        ('SQL''s NULL', NULL::jsonb, NULL::boolean),
        ('JSON''s null', 'null', false),
        ('an object', '{"a": "b"}', false),
        ('a string', '"a"', false),
        ('a number', '1', false),
        -- The empty set, a unit of no participant; one element; two in their order.
        ('the empty array', '[]', true),
        ('one string', '["a"]', true),
        ('two strings in their order', '["a", "b"]', true),
        ('two strings out of it', '["b", "a"]', false),
        ('a string twice', '["a", "a"]', false),
        ('a string twice, last', '["a", "b", "b"]', false),
        ('the first after the second, three', '["a", "c", "b"]', false),
        -- An element that is no string.
        ('a number among strings', '["a", 1]', false),
        ('a number alone', '[1]', false),
        ('JSON''s null as an element', '[null]', false),
        ('an array as an element', '[["a"]]', false),
        ('an object as an element', '[{"a": "b"}]', false),
        -- The order is the code points', never the database's collation: B before a, a tag before a key, a prefix before what
        -- follows it, and outside ASCII as the code points go, which UTF-8's bytes keep.
        ('B before a, as their code points', '["B", "a"]', true),
        ('a before B', '["a", "B"]', false),
        ('a person''s tag before an erasure key', jsonb_build_array('[PERSON_' || repeat('a', 16) || ']', clear), true),
        ('an erasure key before a person''s tag', jsonb_build_array(clear, '[PERSON_' || repeat('a', 16) || ']'), false),
        ('a prefix before its continuation', '["ab", "abc"]', true),
        ('a continuation before its prefix', '["abc", "ab"]', false),
        ('z before a letter outside ASCII', jsonb_build_array('z', chr(233)), true),
        ('a letter outside ASCII before z', jsonb_build_array(chr(233), 'z'), false),
        ('a character of the BMP before one past it', jsonb_build_array(chr(65533), chr(128512)), true),
        -- A key's participants as a writer writes them: sixteen persons in their order, and the same with two swapped.
        ('sixteen persons in their order', (SELECT jsonb_agg('[PERSON_' || lpad(to_hex(n), 16, '0') || ']' ORDER BY n) FROM generate_series(1, 16) AS g(n)), true),
        ('sixteen persons, two swapped', (SELECT jsonb_agg('[PERSON_' || lpad(to_hex(CASE n WHEN 7 THEN 8 WHEN 8 THEN 7 ELSE n END), 16, '0') || ']' ORDER BY n)
            FROM generate_series(1, 16) AS g(n)), false)
    ) AS v(what, list, want)
    LOOP
        BEGIN
            got := core.ascending_set(c.list);
            failures := failures || CASE WHEN got IS DISTINCT FROM c.want
                THEN format('%s: core.ascending_set is %s, where it is %s', c.what, coalesce(got::text, 'NULL'), coalesce(c.want::text, 'NULL')) END;
        EXCEPTION WHEN OTHERS THEN
            failures := failures || format('%s: core.ascending_set raised %s (%s), where it is %s', c.what, SQLERRM, SQLSTATE,
                coalesce(c.want::text, 'NULL'));
        END;
    END LOOP;

    ------------------------------------------------------------------------------------------- 4. the unit key's CHECK
    -- The rows a record of a document needs: its project, its Space, its type, its document at its third stage under the project's
    -- mark 0, with its coverage of no table and its records' residue, its passage, and the write it names. The keys and the checks at
    -- the COMMIT never run: the file rolls back.
    INSERT INTO core.users (subject) VALUES ('owner-unit-key');
    INSERT INTO core.projects (project_id, owner_id, project_name) VALUES ('prj-unit-key', 'owner-unit-key', 'TEST unit key');
    INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES ('prj-unit-key', 'space-unit-key', 'TEST Space');
    INSERT INTO core.record_types (project_id, type_name, version, origin, description, fields, unit_key, succession, subject)
        VALUES ('prj-unit-key', 'event', 1, 'declared', 'TEST an event.', '[{"name": "name", "type": "string", "description": "its name", "required": false}]',
                '["name"]', 'each', '[["name"]]');
    INSERT INTO core.documents (project_id, cluster_id, document_id, owner_kind, owner_id, source_doc, received_version, version, stage,
                                version_at, version_ticket, speaker, source, source_fingerprint, erasure_mark, records_mark, coverage, records_residue, brief_residue)
        VALUES ('prj-unit-key', 'space-unit-key', 'doc_' || repeat('a', 32), 'subject', 'writer-unit-key', 'pdf_' || repeat('a', 16),
                1, 1, 3, now(), 1, 'person', 'document', repeat('f', 64), '{1,3,0}', 0, '{}',
                '{"sections": 1, "unread": 0, "saturated": 0, "beyondBound": 0, "refused": 0, "tooLong": 0, "dropped": 0, "typesAtBound": 0, "typesRefused": {}}',
                '{"unread": 0, "dropped": 0, "tooLong": 0, "bare": 0, "cut": 0, "said": 0}');
    INSERT INTO core.passages (project_id, document_id, version, ordinal, page, text, is_table, space_key)
        VALUES ('prj-unit-key', 'doc_' || repeat('a', 32), 1, 1, 1, 'TEST a passage.', false, md5('prj-unit-key/space-unit-key'));
    INSERT INTO core.tier3_namespaces (project_id, ns, owner_kind, cluster_id, memory_id, masked_by)
        VALUES ('prj-unit-key', repeat('a', 16), 'family', 'space-unit-key', repeat('a', 32), 'TEST');
    -- The measure, by the CHECK's own sums: the participants' text, as jsonb writes it, and the array of the fields' values'. One
    -- participant's is 29 bytes, ["<25>"]; one value's 4 bytes more than its text, ["<text>"]; no participant's, [], 2.
    FOR c IN SELECT * FROM (VALUES
        -- The participants: in their order, each once, each a handle of the row, tags and erasure keys alike.
        ('two persons in their order', jsonb_build_array('event', jsonb_build_array('[PERSON_0000000000000001]', '[PERSON_0000000000000002]'), '{}'::jsonb),
            ARRAY['[PERSON_0000000000000001]', '[PERSON_0000000000000002]'], '{}'::text[], 'admitted'),
        ('two persons out of their order', jsonb_build_array('event', jsonb_build_array('[PERSON_0000000000000002]', '[PERSON_0000000000000001]'), '{}'::jsonb),
            ARRAY['[PERSON_0000000000000001]', '[PERSON_0000000000000002]'], '{}'::text[], 'memories_unit_key_chk'),
        ('a person twice', jsonb_build_array('event', jsonb_build_array('[PERSON_0000000000000001]', '[PERSON_0000000000000001]'), '{}'::jsonb),
            ARRAY['[PERSON_0000000000000001]'], '{}'::text[], 'memories_unit_key_chk'),
        -- A person in clear, by an erasure key: a person's tag no handle names is refused by memories_tags_hold_chk, first by name, the
        -- unit key being one of the record's texts.
        ('a person in clear no handle of the row names', jsonb_build_array('event', jsonb_build_array('ek1_' || repeat('e', 64)), '{}'::jsonb),
            ARRAY['[PERSON_0000000000000001]'], ARRAY[clear], 'memories_unit_key_chk'),
        ('a person''s tag and an erasure key, in their order', jsonb_build_array('event', jsonb_build_array('[PERSON_0000000000000001]', clear), '{}'::jsonb),
            ARRAY['[PERSON_0000000000000001]'], ARRAY[clear], 'admitted'),
        ('an erasure key before a person''s tag', jsonb_build_array('event', jsonb_build_array(clear, '[PERSON_0000000000000001]'), '{}'::jsonb),
            ARRAY['[PERSON_0000000000000001]'], ARRAY[clear], 'memories_unit_key_chk'),
        ('no participant', jsonb_build_array('event', '[]'::jsonb, '{}'::jsonb), '{}'::text[], '{}'::text[], 'admitted'),
        ('a participant that is no string', jsonb_build_array('event', '[1]'::jsonb, '{}'::jsonb), '{}'::text[], '{}'::text[], 'memories_unit_key_chk'),
        -- The fields: at most 64, each named as a field of the catalog is.
        ('64 fields', jsonb_build_array('event', '[]'::jsonb, (SELECT jsonb_object_agg('f' || n, 'v') FROM generate_series(1, 64) AS g(n))),
            '{}'::text[], '{}'::text[], 'admitted'),
        ('65 fields', jsonb_build_array('event', '[]'::jsonb, (SELECT jsonb_object_agg('f' || n, 'v') FROM generate_series(1, 65) AS g(n))),
            '{}'::text[], '{}'::text[], 'memories_unit_key_chk'),
        ('a field''s name of 63 characters', jsonb_build_array('event', '[]'::jsonb, jsonb_build_object('f' || repeat('x', 62), 'v')),
            '{}'::text[], '{}'::text[], 'admitted'),
        ('a field''s name of 64 characters', jsonb_build_array('event', '[]'::jsonb, jsonb_build_object('f' || repeat('x', 63), 'v')),
            '{}'::text[], '{}'::text[], 'memories_unit_key_chk'),
        ('a field''s name in capitals', jsonb_build_array('event', '[]'::jsonb, '{"Name": "v"}'::jsonb), '{}'::text[], '{}'::text[], 'memories_unit_key_chk'),
        ('a field''s name with a digit first', jsonb_build_array('event', '[]'::jsonb, '{"1st": "v"}'::jsonb), '{}'::text[], '{}'::text[], 'memories_unit_key_chk'),
        -- The bound: 2,048 bytes of the participants and the values, [] and ["<2042>"] at it.
        ('2,048 bytes, a value of 2,042', jsonb_build_array('event', '[]'::jsonb, jsonb_build_object('name', repeat('x', 2042))),
            '{}'::text[], '{}'::text[], 'admitted'),
        ('2,049 bytes, a value of 2,043', jsonb_build_array('event', '[]'::jsonb, jsonb_build_object('name', repeat('x', 2043))),
            '{}'::text[], '{}'::text[], 'memories_unit_key_chk'),
        ('2,048 bytes in 1,021 characters of two bytes', jsonb_build_array('event', '[]'::jsonb, jsonb_build_object('name', repeat(chr(233), 1021))),
            '{}'::text[], '{}'::text[], 'admitted'),
        ('2,049 bytes in 1,022 characters, one of one byte', jsonb_build_array('event', '[]'::jsonb, jsonb_build_object('name', repeat(chr(233), 1021) || 'x')),
            '{}'::text[], '{}'::text[], 'memories_unit_key_chk'),
        ('2,048 bytes with a participant, a value of 2,015', jsonb_build_array('event', jsonb_build_array('[PERSON_0000000000000001]'),
            jsonb_build_object('name', repeat('x', 2015))), ARRAY['[PERSON_0000000000000001]'], '{}'::text[], 'admitted'),
        ('2,049 bytes with a participant, a value of 2,016', jsonb_build_array('event', jsonb_build_array('[PERSON_0000000000000001]'),
            jsonb_build_object('name', repeat('x', 2016))), ARRAY['[PERSON_0000000000000001]'], '{}'::text[], 'memories_unit_key_chk'),
        ('2,048 bytes in two values, 1,020 and 1,018', jsonb_build_array('event', '[]'::jsonb, jsonb_build_object('a', repeat('x', 1020), 'b', repeat('y', 1018))),
            '{}'::text[], '{}'::text[], 'admitted'),
        ('2,048 bytes beside a field''s name of 63 characters, which the bound does not count', jsonb_build_array('event', '[]'::jsonb,
            jsonb_build_object('f' || repeat('x', 62), repeat('x', 2042))), '{}'::text[], '{}'::text[], 'admitted'),
        ('2,057 bytes as written, 2,048 by the measure, [REDACTED] one byte', jsonb_build_array('event', '[]'::jsonb,
            jsonb_build_object('name', repeat('x', 2041) || '[REDACTED]')), '{}'::text[], '{}'::text[], 'admitted'),
        ('2,049 by the measure, [REDACTED] one byte', jsonb_build_array('event', '[]'::jsonb,
            jsonb_build_object('name', repeat('x', 2042) || '[REDACTED]')), '{}'::text[], '{}'::text[], 'memories_unit_key_chk'),
        ('2,049 by the measure, a [REDACTED] cut short counted as it is', jsonb_build_array('event', '[]'::jsonb,
            jsonb_build_object('name', repeat('x', 2034) || '[REDACTE]')), '{}'::text[], '{}'::text[], 'memories_unit_key_chk')
    ) AS v(what, key, tags, keys, want)
    LOOP
        BEGIN
            row_got := pg_temp.unit_key_row(c.key, c.tags, c.keys);
            failures := failures || CASE WHEN row_got IS DISTINCT FROM c.want
                THEN format('%s: the row is %s, where it is %s', c.what, coalesce(row_got, 'NULL'), c.want) END;
        EXCEPTION WHEN OTHERS THEN
            failures := failures || format('%s: the row raised %s (%s), where it is %s', c.what, SQLERRM, SQLSTATE, c.want);
        END;
    END LOOP;

    cases := cardinality(failures);
    failures := array_remove(failures, NULL);
    -- The count of what the file held, so that a loop over nothing cannot pass: the function's form and its pin, one; its 28 answers;
    -- the CHECK's 25 rows.
    IF cases <> 1 + 28 + 25 THEN
        failures := failures || format('the file held %s cases, where it holds %s', cases, 1 + 28 + 25);
    END IF;
    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'unit-key.sql: % of % case(s) disagree with the unit key as this schema holds it:\n  %',
            cardinality(failures), cases, array_to_string(failures, E'\n  ');
    END IF;
    RAISE NOTICE 'unit-key.sql: % cases, each as the schema holds a unit key, and its pin seen red in a twin', cases;
END $do$;

ROLLBACK;
