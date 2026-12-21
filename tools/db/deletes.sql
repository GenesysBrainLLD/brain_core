-- A project's delete reaches each ordinary table that holds its id through a chain of cascading keys, and is performed on seven; and no
-- delete a cascade takes turns on the order of Postgres's triggers.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/deletes.sql
-- Run by tools/db/check.ts on the schema it installed. EVERY ASSERTION RAISES, as in verify.sql and identity.sql. The
-- catalog records no delete action (catalog.sql), so the blocks below perform each one: a project's delete that leaves a row behind
-- reports an erasure that did not happen, and a row with a NULL in a key of its chain escapes the key unseen by the delete, so NOT NULL
-- is read in the catalog; and
-- @lesson -- a key NO ACTION checked at the end of its statement, between two tables one cascade takes, fails or passes a delete by
-- the names of two triggers, so it is refused unless the COMMIT checks it, by table, not by row, for a cascade added anywhere moves
-- the depths.

\set ON_ERROR_STOP on

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an
-- exact type, made in a schema the database's path names, is chosen over pg_catalog's, and this file
-- counts and compares with them (tools/db/ownPath.test.ts). pg_temp last: it is never searched for a
-- function or an operator, and listed, it is searched after the catalog for a type or a relation.
SET search_path TO pg_catalog, pg_temp;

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

-- The tables of core that hold no project_id and a key to a table that does, and what the rule refuses of each, NULL when nothing: that it
-- hold one such key ON DELETE CASCADE and NOT NULL in every column, to a table the chain rule below holds to the project.
CREATE FUNCTION pg_temp.children() RETURNS TABLE (tbl text, refused text) LANGUAGE sql STABLE AS $f$
    SELECT c.relname::text,
           CASE WHEN NOT bool_or(f.confdeltype = 'c' AND NOT EXISTS (SELECT 1 FROM unnest(f.conkey) AS k(attnum)
                                                                       JOIN pg_attribute a ON a.attrelid = f.conrelid AND a.attnum = k.attnum
                                                                      WHERE NOT a.attnotnull))
                THEN format('core.%I: holds no project_id and no key, ON DELETE CASCADE and NOT NULL in every column, to a table that holds one', c.relname) END
      FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
      JOIN pg_constraint f ON f.conrelid = c.oid AND f.contype = 'f'
      JOIN pg_attribute pa ON pa.attrelid = f.confrelid AND pa.attname = 'project_id' AND NOT pa.attisdropped
     WHERE s.nspname = 'core' AND c.relkind = 'r'
       AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'project_id' AND NOT a.attisdropped)
     GROUP BY c.relname ORDER BY c.relname
$f$;

DO $cascade$
DECLARE
    pid         CONSTANT text := 'delete_cascade_probe';
    owner       CONSTANT text := 'delete_cascade_probe_owner';
    space       CONSTANT text := 'space_probe';
    incarnation CONSTANT uuid := '00000000-0000-4000-8000-0000000000c1';
    app         CONSTANT text := 'app_' || repeat('c', 24);
    key         CONSTANT text := 'key_' || repeat('c', 24);
    memory      CONSTANT text := repeat('c', 32);
    ns          CONSTANT text := repeat('c', 16);
    through     CONSTANT text[] := ARRAY['api_keys', 'entity_values', 'family_tier3_dictionaries', 'ingest_jobs', 'memories', 'memory_ids',
                                         'record_participants'];
    tbl         text;
    r           jsonb;
    n           bigint;
    deleted     boolean := false;
    failures    text[] := '{}';
    checked     text[] := '{}';
    children    text[] := '{}';
