-- core.tags_hold(text[], text[], text) -> whether each match of the pattern anywhere in the texts is one of the tags: an erasure finds
-- a row by her handles, so a text naming her by a tag its row's tags lack would keep her for good; participant rows are not held.
-- The CHECKs (tagsHeld) pass IDENTITY_TAG_ANYWHERE (columns.ts), no copy of gbtag/1's types here: an advanced
-- regular expression with no director and no embedded option, which the body wraps in ^(?:...)$. Never NULL, on which a CHECK passes;
-- tools/db/tags-hold.sql holds its answers, stageNets.test.ts its CHECKs.
CREATE OR REPLACE FUNCTION "core"."tags_hold"("tags" text[], "texts" text[], "pattern" text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $tags_hold$
DECLARE
    whole text;
    held text[] := '{}';
    tag text;
    t text;
    rest text;
BEGIN
    IF pattern IS NULL THEN
        RETURN false;
    END IF;
    IF texts IS NULL THEN
        RETURN true;
    END IF;
    whole := '^(?:' || pattern || ')$';
    IF tags IS NOT NULL THEN
        FOREACH tag IN ARRAY tags LOOP
            IF tag ~ whole THEN
                held := held || tag;
            END IF;
        END LOOP;
    END IF;
    FOREACH t IN ARRAY texts LOOP
        CONTINUE WHEN t IS NULL;
        rest := t;
        FOREACH tag IN ARRAY held LOOP
            rest := replace(rest, tag, ' ');
        END LOOP;
        IF rest ~ pattern THEN
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END
$tags_hold$;
