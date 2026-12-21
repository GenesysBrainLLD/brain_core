-- core.all_distinct(text[]) -> whether every element of a list is a value and no two are equal. Copied into ddl.sql byte for byte.
-- A CHECK holds no subquery, so one that counts distinct elements calls this: in PL/pgSQL, which keeps its query's plan for the session, where
-- an SQL body holding a subquery is planned again in every statement. Its path is pinned, since PL/pgSQL resolves its names under its caller's;
-- plan_cache_mode is auto, since the product's client forces a custom plan (packages/db/src/index.ts), which would plan it for every row.
-- tools/db/lists.sql holds its form, its pin, its answers and what the CHECKs hand it.
CREATE OR REPLACE FUNCTION "core"."all_distinct"("list" text[])
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $all_distinct$
BEGIN
    RETURN (SELECT count(DISTINCT e) = cardinality(list) FROM unnest(list) AS e);
END
$all_distinct$;
