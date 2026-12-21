-- core.fingerprint_holds() -> at the commit of a first stage (deferred-triggers.json), whether the fingerprint its row stores is its
-- passages' (core.source_fingerprint), else GB011, theirs its hint: one not theirs would let a record of another source pass the net
-- (memories_source_fk). Deferred, the passages coming after the transition; the row read by its key as the commit finds it, not the
-- event's NEW, so that a stage storing it after its passages, or moving the row twice, is held to what it committed, and a key changed
-- since reads as deleted (stageNets.test.ts).
CREATE OR REPLACE FUNCTION "core"."fingerprint_holds"()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $fingerprint_holds$
DECLARE
    stored text;
    computed text;
BEGIN
    SELECT d.source_fingerprint INTO stored FROM core.documents AS d
     WHERE d.project_id = NEW.project_id AND d.document_id = NEW.document_id;
    IF stored IS NULL THEN
        RETURN NULL;
    END IF;
    computed := core.source_fingerprint(NEW.project_id, NEW.document_id);
    IF stored IS DISTINCT FROM computed THEN
        PERFORM core.raise_gb('GB011', computed);
    END IF;
    RETURN NULL;
END
$fingerprint_holds$;
