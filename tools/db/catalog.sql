-- Every object the catalog holds in the core schema, one tagged row each.
--   psql "$DATABASE_URL" -tA -F '\t' -f tools/db/catalog.sql
-- Read by tools/db/check.ts, which compares this against the object names services/core/db/ddl.sql
-- says it creates, in both directions: a declared object the catalog does not have, and a catalog
-- object nothing declared. A catalog query and not a count of the file: a CREATE TABLE that returns
-- without error has not promised that every constraint inside it was accepted as intended, and a
-- statement that never reached the server at all reports nothing, while a count of the file counts it.
-- `index` includes the indexes Postgres creates for a primary key or a unique constraint, because the
-- schema's emitter renders uniqueness as CREATE UNIQUE INDEX rather than as a table constraint — so in
-- this schema a unique index IS the declared object, and pg_constraint holds no 'u' row at all.

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an
-- exact type, made in a schema the database's path names, is chosen over pg_catalog's, and this file
-- counts and compares with them: such a cardinality(text[]) answering 0 passes a file that counts its
-- failures, though every case disagrees. pg_temp last: it is never searched for a function or an
-- operator, and listed, it is searched after the catalog for a type or a relation.
SET search_path TO pg_catalog, pg_temp;

SELECT 'table'::text AS kind,
       c.relname::text AS name,
       ''::text AS detail
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'core' AND c.relkind IN ('r', 'p') AND NOT c.relispartition

UNION ALL
SELECT CASE con.contype
           WHEN 'c' THEN 'check'
           WHEN 'f' THEN 'fk'
           WHEN 'p' THEN 'pk'
           WHEN 'u' THEN 'unique'
           ELSE 'constraint:' || con.contype::text
       END,
       con.conname::text,
       con.conrelid::regclass::text
  FROM pg_constraint con
  JOIN pg_namespace n ON n.oid = con.connamespace
 WHERE n.nspname = 'core'

UNION ALL
SELECT 'index', i.indexname::text, i.tablename::text
  FROM pg_indexes i
 WHERE i.schemaname = 'core'

ORDER BY 1, 2;
