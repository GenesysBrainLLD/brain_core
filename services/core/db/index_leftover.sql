-- core.index_leftover_dropped(leftover): the index of core that a concurrent rebuild cut short left beside another, by its own name, dropped:
-- whether it was. Every write of its table keeps it up, and it holds what the rebuild was to take. Only an index that is invalid and has the
-- name Postgres gives such a one, the one being made or the one replaced, is dropped; and none while its rebuild runs, which holds its table
-- SHARE UPDATE EXCLUSIVE from its beginning to its end, as this takes it first, waiting for nobody. A drop wants the table alone: it waits
-- for those who read or write it then, whoever comes after waiting behind it, no longer than its lock_timeout; refused, it holds nobody and
-- is asked again (services/core/src/repositories/indexRebuild.ts). It runs as the schema's installer, owner of every table, EXECUTE as
-- Postgres grants it.
CREATE OR REPLACE FUNCTION "core"."index_leftover_dropped"(leftover text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
SET lock_timeout = '500ms'
AS $index_leftover_dropped$
DECLARE
    held regclass;
BEGIN
    SELECT i.indrelid INTO held FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid
        WHERE x.relnamespace = 'core'::pg_catalog.regnamespace AND x.relname = leftover AND x.relname ~ '_cc(new|old)[0-9]*$' AND NOT i.indisvalid;
    IF held IS NULL THEN
        RETURN false;
    END IF;
    EXECUTE pg_catalog.format('LOCK TABLE ONLY %s IN SHARE UPDATE EXCLUSIVE MODE NOWAIT', held);
    EXECUTE pg_catalog.format('LOCK TABLE ONLY %s IN ACCESS EXCLUSIVE MODE', held);
    -- Read again now that nobody else holds the table: a rebuild that ended between the two has dropped it, or made it valid.
    PERFORM 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid
        WHERE x.relnamespace = 'core'::pg_catalog.regnamespace AND x.relname = leftover AND i.indrelid = held AND NOT i.indisvalid;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    EXECUTE pg_catalog.format('DROP INDEX core.%I', leftover);
    RETURN true;
EXCEPTION WHEN lock_not_available THEN
    RETURN false;
END
$index_leftover_dropped$;
