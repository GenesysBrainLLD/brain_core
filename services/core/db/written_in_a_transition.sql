-- core.written_in_a_transition() -> at the commit (deferred-triggers.json), whether the transaction inserting a row of a stage moved
-- its document, as core.transition_noted noted, else GB010: a transition's erasure mark holds its own transaction's rows alone, and a
-- late row masked before an erasure would bring her back. Events fire in queue order: a row before its transition is refused, and the
-- writer writes none by a CTE in its statement, queued in no fixed order. Not held: an update in place, no trigger telling it from an
-- erasure's, and a forged setting (stageNets.test.ts).
CREATE OR REPLACE FUNCTION "core"."written_in_a_transition"()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $written_in_a_transition$
DECLARE
    document text;
BEGIN
    IF TG_TABLE_NAME = 'record_participants' THEN
        SELECT m.document_id INTO document FROM core.memories AS m
         WHERE m.project_id = NEW.project_id AND m.cluster_id = NEW.cluster_id AND m.memory_id = NEW.memory_id;
        IF document IS NULL THEN
            RETURN NULL;
        END IF;
    ELSE
        document := NEW.document_id;
    END IF;
    IF NOT ((NEW.project_id || '/' || document)
            = ANY (string_to_array(coalesce(current_setting('genesysbrain.transitions', true), ''), ','))) THEN
        PERFORM core.raise_gb('GB010', NULL);
    END IF;
    RETURN NULL;
END
$written_in_a_transition$;
