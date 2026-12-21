-- core.all_match(text[], text, int4range) -> whether every element of a list is a value whose length, in code points, is in the range, and which
-- the pattern matches. Copied into ddl.sql byte for byte. A CHECK reads no element of an open list itself, and a pattern on the
-- elements joined takes one holding the separator for two. The length is apart, since a pattern's {m,n} counts to 255 and is far slower. A loop in
-- PL/pgSQL runs without the executor; its path is pinned, pg_temp last, since its names, the type text among them, resolve under its caller's.
-- tools/db/lists.sql holds its form, its pin, its answers and what the CHECKs hand it; tools/db/service-role.ts its pin as svc_core.
CREATE OR REPLACE FUNCTION "core"."all_match"("list" text[], "pattern" text, "lengths" int4range)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $all_match$
DECLARE
    element text;
BEGIN
    FOREACH element IN ARRAY list LOOP
        IF element IS NULL OR NOT (char_length(element) <@ lengths AND element ~ pattern) THEN
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END
$all_match$;
