-- The catalog half of gate 13's oracle (tools/db/oracle.ts): functions its one psql call creates in the session's temporary schema,
-- where they live until the session ends; the oracle sends this file as it is, then calls them. By hand, on an installed schema:
--   psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -f tools/db/oracle-catalog.sql -c "SELECT pg_temp.oracle_describe(ARRAY['core'::regnamespace])"
-- WHOLE ROWS, NOT A LIST OF FIELDS: every row is read with to_jsonb, so a column of a catalog cannot be left out of the comparison by
-- being left out of a query; the oracle holds every column of every catalog it compares to a treatment it names (compared, a rule, or
-- left out with its reason), and a column it does not know is a failure. The catalogs a unit holds rows in come from Postgres's own
-- list of the catalog columns that reference a relation or a schema (pg_get_catalog_foreign_keys), so a kind of object nobody thought
-- of still shows up. THE PATH: the oracle sets the catalog's path, pg_catalog and pg_temp, before it sends this file (tools/db/oracle.ts,
-- OWN_PATH): the functions below resolve their names there, whatever a schema of the database's path holds, and so does every
-- expression they print and read back, and every statement of the declared side oracle_run builds, as the DDL made the install's.

-- Runs each statement on its own, and returns every failure with its index, instead of
-- stopping at the first: a declaration that does not normalize is a finding on that
-- declaration, and the others are still compared. The functions it calls itself name their
-- schema, as they did while it built the declared side under the database's path.
CREATE FUNCTION pg_temp.oracle_run(stmts text[]) RETURNS jsonb LANGUAGE plpgsql AS $oracle_run$
DECLARE
    failures jsonb := '[]';
BEGIN
    FOR i IN 1 .. coalesce(pg_catalog.array_length(stmts, 1), 0) LOOP
        BEGIN
            EXECUTE stmts[i];
        EXCEPTION WHEN OTHERS THEN
            failures := failures || pg_catalog.jsonb_build_array(pg_catalog.jsonb_build_object('i', i, 'state', SQLSTATE, 'message', SQLERRM));
        END;
    END LOOP;
    RETURN failures;
END
$oracle_run$;

-- The shape of the catalogs on this server: every column of every pg_catalog table with
-- its type, and every single-column reference between them. The oracle checks its own
-- treatment of each compared catalog against the first, so a Postgres that adds a column
-- turns it red instead of leaving the column unread; it reads oids through the second: an oid
-- of a row of the unit becomes that row's key, any other is named when a finding prints it.
CREATE FUNCTION pg_temp.oracle_structure() RETURNS jsonb LANGUAGE sql STABLE AS $oracle_structure$
SELECT jsonb_build_object(
    'columns', (SELECT jsonb_object_agg(c.relname, (
                    SELECT jsonb_agg(jsonb_build_array(a.attname, format_type(a.atttypid, a.atttypmod)) ORDER BY a.attnum)
                      FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped))
                  FROM pg_class c WHERE c.relnamespace = 'pg_catalog'::regnamespace AND c.relkind = 'r'),
    'references', (SELECT jsonb_agg(jsonb_build_array(f.fktable::text, f.fkcols[1], f.pktable::text, f.is_array) ORDER BY 1, 2)
                     FROM pg_get_catalog_foreign_keys() f WHERE cardinality(f.fkcols) = 1),
    'settings', jsonb_build_object(
        'server_version', current_setting('server_version'),
        'search_path', current_setting('search_path'),
        'TimeZone', current_setting('TimeZone'),
        'DateStyle', current_setting('DateStyle'),
        'standard_conforming_strings', current_setting('standard_conforming_strings'),
        'installer', current_user,
        'database', current_database()))
$oracle_structure$;

-- Every row the given schemas hold, in every catalog: the relations in them, their TOAST
-- companions and the companions' indexes, and the rows of every catalog that references one
-- of those relations or one of the schemas. Each row whole, with what the oracle compares
-- in place of an expression tree: the text Postgres prints back for it.
CREATE FUNCTION pg_temp.oracle_describe(nsps oid[]) RETURNS jsonb LANGUAGE plpgsql AS $oracle_describe$
DECLARE
    rels oid[];
    toast oid[];
    result jsonb := '{}';
    cat record;
    extra text;
    found jsonb;
