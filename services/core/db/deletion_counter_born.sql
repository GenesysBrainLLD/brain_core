-- core.deletion_counter_born() -> at the commit of a transaction that made a Space (deferred-triggers.json), the Space's row of its deletion
-- counter at 0 (core.deletion_counters), the row a chat turn's write holds FOR SHARE NOWAIT and every deletion of the Space's rows moves
-- first: at the commit, the emitter's one form of trigger, so that the row commits with its Space whatever wrote it. A Space deleted in
-- the same transaction, its event fired all the same, is read by its key as the commit finds it and writes nothing. Its search_path pinned.
CREATE OR REPLACE FUNCTION "core"."deletion_counter_born"()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
AS $deletion_counter_born$
BEGIN
    INSERT INTO core.deletion_counters AS d (project_id, cluster_id, counter)
    SELECT c.project_id, c.cluster_id, 0 FROM core.clusters AS c WHERE c.project_id = NEW.project_id AND c.cluster_id = NEW.cluster_id
    ON CONFLICT (project_id, cluster_id) DO NOTHING;
    RETURN NULL;
END
$deletion_counter_born$;
