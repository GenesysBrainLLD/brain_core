-- The privileges and owners of what initdb made, for gate 13's oracle (tools/db/oracle.ts). By hand, run in two databases and compare:
--   psql "$DATABASE_URL" -X -t -A -f tools/db/oracle-initdb.sql
-- Every object initdb made (oid below 16384) that carries an owner or privileges, one line each, the same in any database CREATE
-- DATABASE copied from template1 unless something granted or revoked on it since; a collation's line carries its provider last, which
-- the oracle counts, with the lines of each catalog, for gate 13's report. Plain SQL, no function: the oracle runs it in template1 as
-- well, where it must create nothing. The catalogs are listed, and the oracle checks the list against every catalog that has an owner
-- or a privilege column on this server. Schema public is left out: the grants policy governs it. Read, here and in template1, under
-- the catalog's path alone, which the oracle sets first in each of its psql calls (tools/db/oracle.ts, OWN_PATH): its names are the
-- catalog's whatever a schema of the database's path holds.
SELECT 'oracle-initdb' || chr(9) || chr(9) || coalesce(jsonb_agg(jsonb_build_array(o.cat::text, o.oid::text, o.sub, coalesce(pg_get_userbyid(o.owner), '-'),
                                                               o.acl::text[], (pg_identify_object(CASE o.cat WHEN 'pg_attribute'::regclass THEN 'pg_class'::regclass
                                                                   WHEN 'pg_largeobject_metadata'::regclass THEN 'pg_largeobject'::regclass ELSE o.cat END, o.oid, o.sub)).identity,
                                                               CASE WHEN o.cat = 'pg_collation'::regclass
                                                                    THEN (SELECT c.collprovider::text FROM pg_collation c WHERE c.oid = o.oid) END)
                                                 ORDER BY o.cat::text, o.oid, o.sub), '[]')::text
  FROM (SELECT 'pg_class'::regclass AS cat, c.oid, 0 AS sub, c.relowner AS owner, c.relacl AS acl FROM pg_class c
        UNION ALL SELECT 'pg_attribute'::regclass, a.attrelid, a.attnum, NULL, a.attacl FROM pg_attribute a WHERE a.attnum > 0 AND a.attacl IS NOT NULL
        UNION ALL SELECT 'pg_proc'::regclass, p.oid, 0, p.proowner, p.proacl FROM pg_proc p
        UNION ALL SELECT 'pg_namespace'::regclass, n.oid, 0, n.nspowner, n.nspacl FROM pg_namespace n WHERE n.nspname <> 'public'
        UNION ALL SELECT 'pg_type'::regclass, t.oid, 0, t.typowner, t.typacl FROM pg_type t
        UNION ALL SELECT 'pg_language'::regclass, l.oid, 0, l.lanowner, l.lanacl FROM pg_language l
        UNION ALL SELECT 'pg_operator'::regclass, p.oid, 0, p.oprowner, NULL FROM pg_operator p
        UNION ALL SELECT 'pg_opclass'::regclass, p.oid, 0, p.opcowner, NULL FROM pg_opclass p
        UNION ALL SELECT 'pg_opfamily'::regclass, p.oid, 0, p.opfowner, NULL FROM pg_opfamily p
        UNION ALL SELECT 'pg_collation'::regclass, p.oid, 0, p.collowner, NULL FROM pg_collation p
        UNION ALL SELECT 'pg_conversion'::regclass, p.oid, 0, p.conowner, NULL FROM pg_conversion p
        UNION ALL SELECT 'pg_ts_config'::regclass, p.oid, 0, p.cfgowner, NULL FROM pg_ts_config p
        UNION ALL SELECT 'pg_ts_dict'::regclass, p.oid, 0, p.dictowner, NULL FROM pg_ts_dict p
        UNION ALL SELECT 'pg_extension'::regclass, p.oid, 0, p.extowner, NULL FROM pg_extension p
        UNION ALL SELECT 'pg_event_trigger'::regclass, p.oid, 0, p.evtowner, NULL FROM pg_event_trigger p
        UNION ALL SELECT 'pg_foreign_data_wrapper'::regclass, p.oid, 0, p.fdwowner, p.fdwacl FROM pg_foreign_data_wrapper p
        UNION ALL SELECT 'pg_foreign_server'::regclass, p.oid, 0, p.srvowner, p.srvacl FROM pg_foreign_server p
        UNION ALL SELECT 'pg_largeobject_metadata'::regclass, p.oid, 0, p.lomowner, p.lomacl FROM pg_largeobject_metadata p
        UNION ALL SELECT 'pg_statistic_ext'::regclass, p.oid, 0, p.stxowner, NULL FROM pg_statistic_ext p
        UNION ALL SELECT 'pg_publication'::regclass, p.oid, 0, p.pubowner, NULL FROM pg_publication p
        UNION ALL SELECT 'pg_default_acl'::regclass, p.oid, 0, p.defaclrole, p.defaclacl FROM pg_default_acl p) o
 WHERE o.oid < 16384;
