-- core.change_ticketed() -> the function of the constraint triggers on core.document_changes (deferred-triggers.json): at the commit, a change
-- row its transaction wrote takes, under its project's advisory lock -- the vocabulary's key, which the commits of its counts take too -- the next
-- value of core.vocabulary_generations as its ticket. The lock is let go once the commit is visible, so that a project's tickets follow the order
-- of its commits and a follower whose cursor passed a ticket meets no commit below it. A row gone since, or stamped already, takes none.
-- Copied into ddl.sql byte for byte; its search_path pinned, EXECUTE PUBLIC's, as the schema's other functions'.
CREATE OR REPLACE FUNCTION "core"."change_ticketed"()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $change_ticketed$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(json_build_array('vocabulary', NEW.project_id)::text, 0));
    UPDATE core.document_changes AS c SET ticket = nextval('core.vocabulary_generations'::regclass)
     WHERE c.project_id = NEW.project_id AND c.document_id = NEW.document_id AND c.ticket IS NULL;
    RETURN NULL;
END
$change_ticketed$;
