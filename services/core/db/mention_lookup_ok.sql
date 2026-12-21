-- core.mention_lookup_ok(jsonb, text[]) -> whether a passage's lookup pairs have their form: an array of at most 1,024 pairs, each an
-- object of exactly a key -- ml1_ and 64 lowercase hex --, an anchor -- a person's tag the row's tags hold, so that an erasure finds
-- the pair by the row's tags -- and a component, first or surname; each pair once. Copied into ddl.sql byte for byte by
-- the emitter; PL/pgSQL, its path pinned, IMMUTABLE STRICT PARALLEL SAFE, for core.value_subjects_ok's reasons (value_subjects_ok.sql).
CREATE OR REPLACE FUNCTION "core"."mention_lookup_ok"("pairs" jsonb, "tags" text[])
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $mention_lookup_ok$
DECLARE
    pair jsonb;
    one text;
    seen text[] := '{}';
BEGIN
    IF jsonb_typeof(pairs) <> 'array' OR jsonb_array_length(pairs) > 1024 THEN
        RETURN false;
    END IF;
    FOR pair IN SELECT p.value FROM jsonb_array_elements(pairs) AS p LOOP
        IF jsonb_typeof(pair) <> 'object' OR (SELECT count(*) FROM jsonb_object_keys(pair)) <> 3 THEN
            RETURN false;
        END IF;
        IF jsonb_typeof(pair -> 'key') IS DISTINCT FROM 'string' OR jsonb_typeof(pair -> 'anchor') IS DISTINCT FROM 'string'
           OR jsonb_typeof(pair -> 'component') IS DISTINCT FROM 'string' THEN
            RETURN false;
        END IF;
        IF pair ->> 'key' !~ '^ml1_[a-f0-9]{64}$' OR pair ->> 'anchor' !~ '^\[PERSON_[0-9a-f]{16}\]$'
           OR pair ->> 'component' NOT IN ('first', 'surname') THEN
            RETURN false;
        END IF;
        IF (pair ->> 'anchor' = ANY (tags)) IS NOT TRUE THEN
            RETURN false;
        END IF;
        one := (pair ->> 'key') || ' ' || (pair ->> 'anchor') || ' ' || (pair ->> 'component');
        IF one = ANY (seen) THEN
            RETURN false;
        END IF;
        seen := seen || one;
    END LOOP;
    RETURN true;
END
$mention_lookup_ok$;