BEGIN
    ---------------------------------------------------------------------------------
    -- 4. From each table of core holding a project_id, a chain of keys to core.projects, read from the catalog: each key ON DELETE
    --    CASCADE, NOT NULL in every column and holding project_id to its parent's, so a project's delete takes the row. Only core.projects
    --    is out; core.release_audits and core.deletion_audits hold a project's id as project_ref, keyless on purpose, each line kept to its term.
    ---------------------------------------------------------------------------------
    FOR tbl IN
        SELECT c.relname FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
         WHERE s.nspname = 'core' AND c.relkind = 'r' AND c.relname <> 'projects'
           AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'project_id' AND NOT a.attisdropped)
         ORDER BY c.relname
    LOOP
        checked := checked || tbl;
        IF NOT EXISTS (
            WITH RECURSIVE up(rel) AS (
                SELECT format('core.%I', tbl)::regclass::oid
              UNION
                SELECT c.confrelid
                  FROM up JOIN pg_constraint c ON c.conrelid = up.rel AND c.contype = 'f' AND c.confdeltype = 'c'
                 WHERE NOT EXISTS (SELECT 1 FROM unnest(c.conkey) AS k(attnum)
                                     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
                                    WHERE NOT a.attnotnull)
                   AND EXISTS (SELECT 1 FROM unnest(c.conkey, c.confkey) AS k(own, parent)
                                 JOIN pg_attribute o ON o.attrelid = c.conrelid AND o.attnum = k.own
                                 JOIN pg_attribute p ON p.attrelid = c.confrelid AND p.attnum = k.parent
                                WHERE o.attname = 'project_id' AND p.attname = 'project_id')
            )
            SELECT 1 FROM up WHERE rel = 'core.projects'::regclass
        ) THEN
            failures := failures || format('core.%I: no chain of keys, each ON DELETE CASCADE, NOT NULL in every column and holding project_id to its parent''s, reaches core.projects', tbl);
        END IF;
    END LOOP;
    -- And every table that holds no project_id and a key to a table that does (pg_temp.children). Seen red in the same run, in a block
    -- rolled back, on a child whose key restricts and one whose key may be NULL, beside one the rule holds to its parent.
    failures := failures || ARRAY(SELECT c.refused FROM pg_temp.children() c WHERE c.refused IS NOT NULL);
    BEGIN
        CREATE TABLE core.cascade_child_held (app_id text PRIMARY KEY REFERENCES core.apps ON DELETE CASCADE);
        CREATE TABLE core.cascade_child_kept (app_id text PRIMARY KEY REFERENCES core.apps ON DELETE RESTRICT);
        CREATE TABLE core.cascade_child_null (id text PRIMARY KEY, app_id text REFERENCES core.apps ON DELETE CASCADE);
        children := ARRAY(SELECT c.tbl || CASE WHEN c.refused IS NULL THEN '' ELSE ' refused' END FROM pg_temp.children() c
                           WHERE c.tbl LIKE 'cascade\_child\_%' ORDER BY c.tbl);
        RAISE SQLSTATE 'DC001';
    EXCEPTION WHEN SQLSTATE 'DC001' THEN NULL;
    END;
    IF children IS DISTINCT FROM ARRAY['cascade_child_held', 'cascade_child_kept refused', 'cascade_child_null refused'] THEN
        failures := failures || format('the children''s rule was not seen red: it read %s', array_to_string(children, ', '));
    END IF;
    -- The chain rule's own control: the tables written below are among those it reads.
    IF NOT through <@ checked THEN
        failures := failures || format('the chain rule read %s and not all of %s', array_to_string(checked, ', '), array_to_string(through, ', '));
    END IF;

    ---------------------------------------------------------------------------------
    -- 5. And the delete. A row in each of these tables, with every parent row their keys
    --    need; the project deleted; none left.
    ---------------------------------------------------------------------------------
    INSERT INTO core.users (subject) VALUES (owner);
    INSERT INTO core.projects (project_id, incarnation_id, owner_id, project_name)
        VALUES (pid, incarnation, owner, 'Delete cascade probe');
    INSERT INTO core.clusters (project_id, cluster_id, cluster_name) VALUES (pid, space, 'Delete cascade Space');
    FOR tbl, r IN SELECT * FROM (VALUES
        ('apps', jsonb_build_object('app_id', app, 'project_id', pid, 'name', 'Probe', 'kind', 'agent', 'created_by', owner,
            'idempotency_key_digest', repeat('c', 64), 'request_fingerprint', repeat('c', 64))),
        ('api_keys', jsonb_build_object('key_id', key, 'project_id', pid, 'app_id', app, 'token_hash', repeat('c', 64),
            'client_key_jwk', jsonb_build_object('kty', 'EC', 'crv', 'P-256', 'x', repeat('A', 43), 'y', repeat('B', 43)),
            'client_key_thumbprint', '3X7yJP6IymVJFhWQxWH3o0jD90guycY158-lJ_ilXRA', 'space_ids', ARRAY[space], 'operations', ARRAY['search'],
            'held_by', owner, 'created_at', now(), 'expires_at', now() + interval '1 day', 'lineage_id', key,
            'idempotency_key_digest', repeat('c', 64), 'request_fingerprint', repeat('c', 64))),
        ('ingest_jobs', jsonb_build_object('job_id', 'job_' || memory, 'project_id', pid, 'cluster_id', space, 'memory_id', memory,
            'actor_kind', 'subject', 'actor_id', owner, 'owner_kind', 'subject', 'owner_id', owner, 'idempotency_key_digest', repeat('c', 64),
            'request_fingerprint', repeat('c', 64), 'project_incarnation_id', incarnation, 'state', 'queued', 'available_at', now(),
            'kind', 'stage', 'document_id', 'doc_' || memory, 'document_version', 1, 'stage', 1, 'receipt_ticket', 1)),
        ('memory_ids', jsonb_build_object('project_id', pid, 'cluster_id', space, 'memory_id', memory, 'owner_kind', 'subject',
            'owner_id', owner, 'slot_kind', 'memory', 'admitted_order', 1)),
        ('memories', jsonb_build_object('project_id', pid, 'cluster_id', space, 'memory_id', memory, 'owner_kind', 'subject',
            'owner_id', owner, 'memory_type', 'generic', 'tier3_ns', ns)),
        ('record_participants', jsonb_build_object('project_id', pid, 'cluster_id', space, 'memory_id', memory, 'ordinal', 1,
            'participant', '[PERSON_' || ns || ']', 'role', 'probe')),
        ('tier3_namespaces', jsonb_build_object('project_id', pid, 'ns', ns, 'owner_kind', 'family', 'cluster_id', space, 'memory_id', memory,
            'masked_by', 'probe')),
        -- A piece and a value of gbc/1's version, each of a length the store holds: a value 1,059 bytes, whatever it holds.
        ('family_tier3_dictionaries', jsonb_build_object('project_id', pid, 'ns', ns, 'piece', 1, 'piece_count', 1, 'cluster_id', space,
            'memory_id', memory, 'ciphertext', '\x01' || repeat('00', 124))),
        ('entity_identity', jsonb_build_object('project_id', pid, 'entity_id', ns, 'entity_class', 'name', 'entity_type', 'PERSON',
            'commitment', repeat('c', 64))),
        ('entity_values', jsonb_build_object('project_id', pid, 'cluster_id', space, 'entity_id', ns, 'ciphertext', '\x01' || repeat('00', 1058)))
    ) AS v(tbl, r) LOOP
        PERFORM pg_temp.write_row(tbl, r);
    END LOOP;
    FOREACH tbl IN ARRAY through LOOP
        EXECUTE format('SELECT count(*) FROM core.%I WHERE project_id = $1', tbl) INTO n USING pid;
        IF n <> 1 THEN
            failures := failures || format('core.%I: the fixture holds %s row(s) of the project, not 1', tbl, n);
        END IF;
    END LOOP;

    BEGIN
        DELETE FROM core.projects WHERE project_id = pid;
        deleted := true;
    EXCEPTION WHEN OTHERS THEN
        failures := failures || format('the delete of the project was refused: %s (%s)', SQLERRM, SQLSTATE);
    END;
    IF deleted THEN
        FOREACH tbl IN ARRAY through LOOP
            EXECUTE format('SELECT count(*) FROM core.%I WHERE project_id = $1', tbl) INTO n USING pid;
            IF n <> 0 THEN
                failures := failures || format('core.%I: %s row(s) of the project left after its delete', tbl, n);
            END IF;
        END LOOP;
    END IF;

    -- Every failure is reported before anything else runs: the block's writes go with it.
    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'deletes.sql: % disagreement(s) about the delete of a project:\n  %',
            cardinality(failures), array_to_string(failures, E'\n  ');
    END IF;

    ---------------------------------------------------------------------------------
    -- 6. The parents no key took leave too, so a later run starts where this one did.
    ---------------------------------------------------------------------------------
    DELETE FROM core.users WHERE subject = owner;
    SELECT (SELECT count(*) FROM core.projects WHERE project_id = pid) + (SELECT count(*) FROM core.clusters WHERE project_id = pid)
         + (SELECT count(*) FROM core.apps WHERE project_id = pid) INTO n;
    IF n <> 0 THEN RAISE EXCEPTION 'the probe left % row(s) of its project behind', n; END IF;
