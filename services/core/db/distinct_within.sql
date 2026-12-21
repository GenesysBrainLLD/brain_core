-- core.distinct_within(text[], integer) -> whether a list names at most so many distinct values. Copied into ddl.sql byte for byte.
-- A CHECK holds no subquery, so one that bounds two lists together, a value in both counted once -- an API key's two cones of
-- Spaces -- calls this on their concatenation: in PL/pgSQL, which keeps its query's plan for the session, its path pinned and its plan
-- cache mode auto for the reasons core.all_distinct's are (services/core/db/all_distinct.sql). tools/db/lists.sql holds its answers.
CREATE OR REPLACE FUNCTION "core"."distinct_within"("list" text[], "most" integer)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $distinct_within$
BEGIN
    RETURN (SELECT count(DISTINCT e) <= most FROM unnest(list) AS e);
END
$distinct_within$;
