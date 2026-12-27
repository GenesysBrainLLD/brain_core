-- What the database actually contains, asked of the catalog. Run it by hand against an installed schema:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/verify.sql
-- EVERY ASSERTION HERE RAISES: a query that prints a row a human has to read is a report, read once; this file fails the run instead.
-- The set comparisons that need the declared side as well (the Drizzle schema, which SQL cannot read) are in tools/db/check.ts; what is
-- here is what the catalog alone can settle: the stored width of the embedding, the width the index uses, the parameter that stops a
-- filtered HNSW scan returning a short answer, the schema pgvector lives in and the search path that finds it, and the service
-- boundary -- for the service that owns nothing, the ABSENCE of a GRANT, which a catalog can confirm and a reading of the code cannot.

\set ON_ERROR_STOP on

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an
-- exact type, made in a schema the database's path names, is chosen over pg_catalog's, and this file
-- counts and compares with them: such a cardinality(text[]) answering 0 passes a file that counts its
-- failures, though every case disagrees. pg_temp last: it is never searched for a function or an
-- operator, and listed, it is searched after the catalog for a type or a relation.
SET search_path TO pg_catalog, pg_temp;

DO $verify$
DECLARE
    n        bigint;
    txt      text;
    nsp      text;
    want     text;
    why      text;
    got      text[];