END
$cascade$;

-- The keys a cascade's delete checks, read from the catalog alone: each NO ACTION or RESTRICT key between two tables a root's
-- cascades take, or from one of them into the root, with every root it is of the kind under, and whether its delete check waits
-- for the COMMIT, which a RESTRICT key's never does; block 8 plants each kind. What it does not read: a table outside the cascades
-- that a cascade's ON DELETE SET NULL updates, whose NO ACTION or RESTRICT key into them a delete checks in trigger order too,
-- which set_null_keys reads.
CREATE FUNCTION pg_temp.cascade_keys()
RETURNS TABLE (key text, from_table text, to_table text, action text, at_commit boolean, roots text) LANGUAGE sql STABLE AS $f$
    WITH RECURSIVE edge AS (
        SELECT c.confrelid AS parent, c.conrelid AS child FROM pg_constraint c WHERE c.contype = 'f' AND c.confdeltype = 'c'
    ), taken (root, rel) AS (
        SELECT parent, child FROM edge
      UNION
        SELECT t.root, e.child FROM taken t JOIN edge e ON e.parent = t.rel
    )
    SELECT k.conname::text, k.conrelid::regclass::text, k.confrelid::regclass::text,
           CASE k.confdeltype WHEN 'a' THEN 'NO ACTION' ELSE 'RESTRICT' END,
           (SELECT bool_and(g.tginitdeferred) FROM pg_trigger g
             WHERE g.tgconstraint = k.oid AND g.tgrelid = k.confrelid
               AND g.tgfoid IN ('pg_catalog."RI_FKey_noaction_del"'::regproc, 'pg_catalog."RI_FKey_restrict_del"'::regproc)),
           string_agg(DISTINCT t.root::regclass::text, ', ' ORDER BY t.root::regclass::text)
      FROM pg_constraint k JOIN taken t ON t.rel = k.conrelid
     WHERE k.contype = 'f' AND k.confdeltype IN ('a', 'r')
       AND (k.confrelid = t.root OR EXISTS (SELECT 1 FROM taken u WHERE u.root = t.root AND u.rel = k.confrelid))
     GROUP BY k.oid, k.conname, k.conrelid, k.confrelid, k.confdeltype
