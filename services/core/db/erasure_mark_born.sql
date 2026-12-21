-- core.erasure_mark_born() -> at the commit of a transaction that made a project (deferred-triggers.json), the project's row of its
-- erasure mark at 0 (core.erasure_marks), the row every writer holds FOR SHARE before any row it writes (sealedIngestFacts.ts): at the
-- commit, the emitter's one form of trigger, so that the row commits with its project and no transaction sees one without the other. A
-- project deleted in the same transaction, its event fired all the same, is read by its key as the commit finds it and writes nothing,
-- where its row would fail erasure_marks_project_fk; a row the transaction wrote is kept. Its search_path pinned, as the schema's others'.
CREATE OR REPLACE FUNCTION "core"."erasure_mark_born"()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
AS $erasure_mark_born$
BEGIN
    INSERT INTO core.erasure_marks AS m (project_id, mark)
    SELECT p.project_id, 0 FROM core.projects AS p WHERE p.project_id = NEW.project_id
    ON CONFLICT (project_id) DO NOTHING;
    RETURN NULL;
END
$erasure_mark_born$;