BEGIN
    ------------------------------------------------------------------ the extension
    SELECT extversion, extnamespace::regnamespace::text INTO txt, nsp FROM pg_extension WHERE extname = 'vector';
    IF txt IS NULL THEN
        RAISE EXCEPTION 'pgvector is not installed in this database';
    END IF;
    -- Iterative index scans arrived in 0.8.0. Below that the schema still installs and
    -- still answers, with fewer rows than it should, which is the worse failure.
    IF string_to_array(split_part(txt, '-', 1), '.')::int[] < ARRAY[0, 8, 0] THEN
        RAISE EXCEPTION 'pgvector % is older than 0.8.0, which is where iterative index scans start', txt;
    END IF;
    -- In a schema the extensions have to themselves, which a service's role is given USAGE on: in public, closed to
    -- PUBLIC, no service's role could name its types.
    IF nsp <> 'extensions' THEN
        RAISE EXCEPTION 'pgvector is installed in schema %, not in extensions', nsp;
    END IF;
    -- And that schema is the extension's owner's: the DDL's CREATE SCHEMA IF NOT EXISTS adopts one
    -- another role made beforehand, and whoever owns the schema may drop it, and pgvector with it, and
    -- every vector column of core.
    IF (SELECT nspowner FROM pg_namespace WHERE nspname = 'extensions')
       IS DISTINCT FROM (SELECT extowner FROM pg_extension WHERE extname = 'vector') THEN
        RAISE EXCEPTION 'schema extensions is owned by %, and pgvector by %: the schema''s owner may drop pgvector',
            (SELECT pg_get_userbyid(nspowner) FROM pg_namespace WHERE nspname = 'extensions'),
            (SELECT pg_get_userbyid(extowner) FROM pg_extension WHERE extname = 'vector');
    END IF;

    ------------------------------------------------------- the embedding is stored fp32
    -- Stored vector(1536), indexed halfvec(1536). The column is the irreversible artifact and an index is a DROP away, so the lossy
    -- half lives in the index: the stored type checked by the type and its modifier, never by the text format_type prints, which
    -- names the type's schema or not by the search path of the session.
    FOR txt IN
        SELECT format('%s.%s is %s', c.relname, a.attname, format_type(a.atttypid, a.atttypmod))
          FROM pg_attribute a
          JOIN pg_class c ON c.oid = a.attrelid
          JOIN pg_namespace ns ON ns.oid = c.relnamespace
         WHERE ns.nspname = 'core' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
           AND a.atttypid = 'extensions.vector'::regtype
           AND a.atttypmod <> 1536
    LOOP
        RAISE EXCEPTION 'embedding column is not the declared width: %', txt;
    END LOOP;

    SELECT count(*) INTO n
      FROM pg_attribute a
      JOIN pg_class c ON c.oid = a.attrelid
      JOIN pg_namespace ns ON ns.oid = c.relnamespace
     WHERE ns.nspname = 'core' AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
       AND a.atttypid = 'extensions.vector'::regtype;
    IF n = 0 THEN
        RAISE EXCEPTION 'no vector column exists, so nothing here checks the width at all';
    END IF;

    ------------------------------------------------- every HNSW index is on a halfvec
    -- Each one is an EXPRESSION index over the halfvec cast, never on the column itself: the
    -- column keeps full precision, and the index, a DROP away, the lossy half, as above.
    SELECT count(*) INTO n
      FROM pg_class i
      JOIN pg_index x ON x.indexrelid = i.oid
      JOIN pg_am am ON am.oid = i.relam
      JOIN pg_namespace ns ON ns.oid = i.relnamespace
     WHERE ns.nspname = 'core' AND am.amname = 'hnsw';
    IF n = 0 THEN
        RAISE EXCEPTION 'no HNSW index exists, so the vector path is a sequential scan';
    END IF;

    FOR txt IN
        SELECT pg_get_indexdef(i.oid)
          FROM pg_class i
          JOIN pg_index x ON x.indexrelid = i.oid
          JOIN pg_am am ON am.oid = i.relam
          JOIN pg_namespace ns ON ns.oid = i.relnamespace
         WHERE ns.nspname = 'core' AND am.amname = 'hnsw'
           AND pg_get_indexdef(i.oid) NOT LIKE '%halfvec(1536)%'
    LOOP
        RAISE EXCEPTION 'HNSW index is not built on halfvec(1536): %', txt;
    END LOOP;

    -- The index keys must be halfvec, whatever the definition text says: by the type and its
    -- modifier, as the column above.
    FOR txt IN
        SELECT format('%s key %s is %s', i.relname, k.ord, format_type(k.atttypid, k.atttypmod))
          FROM pg_class i
          JOIN pg_index x ON x.indexrelid = i.oid
          JOIN pg_am am ON am.oid = i.relam
          JOIN pg_namespace ns ON ns.oid = i.relnamespace
          JOIN LATERAL (
                SELECT ord, pg_index_column_has_property(i.oid, ord::int, 'returnable') AS dummy,
                       (SELECT atttypid FROM pg_attribute WHERE attrelid = i.oid AND attnum = ord) AS atttypid,
                       (SELECT atttypmod FROM pg_attribute WHERE attrelid = i.oid AND attnum = ord) AS atttypmod
                  FROM generate_series(1, x.indnkeyatts) AS g(ord)
               ) k ON true
         WHERE ns.nspname = 'core' AND am.amname = 'hnsw'
           AND (k.atttypid IS DISTINCT FROM 'extensions.halfvec'::regtype OR k.atttypmod IS DISTINCT FROM 1536)
    LOOP
        RAISE EXCEPTION 'HNSW index key is not halfvec(1536): %', txt;
    END LOOP;

    ------------------------------------------- the parameters that are easy to forget
    -- The settings the DDL puts on the database, for every role, each held exactly: an element of the database's own row named as one of
    -- them, a name matched as Postgres matches it, must be that name with that value. Element by element, never the list joined into a
    -- text, which hides where an element ends: a value holding 'hnsw.iterative_scan=relaxed_order' would read as the parameter set, and
    -- OFF, which pgvector reads as off, would not. A setting the DDL does not make is not this check's business: a role may set its own.
    FOR want, why IN VALUES
        -- With HNSW and the default ef_search of 40, a filter that selects a tenth of the rows
        -- returns about four of them. Not an error: a short answer. This schema filters heavily.
        ('hnsw.iterative_scan=relaxed_order',
         'without it a filtered HNSW scan stops at ef_search elements and returns a short answer'),
        -- A session that sets no path of its own, psql by hand among them, finds the extensions' types, functions and
        -- operators through it, when it connects (ddl.sql says why on the database and not on a role, and why this path):
        -- pg_temp last, since a path that leaves it out has it searched first for types, and a type any session may make
        -- there then stands for one of theirs. The services' sessions set their own, and write such a name with its schema.
        ('search_path=pg_catalog, extensions, pg_temp',
         'a session that sets no path resolves the extensions'' names through it, and searches pg_temp after them'),
        -- The client turns the JIT off on its connections; a pooler in front may not carry a client's setting.
        ('jit=off',
         'a statement past jit_above_cost compiles at every execution where the server has LLVM, and is slow there alone')
    LOOP
        SELECT array_agg(u.c ORDER BY u.o) INTO got
          FROM pg_db_role_setting s
          JOIN pg_database d ON d.oid = s.setdatabase
         CROSS JOIN LATERAL unnest(s.setconfig) WITH ORDINALITY AS u(c, o)
         WHERE d.datname = current_database() AND s.setrole = 0
           AND lower(split_part(u.c, '=', 1)) = lower(split_part(want, '=', 1));
        IF got IS DISTINCT FROM ARRAY[want] THEN
            RAISE EXCEPTION 'database % sets %, where the DDL sets % on it: %', current_database(),
                coalesce(array_to_string(got, ' and '), 'no ' || split_part(want, '=', 1)), want, why;
        END IF;
    END LOOP;
    -- And no path of the service's role's own over it, in this database or in every one, but the client's own in this database
    -- (packages/db, SERVICE_SEARCH_PATH), which every session of the service names at its connection, and which the schema's step gives
    -- the role there so that a session a pooler reset holds it too (services/core/src/process/schema.ts): any other, a session of that
    -- role gets it instead, and every check of the database's own above stays green.
    FOR txt IN
        SELECT CASE WHEN s.setdatabase = 0 THEN 'in every database' ELSE 'in this database' END || ', ' || c
          FROM pg_db_role_setting s
         CROSS JOIN unnest(s.setconfig) c
         WHERE s.setrole = (SELECT oid FROM pg_roles WHERE rolname = 'svc_core') AND c LIKE 'search_path=%'
           AND (s.setdatabase = 0 OR s.setdatabase = (SELECT oid FROM pg_database WHERE datname = current_database()))
           AND NOT (s.setdatabase <> 0 AND c = 'search_path=pg_catalog, pg_temp')
    LOOP
        RAISE EXCEPTION 'svc_core has a search_path of its own, which its sessions get instead of the database''s: %', txt;
    END LOOP;

    ----------------------------------------------------- the boundary, in the database
    -- One service, one schema, two roles: the schema's owner, which nothing logs in as, and the
    -- role the service runs as, which owns nothing. The owner of a schema may drop or create
    -- anything in it, whoever owns what is there, so a service that ran as its schema's owner
    -- could drop the tables it uses.
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'svc_core_owner' AND NOT rolcanlogin) THEN
        RAISE EXCEPTION 'role svc_core_owner does not exist, or can log in: the core schema''s owner is a role nothing logs in as';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'svc_core' AND rolcanlogin) THEN
        RAISE EXCEPTION 'role svc_core does not exist, or cannot log in: the service connects as it';
    END IF;
    IF NOT has_database_privilege('svc_core', current_database(), 'CONNECT') THEN
        RAISE EXCEPTION 'svc_core may not connect to database %: the service connects as it', current_database();
    END IF;

    SELECT pg_get_userbyid(nspowner) INTO txt FROM pg_namespace WHERE nspname = 'core';
    IF txt <> 'svc_core_owner' THEN
        RAISE EXCEPTION 'schema core is owned by % and not by svc_core_owner', txt;
    END IF;

    -- What svc_core owns in this database, of any kind: nothing. pg_shdepend records the owner of
    -- every object, so no catalog is left out by being left out of a list here.
    FOR txt IN
        SELECT pg_describe_object(d.classid, d.objid, d.objsubid)
          FROM pg_shdepend d
         WHERE d.refclassid = 'pg_authid'::regclass AND d.refobjid = 'svc_core'::regrole AND d.deptype = 'o'
           AND d.dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
    LOOP
        RAISE EXCEPTION 'svc_core, the role the service runs as, owns %', txt;
    END LOOP;
    IF has_schema_privilege('svc_core', 'core', 'CREATE') THEN
        RAISE EXCEPTION 'svc_core may create in schema core';
    END IF;

    -- The absence that IS the boundary. masker owns no tables, so it must have no role
    -- here; a role created "for later" is the first half of an unchecked grant.
    FOR txt IN SELECT rolname FROM pg_roles WHERE rolname IN ('masker', 'svc_masker')
    LOOP
        RAISE EXCEPTION 'role % exists, and the boundary of the service that owns nothing is that it has no role', txt;
    END LOOP;

    -- No schema other than core is owned by a service role, and no service role reaches
    -- a schema it does not own. Either direction would be a cross-schema grant.
    FOR txt IN
        SELECT format('%s has %s on %s.%s', g.grantee, g.privilege_type, g.table_schema, g.table_name)
          FROM information_schema.role_table_grants g
         WHERE g.grantee LIKE 'svc\_%' AND g.table_schema <> 'core'
    LOOP
        RAISE EXCEPTION 'cross-schema grant: %', txt;
    END LOOP;

    FOR txt IN
        SELECT format('%s has %s on %s.%s', g.grantee, g.privilege_type, g.table_schema, g.table_name)
          FROM information_schema.role_table_grants g
         WHERE g.table_schema = 'core'
           AND g.grantee NOT IN ('svc_core', current_user)
           AND g.grantee NOT IN (SELECT rolname FROM pg_roles WHERE rolsuper)
    LOOP
        RAISE EXCEPTION 'a role that is not svc_core reaches core: %', txt;
    END LOOP;

    -- svc_core holds the four and MAINTAIN on every table of core, and nothing more there: a boundary
    -- that also blocks the service is a boundary nobody keeps. MAINTAIN is what vacuums and analyzes
    -- what a deletion touched. Per table, each privilege held or not as the five say. Whether the role can
    -- actually work is not the catalog's to say: gate 13 connects as it and runs the service's
    -- own statements (tools/db/service-role.ts).
    FOR txt IN
        SELECT format('%s, where it %s', c.relname, string_agg(
                   format(CASE WHEN has_table_privilege('svc_core', c.oid, p) THEN 'holds %s' ELSE 'lacks %s' END, p), ', ' ORDER BY p))
          FROM pg_class c
         CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN']) p
         WHERE c.relnamespace = 'core'::regnamespace AND c.relkind IN ('r', 'p')
           AND has_table_privilege('svc_core', c.oid, p) <> (p IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MAINTAIN'))
         GROUP BY c.relname
    LOOP
        RAISE EXCEPTION 'svc_core does not hold exactly SELECT, INSERT, UPDATE, DELETE and MAINTAIN on core.%', txt;
    END LOOP;

    -- And USAGE on the schema pgvector lives in, which nothing but its owner may create in: it
    -- is on every session's search path, so an object made there would answer a name a query
    -- meant for pgvector.
    IF NOT has_schema_privilege('svc_core', 'extensions', 'USAGE') THEN
        RAISE EXCEPTION 'svc_core holds no USAGE on schema extensions, so it cannot name pgvector''s types, functions or operators';
    END IF;
    FOR txt IN
        SELECT r.rolname FROM pg_roles r, pg_namespace ns
         WHERE ns.nspname = 'extensions' AND r.oid <> ns.nspowner AND NOT r.rolsuper
           AND has_schema_privilege(r.oid, ns.oid, 'CREATE')
    LOOP
        RAISE EXCEPTION 'role % may create in schema extensions, which is on every session''s search path', txt;
    END LOOP;
    IF has_schema_privilege('public', 'extensions', 'CREATE') OR has_schema_privilege('public', 'extensions', 'USAGE') THEN
        RAISE EXCEPTION 'PUBLIC holds privileges on schema extensions';
    END IF;

    -- And it must keep being able to, for a table created after the grants ran: every row of default
    -- privileges in core that names svc_core gives it the five above and nothing more. Read element by
    -- element, by the grantee's oid and each privilege, never as one text, which reads 'svc_core=' in a
    -- grant to a role whose name ends so and in a grant of SELECT alone.
    n := 0;
    FOR txt, got IN
        SELECT pg_get_userbyid(a.defaclrole),
               (SELECT array_agg(DISTINCT x.privilege_type ORDER BY x.privilege_type)
                  FROM aclexplode(a.defaclacl) x
                 WHERE x.grantee = (SELECT oid FROM pg_roles WHERE rolname = 'svc_core'))
          FROM pg_default_acl a
         WHERE a.defaclnamespace = 'core'::regnamespace AND a.defaclobjtype = 'r'
    LOOP
        CONTINUE WHEN got IS NULL;
        IF NOT (got @> ARRAY['DELETE', 'INSERT', 'MAINTAIN', 'SELECT', 'UPDATE'] AND got <@ ARRAY['DELETE', 'INSERT', 'MAINTAIN', 'SELECT', 'UPDATE']) THEN
            RAISE EXCEPTION 'the default privileges % gives svc_core on the tables it creates in core are %, where svc_core holds exactly DELETE, INSERT, MAINTAIN, SELECT and UPDATE on every table of core',
                txt, array_to_string(got, ', ');
        END IF;
        n := n + 1;
    END LOOP;
    IF n = 0 THEN
        RAISE EXCEPTION 'no default privileges for svc_core on core: the next table created is unreachable by its owner';
    END IF;

    ------------------------------------------------------------------ public is closed
    -- PUBLIC keeps CREATE on public in an unconfigured cluster, which is a writable
    -- schema every role can reach. grants.sql revokes it.
    IF has_schema_privilege('public', 'public', 'CREATE')
       OR has_schema_privilege('public', 'public', 'USAGE') THEN
        RAISE EXCEPTION 'PUBLIC still holds privileges on schema public';
    END IF;

    RAISE NOTICE 'verify.sql: the catalog agrees with what was declared';
END
$verify$;