$f$;

-- Each NO ACTION or RESTRICT key into a root's cascades from a table outside them that a SET NULL key of its own into them updates,
-- with that root: its delete check runs among the cascades' triggers all the same. Block 7 holds the catalog to none, block 8 plants one.
CREATE FUNCTION pg_temp.set_null_keys()
RETURNS TABLE (key text, from_table text, to_table text, action text, root text) LANGUAGE sql STABLE AS $f$
    WITH RECURSIVE edge AS (
        SELECT c.confrelid AS parent, c.conrelid AS child FROM pg_constraint c WHERE c.contype = 'f' AND c.confdeltype = 'c'
    ), taken (root, rel) AS (
        SELECT parent, child FROM edge UNION SELECT t.root, e.child FROM taken t JOIN edge e ON e.parent = t.rel
    )
    SELECT DISTINCT f.conname::text, f.conrelid::regclass::text, f.confrelid::regclass::text,
           CASE f.confdeltype WHEN 'a' THEN 'NO ACTION' ELSE 'RESTRICT' END, t.root::regclass::text
      FROM pg_constraint f JOIN taken t ON t.rel = f.confrelid
     WHERE f.contype = 'f' AND f.confdeltype IN ('a', 'r') AND NOT EXISTS (SELECT 1 FROM taken u WHERE u.root = t.root AND u.rel = f.conrelid)
       AND EXISTS (SELECT 1 FROM pg_constraint n JOIN taken v ON v.root = t.root AND v.rel = n.confrelid
                    WHERE n.contype = 'f' AND n.confdeltype = 'n' AND n.conrelid = f.conrelid)
$f$;