BEGIN
    SELECT coalesce(array_agg(c.oid), '{}') INTO rels FROM pg_class c WHERE c.relnamespace = ANY (nsps);
    SELECT coalesce(array_agg(c.reltoastrelid), '{}') INTO toast FROM pg_class c WHERE c.oid = ANY (rels) AND c.reltoastrelid <> 0;
    rels := rels || toast || coalesce((SELECT array_agg(i.indexrelid) FROM pg_index i WHERE i.indrelid = ANY (toast)), '{}');

    -- A partitioned relation's relhassubclass says whether a partition was ever made, and stays set once the last is dropped: a Space's
    -- partition is made and dropped at run time, so for those it says nothing of the schema, and is read as NULL.
    SELECT jsonb_agg(to_jsonb(c) - ARRAY['relpartbound', 'relhassubclass'] || jsonb_build_object('oracle_partbound', pg_get_expr(c.relpartbound, c.oid),
                     'oracle_hassubclass', CASE WHEN c.relkind IN ('p', 'I') THEN NULL ELSE c.relhassubclass END))
      INTO found FROM pg_class c WHERE c.oid = ANY (rels);
    IF found IS NOT NULL THEN
        result := result || jsonb_build_object('pg_class', found);
    END IF;

    FOR cat IN
        SELECT f.fktable,
               string_agg(format(CASE WHEN f.is_array THEN '%I && $%s' ELSE '%I = ANY ($%s)' END, f.fkcols[1],
                                 CASE WHEN f.pktable = 'pg_class'::regclass THEN 1 ELSE 2 END), ' OR ' ORDER BY f.fkcols[1]) AS cond,
               EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = f.fktable AND a.attname = 'oid' AND a.attnum > 0) AS has_oid,
               -- A row with no oid of its own is named by what it references, while that exists.
               (SELECT string_agg(format('%L || '' '' || coalesce((pg_identify_object(%L::regclass, x.%I, 0)).identity, '''')', g.fkcols[1], g.pktable, g.fkcols[1]),
                                  ' || '', '' || ' ORDER BY g.fkcols[1])
                  FROM pg_get_catalog_foreign_keys() g
                 WHERE g.fktable = f.fktable AND cardinality(g.fkcols) = 1 AND NOT g.is_array) AS ident
          FROM pg_get_catalog_foreign_keys() f
         WHERE f.pktable IN ('pg_class'::regclass, 'pg_namespace'::regclass)
           AND cardinality(f.fkcols) = 1 AND f.fktable <> 'pg_class'::regclass
         GROUP BY f.fktable
    LOOP
        extra := CASE cat.fktable
            WHEN 'pg_constraint'::regclass THEN 'jsonb_build_object(''oracle_def'', pg_get_constraintdef(x.oid))'
            WHEN 'pg_attrdef'::regclass THEN 'jsonb_build_object(''oracle_def'', pg_get_expr(x.adbin, x.adrelid))'
            WHEN 'pg_index'::regclass THEN 'jsonb_build_object(''oracle_keys'', (SELECT jsonb_agg(pg_get_indexdef(x.indexrelid, k, true) ORDER BY k)'
                || ' FROM generate_series(1, x.indnatts) k), ''oracle_predicate'', pg_get_expr(x.indpred, x.indrelid))'
            WHEN 'pg_type'::regclass THEN 'jsonb_build_object(''oracle_default'', pg_get_expr(x.typdefaultbin, 0))'
            ELSE '''{}''::jsonb' END;
        -- A row of a catalog the oracle compares row against row is named by the oracle from its
        -- columns; a row of any other catalog is extra, and is named by Postgres.
        IF cat.fktable = 'pg_proc'::regclass THEN
            extra := extra || ' || jsonb_build_object(''oracle_identity'', x.oid::regprocedure::text)';
        ELSIF cat.has_oid AND cat.fktable::text NOT IN ('pg_attrdef', 'pg_constraint', 'pg_trigger', 'pg_type') THEN
            extra := extra || format(' || jsonb_build_object(''oracle_identity'', (pg_identify_object(%L::regclass, x.oid, 0)).identity)', cat.fktable);
        ELSIF NOT cat.has_oid AND cat.ident IS NOT NULL AND cat.fktable::text NOT IN ('pg_attribute', 'pg_index', 'pg_sequence') THEN
            extra := extra || format(' || jsonb_build_object(''oracle_identity'', %s)', cat.ident);
        END IF;
        -- An expression tree is replaced by the text Postgres prints for it, above: the tree itself
        -- holds attribute numbers and oids the comparison has no use for.
        EXECUTE format('SELECT jsonb_agg(to_jsonb(x) - %L::text[] || %s) FROM %s x WHERE %s',
                       CASE cat.fktable WHEN 'pg_constraint'::regclass THEN '{conbin}' WHEN 'pg_attrdef'::regclass THEN '{adbin}'
                                        WHEN 'pg_index'::regclass THEN '{indexprs,indpred}' WHEN 'pg_type'::regclass THEN '{typdefaultbin}'
                                        ELSE '{}' END,
                       extra, cat.fktable, cat.cond)
            INTO found USING rels, nsps;
        IF found IS NOT NULL THEN
            result := result || jsonb_build_object(cat.fktable::text, found);
        END IF;
    END LOOP;
    RETURN jsonb_build_object('rows', result);
END
$oracle_describe$;

-- The pg_proc rows of the given functions, whole, with the two expression trees as the text
-- Postgres prints for them.
CREATE FUNCTION pg_temp.oracle_functions(fns regprocedure[]) RETURNS jsonb LANGUAGE sql AS $oracle_functions$
SELECT jsonb_build_object('rows', r)
  FROM (SELECT jsonb_build_object('pg_proc', coalesce(jsonb_agg(to_jsonb(p) || jsonb_build_object(
                   'oracle_arguments', pg_get_function_arguments(p.oid),
                   'oracle_sqlbody', pg_get_function_sqlbody(p.oid),
                   'oracle_signature', p.oid::regprocedure::text)), '[]')) AS r
          FROM pg_proc p WHERE p.oid = ANY (fns)) q
$oracle_functions$;

-- The value a column's default gives, as the column's type prints it, or null when the column
-- has none. A default declared as a value is compared by what it stores, not by how its
-- literal is spelled: '8'::smallint and 8 are one value.
CREATE FUNCTION pg_temp.oracle_value(rel regclass, col name) RETURNS jsonb LANGUAGE plpgsql AS $oracle_value$
DECLARE
    expr text;
    typ text;
    v text;
BEGIN
    SELECT pg_get_expr(d.adbin, d.adrelid), format_type(a.atttypid, a.atttypmod) INTO expr, typ
      FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = rel AND a.attname = col AND a.attnum > 0 AND NOT a.attisdropped;
    IF NOT FOUND THEN
        RETURN jsonb_build_object('error', 'no such column');
    END IF;
    IF expr IS NULL THEN
        RETURN jsonb_build_object('value', NULL);
    END IF;
    EXECUTE format('SELECT ((%s)::%s)::text', expr, typ) INTO v;
    RETURN jsonb_build_object('value', v);
EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('error', SQLSTATE || ' ' || SQLERRM);
END
$oracle_value$;

-- An ACL as [grantee, privilege, grantable] triples, sorted, with Postgres's default for the
-- object spelled out when it holds none: PUBLIC is written as such.
CREATE FUNCTION pg_temp.oracle_acl(acl aclitem[]) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $oracle_acl$
SELECT coalesce(jsonb_agg(jsonb_build_array(g.grantee, g.privilege, g.grantable) ORDER BY g.grantee, g.privilege), '[]')
  FROM (SELECT CASE e.grantee WHEN 0 THEN 'PUBLIC' ELSE pg_get_userbyid(e.grantee)::text END AS grantee,
               e.privilege_type AS privilege, e.is_grantable AS grantable
          FROM aclexplode(acl) e) g
$oracle_acl$;

-- What the database holds besides the unit's schemas, for the grants policy and the whole database's inventory: every object made
-- after initdb, from every catalog with an oid column (found here, not listed) but pg_enum, whose rows label an enum type the inventory
-- holds, named by pg_identify_object, which knows a large object by pg_largeobject; then the roles, settings and privileges the policy
-- reads. `nsps` are the unit's schemas, `around` the schemas beside them it governs. A large object is named by its place in oid order,
-- never by its oid, which differs from one database to the next: two passes that hold the same large objects name them alike.
CREATE FUNCTION pg_temp.oracle_database(nsps oid[], role name, around name[]) RETURNS jsonb LANGUAGE plpgsql AS $oracle_database$
DECLARE
    cat regclass;
    cond text;
    objects jsonb := '[]';
    found jsonb;
    rels oid[];
    toast oid[];
    privs text[] := ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER', 'MAINTAIN'];
BEGIN
    SELECT coalesce(array_agg(c.oid), '{}') INTO rels FROM pg_class c WHERE c.relnamespace = ANY (nsps);
    SELECT coalesce(array_agg(c.reltoastrelid), '{}') INTO toast FROM pg_class c WHERE c.oid = ANY (rels) AND c.reltoastrelid <> 0;
    toast := toast || coalesce((SELECT array_agg(i.indexrelid) FROM pg_index i WHERE i.indrelid = ANY (toast)), '{}');
    rels := rels || toast;
    -- Each object made after initdb, and whether it is the unit's: in one of its schemas, or a row
    -- that references one of its relations, the way oracle_describe finds them. The unit's own are
    -- compared there; the others have to be explained here.
    FOR cat, cond IN
        SELECT k.oid::regclass,
               coalesce((SELECT string_agg(format(CASE WHEN f.is_array THEN 'o.%I && $%s' ELSE 'o.%I = ANY ($%s)' END, f.fkcols[1],
                                                  CASE WHEN f.pktable = 'pg_class'::regclass THEN 1 ELSE 2 END), ' OR ')
                           FROM pg_get_catalog_foreign_keys() f
                          WHERE f.fktable = k.oid AND f.pktable IN ('pg_class'::regclass, 'pg_namespace'::regclass) AND cardinality(f.fkcols) = 1),
                        'false')
               || CASE WHEN k.oid IN ('pg_class'::regclass, 'pg_namespace'::regclass) THEN ' OR o.oid = ANY ($1) OR o.oid = ANY ($2)' ELSE '' END
          FROM pg_class k
          JOIN pg_attribute a ON a.attrelid = k.oid AND a.attname = 'oid' AND a.attnum > 0
         WHERE k.relnamespace = 'pg_catalog'::regnamespace AND k.relkind = 'r' AND k.oid <> 'pg_enum'::regclass
         ORDER BY k.relname
    LOOP
        EXECUTE format('SELECT jsonb_agg(jsonb_build_array(%s, o.oid, %s)) FROM %s o WHERE o.oid >= 16384', cat::oid, cond, cat)
            INTO found USING rels, nsps;
        IF found IS NOT NULL THEN
            objects := objects || found;
        END IF;
    END LOOP;
    -- A member (deptype e) is what explains an object outside the unit. A tie, a member's or a
    -- dependent's (x, DEPENDS ON EXTENSION), is what the unit's own objects must not have: nothing
    -- declares one, a dump leaves a member out, and dropping the extension drops a dependent.
    WITH r AS (SELECT (e ->> 0)::oid::regclass AS catalog, (e ->> 1)::oid AS oid, (e ->> 2)::boolean AS in_unit FROM jsonb_array_elements(objects) e),
         o AS (SELECT r.*, CASE r.catalog WHEN 'pg_largeobject_metadata'::regclass THEN 'pg_largeobject'::regclass ELSE r.catalog END AS classid,
                      row_number() OVER (PARTITION BY r.catalog ORDER BY r.oid) AS place FROM r),
         members AS (SELECT d.classid, d.objid, x.extname FROM pg_depend d JOIN pg_extension x ON x.oid = d.refobjid
                      WHERE d.refclassid = 'pg_extension'::regclass AND d.deptype = 'e'),
         of_members AS (SELECT DISTINCT ON (d.classid, d.objid) d.classid, d.objid, mm.extname
                          FROM pg_depend d JOIN members mm ON mm.classid = d.refclassid AND mm.objid = d.refobjid
                         WHERE d.deptype IN ('i', 'a') ORDER BY d.classid, d.objid, mm.extname),
         ties AS (SELECT d.classid, d.objid, jsonb_agg(DISTINCT jsonb_build_array(x.extname, d.deptype::text)
                                                       ORDER BY jsonb_build_array(x.extname, d.deptype::text)) AS ties
                    FROM pg_depend d JOIN pg_extension x ON x.oid = d.refobjid
                   WHERE d.refclassid = 'pg_extension'::regclass AND d.deptype IN ('e', 'x')
                   GROUP BY d.classid, d.objid)
    SELECT coalesce(jsonb_agg(jsonb_build_object(
               'catalog', o.catalog::text, 'type', i.type, 'schema', i.schema,
               'identity', CASE WHEN o.catalog = 'pg_largeobject_metadata'::regclass THEN 'number ' || o.place || ' in oid order' ELSE i.identity END,
               'temporary', coalesce(coalesce(i.schema, CASE WHEN o.catalog = 'pg_namespace'::regclass THEN i.identity END) ~ '^pg_(toast_)?temp(_[0-9]+)?$', false),
               'member', m.extname, 'of_member', om.extname, 'in_unit', o.in_unit,
               'ties', CASE WHEN o.in_unit THEN coalesce(t.ties, '[]') END)
             ORDER BY o.catalog::text, i.identity), '[]')
      INTO objects
      FROM o CROSS JOIN LATERAL pg_identify_object(o.classid, o.oid, 0) i
      LEFT JOIN members m ON m.classid = o.classid AND m.objid = o.oid
      LEFT JOIN of_members om ON om.classid = o.classid AND om.objid = o.oid
      LEFT JOIN ties t ON t.classid = o.classid AND t.objid = o.oid;

    RETURN jsonb_build_object(
        'objects', objects,
        -- In the order of their names, so that two passes, which make the same roles, list them alike.
        'roles', (SELECT coalesce(jsonb_agg(to_jsonb(r) || jsonb_build_object('rolpassword', r.rolpassword IS NOT NULL) ORDER BY r.rolname), '[]')
                    FROM pg_authid r WHERE r.oid >= 16384),
        'memberships', (SELECT coalesce(jsonb_agg(to_jsonb(m) || jsonb_build_object('oracle_identity',
                            pg_get_userbyid(m.member) || ' in ' || pg_get_userbyid(m.roleid))
                            ORDER BY pg_get_userbyid(m.member), pg_get_userbyid(m.roleid)), '[]')
                          FROM pg_auth_members m WHERE m.oid >= 16384),
        'settings', (SELECT coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object(
                         'oracle_database', (SELECT datname FROM pg_database WHERE oid = s.setdatabase),
                         'oracle_role', CASE WHEN s.setrole = 0 THEN NULL ELSE pg_get_userbyid(s.setrole) END)), '[]')
                       FROM pg_db_role_setting s),
        'database', (SELECT to_jsonb(d) || jsonb_build_object('oracle_owner', pg_get_userbyid(d.datdba),
                         'oracle_tablespace', (SELECT spcname FROM pg_tablespace WHERE oid = d.dattablespace))
                       FROM pg_database d WHERE d.datname = current_database()),
        'template', (SELECT to_jsonb(d) || jsonb_build_object('oracle_owner', pg_get_userbyid(d.datdba),
                         'oracle_tablespace', (SELECT spcname FROM pg_tablespace WHERE oid = d.dattablespace))
                       FROM pg_database d WHERE d.datname = 'template1'),
        'namespaces', (SELECT jsonb_agg(to_jsonb(n) || jsonb_build_object('oracle_owner', pg_get_userbyid(n.nspowner),
                           'oracle_acl', pg_temp.oracle_acl(coalesce(n.nspacl, acldefault('n', n.nspowner))),
                           'oracle_public', jsonb_build_object('USAGE', has_schema_privilege('public', n.oid, 'USAGE'),
                                                               'CREATE', has_schema_privilege('public', n.oid, 'CREATE')),
                           'oracle_role', jsonb_build_object('USAGE', has_schema_privilege(role, n.oid, 'USAGE'),
                                                             'CREATE', has_schema_privilege(role, n.oid, 'CREATE'))))
                         FROM pg_namespace n WHERE n.oid = ANY (nsps) OR n.nspname = ANY (around)),
        'default_acls', (SELECT coalesce(jsonb_agg(to_jsonb(a) || jsonb_build_object(
                             'oracle_role', pg_get_userbyid(a.defaclrole),
                             'oracle_schema', a.defaclnamespace::regnamespace::text,
                             'oracle_acl', pg_temp.oracle_acl(a.defaclacl))), '[]')
                           FROM pg_default_acl a),
        'extensions', (SELECT jsonb_agg(to_jsonb(x) || jsonb_build_object('oracle_owner', pg_get_userbyid(x.extowner),
                           'oracle_schema', x.extnamespace::regnamespace::text) ORDER BY x.extname)
                         FROM pg_extension x),
        -- Every relation, type and function of the unit's schemas, with its owner and its privileges
        -- as granted (the ACL, Postgres's default spelled out when it holds none) and, for a
        -- relation, as in effect for the service's role and for PUBLIC.
        'unit_acls', (SELECT coalesce(jsonb_agg(o ORDER BY o ->> 'object'), '[]') FROM (
            SELECT jsonb_build_object('object', c.oid::regclass::text, 'kind', c.relkind::text, 'owner', pg_get_userbyid(c.relowner),
                       'acl', pg_temp.oracle_acl(coalesce(c.relacl, acldefault((CASE WHEN c.relkind = 'S' THEN 's' ELSE 'r' END)::"char", c.relowner))),
                       'explicit', c.relacl IS NOT NULL,
                       'role', CASE WHEN c.relkind IN ('r', 'p', 'v', 'm', 'f') THEN
                                    (SELECT jsonb_object_agg(p, has_table_privilege(role, c.oid, p)) FROM unnest(privs) p)
                                    WHEN c.relkind = 'S' THEN (SELECT jsonb_object_agg(p, has_sequence_privilege(role, c.oid, p))
                                                               FROM unnest(ARRAY['SELECT', 'UPDATE', 'USAGE']) p) END,
                       'public', CASE WHEN c.relkind IN ('r', 'p', 'v', 'm', 'f') THEN
                                    (SELECT jsonb_object_agg(p, has_table_privilege('public', c.oid, p)) FROM unnest(privs) p)
                                    WHEN c.relkind = 'S' THEN (SELECT jsonb_object_agg(p, has_sequence_privilege('public', c.oid, p))
                                                               FROM unnest(ARRAY['SELECT', 'UPDATE', 'USAGE']) p) END,
                       'column_acls', (SELECT jsonb_agg(jsonb_build_array(a.attname, a.attacl::text[]) ORDER BY a.attnum)
                                         FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL)) AS o
              FROM pg_class c WHERE c.relnamespace = ANY (nsps)
            UNION ALL
            SELECT jsonb_build_object('object', 'type ' || t.oid::regtype::text, 'kind', 'type', 'owner', pg_get_userbyid(t.typowner),
                       'acl', pg_temp.oracle_acl(coalesce(t.typacl, acldefault('T', t.typowner))),
                       'explicit', t.typacl IS NOT NULL)
              FROM pg_type t WHERE t.typnamespace = ANY (nsps)
            UNION ALL
            SELECT jsonb_build_object('object', 'function ' || p.oid::regprocedure::text, 'kind', 'function', 'owner', pg_get_userbyid(p.proowner),
                       'acl', pg_temp.oracle_acl(coalesce(p.proacl, acldefault('f', p.proowner))),
                       'explicit', p.proacl IS NOT NULL,
                       'role', jsonb_build_object('EXECUTE', has_function_privilege(role, p.oid, 'EXECUTE')),
                       'public', jsonb_build_object('EXECUTE', has_function_privilege('public', p.oid, 'EXECUTE')))
              FROM pg_proc p WHERE p.pronamespace = ANY (nsps)) u),
        -- The objects made after initdb that are not the unit's: each holds the privileges its
        -- creator recorded in pg_init_privs (an extension's members), or none.
        'init_privs', (SELECT coalesce(jsonb_agg(jsonb_build_object('object', CASE WHEN o.place IS NOT NULL
                               THEN 'large object number ' || o.place || ' in oid order' ELSE (pg_identify_object(o.cat, o.oid, o.sub)).identity END,
                           'catalog', o.cat::text, 'acl', o.acl::text[], 'recorded', ip.initprivs::text[]) ORDER BY 1), '[]')
                         FROM (SELECT 'pg_class'::regclass AS cat, c.oid, 0 AS sub, c.relacl AS acl, NULL::bigint AS place FROM pg_class c
                                WHERE c.oid >= 16384 AND NOT c.relnamespace = ANY (nsps) AND c.relpersistence <> 't' AND NOT c.oid = ANY (toast)
                               UNION ALL
                               SELECT 'pg_class'::regclass, a.attrelid, a.attnum, a.attacl, NULL FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
                                WHERE a.attrelid >= 16384 AND a.attnum > 0 AND NOT c.relnamespace = ANY (nsps) AND c.relpersistence <> 't'
                                  AND a.attacl IS NOT NULL
                               UNION ALL
                               SELECT 'pg_proc'::regclass, p.oid, 0, p.proacl, NULL FROM pg_proc p
                                WHERE p.oid >= 16384 AND NOT p.pronamespace = ANY (nsps) AND p.pronamespace <> pg_my_temp_schema()
                               UNION ALL
                               SELECT 'pg_type'::regclass, t.oid, 0, t.typacl, NULL FROM pg_type t
                                WHERE t.oid >= 16384 AND NOT t.typnamespace = ANY (nsps) AND t.typnamespace <> pg_my_temp_schema()
                                  AND t.typnamespace::regnamespace::text !~ '^pg_(toast_)?temp_[0-9]+$'
                               UNION ALL
                               SELECT 'pg_namespace'::regclass, n.oid, 0, n.nspacl, NULL FROM pg_namespace n
                                WHERE n.oid >= 16384 AND NOT n.oid = ANY (nsps) AND NOT n.nspname = ANY (around) AND n.nspname !~ '^pg_(toast_)?temp_[0-9]+$'
                               UNION ALL
                               SELECT 'pg_language'::regclass, l.oid, 0, l.lanacl, NULL FROM pg_language l WHERE l.oid >= 16384
                               UNION ALL
                               SELECT 'pg_largeobject'::regclass, m.oid, 0, m.lomacl, row_number() OVER (ORDER BY m.oid) FROM pg_largeobject_metadata m WHERE m.oid >= 16384
                               UNION ALL
                               SELECT 'pg_foreign_data_wrapper'::regclass, w.oid, 0, w.fdwacl, NULL FROM pg_foreign_data_wrapper w WHERE w.oid >= 16384
                               UNION ALL
                               SELECT 'pg_foreign_server'::regclass, s.oid, 0, s.srvacl, NULL FROM pg_foreign_server s WHERE s.oid >= 16384) o
                         LEFT JOIN pg_init_privs ip ON ip.objoid = o.oid AND ip.classoid = o.cat AND ip.objsubid = o.sub
                        WHERE o.acl IS DISTINCT FROM ip.initprivs));
END
$oracle_database$;

-- What is attached to the extension `ext`, which the inventory above reads as the extension's: its members, what DEPENDS ON
-- EXTENSION ties to it, and what a member holds internally or automatically (an operator class's operators, a type's array type).
-- Each by its catalog, type and identity, with the privileges pg_init_privs recorded for it and its owner, read from the column of its
-- catalog that references a role (none for a row with no owner, an operator family's operator say). Those columns are read once, a
-- catalog to its column: pg_get_catalog_foreign_keys() lists every catalog's keys, a cost not to pay again for each object.
CREATE FUNCTION pg_temp.oracle_attached(ext name) RETURNS jsonb LANGUAGE plpgsql AS $oracle_attached$
DECLARE
    result jsonb := '[]';
    a record;
    col text;
    owner text;
    owners constant jsonb := (SELECT jsonb_object_agg(k.catalog, k.col) FROM (
        SELECT f.fktable::regclass::text AS catalog, (array_agg(f.fkcols[1] ORDER BY f.fkcols[1]))[1]::text AS col
          FROM pg_get_catalog_foreign_keys() f
         WHERE f.pktable = 'pg_authid'::regclass AND cardinality(f.fkcols) = 1 AND NOT f.is_array
         GROUP BY f.fktable) k);
BEGIN
    FOR a IN
        WITH tied AS (SELECT d.classid, d.objid, d.deptype FROM pg_depend d JOIN pg_extension x ON x.oid = d.refobjid
                       WHERE d.refclassid = 'pg_extension'::regclass AND d.deptype IN ('e', 'x') AND x.extname = ext),
             attached AS (SELECT t.classid, t.objid FROM tied t
                          UNION
                          SELECT d.classid, d.objid FROM pg_depend d JOIN tied t ON t.deptype = 'e' AND t.classid = d.refclassid AND t.objid = d.refobjid
                           WHERE d.deptype IN ('i', 'a'))
        SELECT at.classid, at.objid, i.type, i.identity, ip.initprivs::text[] AS initprivs
          FROM attached at CROSS JOIN LATERAL pg_identify_object(at.classid, at.objid, 0) i
          LEFT JOIN pg_init_privs ip ON ip.classoid = at.classid AND ip.objoid = at.objid AND ip.objsubid = 0
         ORDER BY at.classid::regclass::text, i.identity
    LOOP
        col := owners ->> a.classid::regclass::text;
        owner := NULL;
        IF col IS NOT NULL THEN
            EXECUTE format('SELECT pg_get_userbyid(%I) FROM %s WHERE oid = $1', col, a.classid::regclass) INTO owner USING a.objid;
        END IF;
        result := result || jsonb_build_array(jsonb_build_array(a.classid::regclass::text, a.type, a.identity, a.initprivs, owner));
    END LOOP;
    RETURN result;
END
$oracle_attached$;

-- What is attached to the extension `ext` as installed, beside what the extension's own script attaches on this server: the extension
-- dropped and made again, in the schema `nsp` the policy names and at the version installed, then read the same way. The live catalog
-- cannot explain itself -- ALTER EXTENSION ... ADD makes anything a member, and records its privileges in pg_init_privs as it adds it --
-- so membership is compared with a creation no statement of the install wrote. In a subtransaction always undone: nothing of it stays.
CREATE FUNCTION pg_temp.oracle_extension(ext name, nsp name) RETURNS jsonb LANGUAGE plpgsql AS $oracle_extension$
DECLARE
    installed jsonb := pg_temp.oracle_attached(ext);
    version text := (SELECT x.extversion FROM pg_extension x WHERE x.extname = ext);
    fresh jsonb;
    failure text;
BEGIN
    BEGIN
        EXECUTE format('DROP EXTENSION %I CASCADE', ext);
        EXECUTE format('CREATE EXTENSION %I SCHEMA %I VERSION %L', ext, nsp, version);
        fresh := pg_temp.oracle_attached(ext);
        RAISE EXCEPTION 'undone' USING ERRCODE = 'OR001';
    EXCEPTION
        WHEN SQLSTATE 'OR001' THEN NULL;
        WHEN OTHERS THEN failure := SQLSTATE || ' ' || SQLERRM;
    END;
    RETURN jsonb_build_object('installed', installed, 'fresh', fresh, 'failure', failure);
END
$oracle_extension$;
