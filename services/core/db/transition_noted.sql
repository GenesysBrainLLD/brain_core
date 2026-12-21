-- core.transition_noted() -> at the commit of a transition (deferred-triggers.json, its WHENs), `<project_id>/<document_id>` noted once
-- in the transaction's setting genesysbrain.transitions, comma-joined, no project's or document's id holding a comma
-- (projects_project_id_format, documents_document_id_chk), for core.written_in_a_transition: a row of a stage a transaction writes
-- without moving its document is held by no erasure mark. A session can forge it: a net for the writer's mistakes, never a boundary
-- against the service's own role (stageNets.test.ts).
CREATE OR REPLACE FUNCTION "core"."transition_noted"()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
AS $transition_noted$
DECLARE
    noted text := coalesce(current_setting('genesysbrain.transitions', true), '');
    transition text := NEW.project_id || '/' || NEW.document_id;
BEGIN
    IF NOT (transition = ANY (string_to_array(noted, ','))) THEN
        PERFORM set_config('genesysbrain.transitions', CASE WHEN noted = '' THEN transition ELSE noted || ',' || transition END, true);
    END IF;
    RETURN NULL;
END
$transition_noted$;