-- The census held to the catalog: each key of the kind it does not name with its roots, and each of its entries no key answers.
CREATE FUNCTION pg_temp.cascade_census(census text[]) RETURNS text[] LANGUAGE sql STABLE AS $f$
    WITH found AS (SELECT format('%s under %s', key, roots) AS entry FROM pg_temp.cascade_keys())
    SELECT coalesce(array_agg(line ORDER BY line), '{}') FROM (
        SELECT format('%s: a key of the kind the census does not name', entry) AS line FROM found WHERE entry <> ALL (census)
      UNION ALL
        SELECT format('%s: in the census, and no key of the kind in the catalog', c) FROM unnest(census) AS c
         WHERE c NOT IN (SELECT entry FROM found)
    ) AS s
$f$;

-- What the rule reads of the keys `planted` makes, each named cascade_probe_*: each key, refused or admitted, and its roots, or
-- 'none listed'; given a census, the census's lines on them instead. The statements run in a block a private SQLSTATE rolls
-- back, so nothing planted outlives its probe.
CREATE FUNCTION pg_temp.cascade_probe(planted text, census text[] DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    got text;
BEGIN
    BEGIN
        EXECUTE planted;
        IF census IS NULL THEN
            SELECT coalesce(string_agg(line, '; ' ORDER BY line), 'none listed') INTO got FROM (
                SELECT format('%s %s under %s', key, CASE WHEN at_commit THEN 'admitted' ELSE 'refused' END, roots) AS line
                  FROM pg_temp.cascade_keys() WHERE starts_with(key, 'cascade_probe')
              UNION ALL
                SELECT format('%s refused under %s, from outside its cascades', key, root)
                  FROM pg_temp.set_null_keys() WHERE starts_with(key, 'cascade_probe')
            ) AS s;
        ELSE
            SELECT coalesce(string_agg(line, '; ' ORDER BY line), 'none') INTO got
              FROM unnest(pg_temp.cascade_census(census)) AS line WHERE strpos(line, 'cascade_probe') > 0;
        END IF;
        RAISE SQLSTATE 'DL001';
    EXCEPTION WHEN SQLSTATE 'DL001' THEN NULL;
    END;
    RETURN got;
EXCEPTION WHEN OTHERS THEN
    RETURN format('could not plant: %s (%s)', SQLERRM, SQLSTATE);
END $f$;

-- What a delete does to the rows `planted` writes: `act`, run after them in a block a private SQLSTATE rolls back; 'done' and the
-- rows the planted tables hold after it, or the SQLSTATE and the constraint that refused it.
CREATE FUNCTION pg_temp.cascade_act(planted text, act text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    got text;
    rel regclass;
    n bigint;
    total bigint := 0;
    cname text;
    state text;
BEGIN
    BEGIN
        EXECUTE planted;
        BEGIN
            EXECUTE act;
            FOR rel IN SELECT c.oid::regclass FROM pg_class c
                        WHERE c.relnamespace = 'core'::regnamespace AND c.relkind = 'r' AND starts_with(c.relname, 'cascade_probe')
            LOOP
                EXECUTE format('SELECT count(*) FROM %s', rel) INTO n;
                total := total + n;
            END LOOP;
            got := format('done, %s row(s) left', total);
        EXCEPTION WHEN OTHERS THEN
            GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME, state = RETURNED_SQLSTATE;
            got := state || ' ' || coalesce(nullif(cname, ''), SQLERRM);
        END;
        RAISE SQLSTATE 'DL001';
    EXCEPTION WHEN SQLSTATE 'DL001' THEN NULL;
    END;
    RETURN got;
EXCEPTION WHEN OTHERS THEN
    RETURN format('could not plant: %s (%s)', SQLERRM, SQLSTATE);
END $f$;

DO $roots$
DECLARE
    -- The keys of the kind with their roots, by hand: one that enters is red here until it is named, deferred or not, so that
    -- whoever adds it meets this rule; and an entry no key answers is red until it goes.
    census      CONSTANT text[] := ARRAY[
        -- A record's write and its type, by its name and by its id, each deferred: a project's delete takes both tables of each in one
        -- statement, by cascades whose triggers fire in an order nothing declared holds.
        'memories_tier3_ns_fk under core.clusters, core.projects',
        'memories_type_fk under core.projects',
        'memories_type_id_fk under core.projects',
        -- The writes a brief, a passage and a thread's turn name, deferred as memories_tier3_ns_fk.
        'conversation_messages_tier3_ns_fk under core.clusters, core.projects',
        'documents_brief_ns_fk under core.clusters, core.projects',
        'passages_tier3_ns_fk under core.clusters, core.projects'];
    deferred    CONSTANT text := 'DEFERRABLE INITIALLY DEFERRED';
    -- Two tables, a and b, each taken by the cascade of a key to %1$s; b's key to a, cascade_probe_fk, as %2$s says.
    pair        CONSTANT text := 'CREATE TABLE core.cascade_probe_a (id text PRIMARY KEY, up text NOT NULL REFERENCES %1$s ON DELETE CASCADE);'
        || ' CREATE TABLE core.cascade_probe_b (id text PRIMARY KEY, up text NOT NULL REFERENCES %1$s ON DELETE CASCADE,'
        || ' a text CONSTRAINT cascade_probe_fk REFERENCES core.cascade_probe_a %2$s);';
    -- A root no list names.
    root        CONSTANT text := 'CREATE TABLE core.cascade_probe_r (id text PRIMARY KEY); ';
    -- A table taken by a project's cascade.
    up          CONSTANT text := ', up text NOT NULL REFERENCES core.projects ON DELETE CASCADE';
    -- A root r, %1$s, and a table a its cascade takes; and a table x, %2$s, with a key to r and a key to a.
    beside      CONSTANT text := 'CREATE TABLE core.cascade_probe_r (id text PRIMARY KEY%1$s);'
        || ' CREATE TABLE core.cascade_probe_a (id text PRIMARY KEY, up text NOT NULL REFERENCES core.cascade_probe_r ON DELETE CASCADE);'
        || ' CREATE TABLE core.cascade_probe_x (id text PRIMARY KEY%2$s, r text CONSTRAINT cascade_probe_x_r_fk REFERENCES core.cascade_probe_r,'
        || ' a text CONSTRAINT cascade_probe_x_a_fk REFERENCES core.cascade_probe_a);';
    -- A root r whose cascade takes a, and a table x outside it with a key to a as %s says and a key NO ACTION to a.
    outside     CONSTANT text := root
        || 'CREATE TABLE core.cascade_probe_a (id text PRIMARY KEY, up text NOT NULL REFERENCES core.cascade_probe_r ON DELETE CASCADE);'
        || ' CREATE TABLE core.cascade_probe_x (id text PRIMARY KEY, n text CONSTRAINT cascade_probe_x_n_fk REFERENCES core.cascade_probe_a %s,'
        || ' a text CONSTRAINT cascade_probe_x_a_fk REFERENCES core.cascade_probe_a);';
    -- A root r whose cascades take a at the first level and b at the third, b's key to a as %s says, and a row in each: the
    -- check of a's row, queued when the cascade takes it, runs a level later, while b's row waits two, whatever the order of
    -- the triggers.
    deep        CONSTANT text := root
        || 'CREATE TABLE core.cascade_probe_a (id text PRIMARY KEY, up text NOT NULL REFERENCES core.cascade_probe_r ON DELETE CASCADE);'
        || ' CREATE TABLE core.cascade_probe_c1 (id text PRIMARY KEY, up text NOT NULL REFERENCES core.cascade_probe_r ON DELETE CASCADE);'
        || ' CREATE TABLE core.cascade_probe_c2 (id text PRIMARY KEY, up text NOT NULL REFERENCES core.cascade_probe_c1 ON DELETE CASCADE);'
        || ' CREATE TABLE core.cascade_probe_b (id text PRIMARY KEY, up text NOT NULL REFERENCES core.cascade_probe_c2 ON DELETE CASCADE,'
        || ' a text CONSTRAINT cascade_probe_fk REFERENCES core.cascade_probe_a %s);'
        || ' INSERT INTO core.cascade_probe_r VALUES (''r''); INSERT INTO core.cascade_probe_a VALUES (''a'', ''r'');'
        || ' INSERT INTO core.cascade_probe_c1 VALUES (''c1'', ''r''); INSERT INTO core.cascade_probe_c2 VALUES (''c2'', ''c1'');'
        || ' INSERT INTO core.cascade_probe_b VALUES (''b'', ''c2'', ''a'');';
    -- The deferred key's checks of the rows written, run before the delete, so that what refuses after it is its delete check.
    settled     CONSTANT text := ' SET CONSTRAINTS core.cascade_probe_fk IMMEDIATE; SET CONSTRAINTS core.cascade_probe_fk DEFERRED;';
    checked     CONSTANT text := '; SET CONSTRAINTS core.cascade_probe_fk IMMEDIATE';
    k           record;
    p           record;
    got         text;
    keys        integer := 0;
    refused     text[] := '{}';
    unnamed     text[];
    failures    text[] := '{}';
    cases       integer;
BEGIN
    ---------------------------------------------------------------------------------
    -- 7. From every root a cascade starts from, every key NO ACTION or RESTRICT between two tables its
    --    cascades take, or from one of them into the root: its delete check deferred to the COMMIT, or
    --    refused by its name and its roots; and the census of the keys of the kind, by hand, deferred or not.
    ---------------------------------------------------------------------------------
    FOR k IN SELECT * FROM pg_temp.cascade_keys() ORDER BY key LOOP
        keys := keys + 1;
        IF k.at_commit IS NOT TRUE THEN
            refused := refused || format('%s, %s -> %s, %s, under %s: %s', k.key, k.from_table, k.to_table, k.action, k.roots,
                CASE WHEN k.at_commit IS NULL THEN 'no delete check of it is found'
                     ELSE 'checked at the end of the statement, among the cascades'' own triggers' END);
        END IF;
    END LOOP;
    -- What cascade_keys does not read, held to none (set_null_keys).
    refused := refused || ARRAY(SELECT format('%s, %s -> %s, %s, under %s: from a table outside its cascades that a SET NULL key into them updates',
                                              n.key, n.from_table, n.to_table, n.action, n.root) FROM pg_temp.set_null_keys() AS n ORDER BY 1);
    unnamed := pg_temp.cascade_census(census);

    ---------------------------------------------------------------------------------
    -- 8. The rule on each kind of root, planted: each key it refuses, the positive
    --    control, beside the variants it admits or does not list; and the census red
    --    on a key of the kind it does not name.
    ---------------------------------------------------------------------------------
    FOR p IN SELECT * FROM (VALUES
        ('a key NO ACTION between two tables a project''s cascade takes', format(pair, 'core.projects', ''),
            'cascade_probe_fk refused under core.projects'),
        ('the same key, DEFERRABLE INITIALLY DEFERRED', format(pair, 'core.projects', deferred),
            'cascade_probe_fk admitted under core.projects'),
        ('the same key, RESTRICT', format(pair, 'core.projects', 'ON DELETE RESTRICT'),
            'cascade_probe_fk refused under core.projects'),
        ('the same key, RESTRICT and DEFERRABLE INITIALLY DEFERRED, which Postgres checks at the end of the statement all the same',
            format(pair, 'core.projects', 'ON DELETE RESTRICT ' || deferred), 'cascade_probe_fk refused under core.projects'),
        ('the same key, DEFERRABLE INITIALLY IMMEDIATE', format(pair, 'core.projects', 'DEFERRABLE INITIALLY IMMEDIATE'),
            'cascade_probe_fk refused under core.projects'),
        ('the same key, ON DELETE CASCADE, which takes the rows rather than checks them', format(pair, 'core.projects', 'ON DELETE CASCADE'),
            'none listed'),
        ('the same key, ON DELETE SET NULL', format(pair, 'core.projects', 'ON DELETE SET NULL'), 'none listed'),
        ('a key NO ACTION between two tables a user''s cascade takes', format(pair, 'core.users', ''),
            'cascade_probe_fk refused under core.users'),
        ('between two tables an app''s cascade takes, which a project''s takes in turn', format(pair, 'core.apps', ''),
            'cascade_probe_fk refused under core.apps, core.projects'),
        ('between two tables the cascade of a root no list names takes', root || format(pair, 'core.cascade_probe_r', ''),
            'cascade_probe_fk refused under core.cascade_probe_r'),
        ('into the root, from a table its cascade takes', root
            || 'CREATE TABLE core.cascade_probe_a (id text PRIMARY KEY, up text NOT NULL REFERENCES core.cascade_probe_r ON DELETE CASCADE,'
            || ' named text CONSTRAINT cascade_probe_fk REFERENCES core.cascade_probe_r);',
            'cascade_probe_fk refused under core.cascade_probe_r'),
        ('from a table whose cascade comes back to it, to itself',
            'CREATE TABLE core.cascade_probe_s (id text PRIMARY KEY, up text REFERENCES core.cascade_probe_s ON DELETE CASCADE,'
            || ' named text CONSTRAINT cascade_probe_fk REFERENCES core.cascade_probe_s);',
            'cascade_probe_fk refused under core.cascade_probe_s'),
        ('into a root and into a table it takes, from a table a project''s cascade takes and the root''s does not',
            format(beside, up, up), 'cascade_probe_x_a_fk refused under core.projects; cascade_probe_x_r_fk refused under core.projects'),
        ('the same, from a table no cascade takes', format(beside, '', ''), 'none listed'),
        ('a key RESTRICT from a table a project''s cascade takes to a table no cascade takes',
            'CREATE TABLE core.cascade_probe_t (id text PRIMARY KEY); CREATE TABLE core.cascade_probe_a (id text PRIMARY KEY' || up
            || ', t text CONSTRAINT cascade_probe_fk REFERENCES core.cascade_probe_t ON DELETE RESTRICT);', 'none listed'),
        ('into a table a root''s cascade takes, from a table outside it that a SET NULL key of its own into that table updates',
            format(outside, 'ON DELETE SET NULL'), 'cascade_probe_x_a_fk refused under core.cascade_probe_r, from outside its cascades'),
        ('the same, its other key NO ACTION', format(outside, ''), 'none listed')
    ) AS v(what, planted, want) LOOP
        got := pg_temp.cascade_probe(p.planted);
        failures := failures || CASE WHEN got IS DISTINCT FROM p.want THEN format('%s: the rule reads %s, where it reads %s', p.what, got, p.want) END;
    END LOOP;
    got := pg_temp.cascade_probe(format(pair, 'core.projects', deferred), census || 'cascade_probe_fk under core.users'::text);
    failures := failures || CASE WHEN got IS DISTINCT FROM 'cascade_probe_fk under core.projects: a key of the kind the census does not name; '
                                                        || 'cascade_probe_fk under core.users: in the census, and no key of the kind in the catalog'
        THEN format('the census, beside a deferred key of a project''s cascade it names under a user''s: it reads %s', got) END;

    ---------------------------------------------------------------------------------
    -- 10. And the delete: under such a key checked at the end of the statement, a root's delete fails whatever the
    --     order of the triggers, its cascades taking the key's table two levels below the table the key names;
    --     deferred, it passes, every row gone, and the key still refuses at the COMMIT the delete of a row another row names.
    ---------------------------------------------------------------------------------
    FOR p IN SELECT * FROM (VALUES
        ('the root''s delete, the key checked at the end of the statement', format(deep, ''),
            'DELETE FROM core.cascade_probe_r', '23503 cascade_probe_fk'),
        ('the root''s delete, the key deferred', format(deep, deferred) || settled,
            'DELETE FROM core.cascade_probe_r' || checked, 'done, 0 row(s) left'),
        ('the delete of a''s row alone, which b''s names, the key deferred', format(deep, deferred) || settled,
            'DELETE FROM core.cascade_probe_a' || checked, '23503 cascade_probe_fk')
    ) AS v(what, planted, act, want) LOOP
        got := pg_temp.cascade_act(p.planted, p.act);
        failures := failures || CASE WHEN got IS DISTINCT FROM p.want THEN format('%s: %s, where it is %s', p.what, got, p.want) END;
    END LOOP;

    cases := cardinality(failures);
    failures := array_remove(failures, NULL);
    -- The probes' own count, so that a loop over nothing cannot pass: seventeen of the rules, one of the census, three deletes.
    IF cases <> 17 + 1 + 3 THEN
        failures := failures || format('the file ran %s probes, where it holds %s', cases, 17 + 1 + 3);
    END IF;
    IF cardinality(refused) + cardinality(unnamed) + cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'deletes.sql: % key(s) between two tables a cascade takes checked at the end of the statement, % line(s) of the census, and % of % probe(s) not as the rule says:\n  %',
            cardinality(refused), cardinality(unnamed), cardinality(failures), cases, array_to_string(refused || unnamed || failures, E'\n  ');
    END IF;
    RAISE NOTICE 'deletes.sql: % key(s) between two tables a cascade of % roots takes, each checked at the COMMIT and named by the census; % probes, each as the rule says',
        keys, (SELECT count(DISTINCT c.confrelid) FROM pg_constraint c WHERE c.contype = 'f' AND c.confdeltype = 'c'), cases;
END
$roots$;
