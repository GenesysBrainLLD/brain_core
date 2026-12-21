-- core.space_lexicon_made(), _gone() and _tidied(key): a Space's partitions of core.passage_lexicon (its passages' words and vectors, its
-- BM25 index) and core.record_vectors (its records' vectors), each with its table's HNSW index, made and dropped at the commits that make
-- and delete the Space, the service's role holding on both what grants.sql's default privileges give, MAINTAIN among them; and a cut
-- rebuild's invalid indexes dropped where no statement holds their partition. Each runs as the schema's installer, owner of every table,
-- EXECUTE as Postgres grants it; a name is a Space's MD5 key (%I, to_regclass).
CREATE OR REPLACE FUNCTION "core"."space_lexicon_made"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
AS $space_lexicon_made$
DECLARE
    space_key text := pg_catalog.md5(NEW.project_id || '/' || NEW.cluster_id);
    parent text;
    unsampled text;
    held record;
BEGIN
    -- A leaf takes no statistics target of its parent's: each column and each index key its parent samples none of, it samples none of.
    FOREACH parent IN ARRAY ARRAY['passage_lexicon', 'record_vectors'] LOOP
        EXECUTE pg_catalog.format('CREATE TABLE IF NOT EXISTS core.%I PARTITION OF core.%I FOR VALUES IN (%L)', parent || '_' || space_key, parent, space_key);
        SELECT pg_catalog.string_agg(pg_catalog.format('ALTER COLUMN %I SET STATISTICS 0', a.attname), ', ' ORDER BY a.attnum) INTO unsampled
            FROM pg_catalog.pg_attribute a
            WHERE a.attrelid = pg_catalog.to_regclass(pg_catalog.format('core.%I', parent)) AND a.attnum > 0 AND NOT a.attisdropped AND a.attstattarget = 0;
        IF unsampled IS NOT NULL THEN
            EXECUTE pg_catalog.format('ALTER TABLE core.%I %s', parent || '_' || space_key, unsampled);
        END IF;
        FOR held IN SELECT c.relname, a.attnum FROM pg_catalog.pg_index x JOIN pg_catalog.pg_class c ON c.oid = x.indexrelid
                JOIN pg_catalog.pg_inherits h ON h.inhrelid = x.indexrelid
                JOIN pg_catalog.pg_attribute p ON p.attrelid = h.inhparent AND p.attnum > 0 AND p.attstattarget = 0
                JOIN pg_catalog.pg_attribute a ON a.attrelid = x.indexrelid AND a.attnum = p.attnum
            WHERE x.indrelid = pg_catalog.to_regclass(pg_catalog.format('core.%I', parent || '_' || space_key)) ORDER BY c.relname, a.attnum LOOP
            EXECUTE pg_catalog.format('ALTER INDEX core.%I ALTER COLUMN %s SET STATISTICS 0', held.relname, held.attnum);
        END LOOP;
    END LOOP;
    EXECUTE pg_catalog.format('CREATE INDEX IF NOT EXISTS %I ON core.%I USING bm25 (lexicon) WITH (text_config = %L)',
        'passage_lexicon_' || space_key || '_bm25', 'passage_lexicon_' || space_key, 'english');
    RETURN NULL;
END
$space_lexicon_made$;

-- At the commit that deletes the Space, after its cascade took the partitions' rows: each parent alone (ONLY) and its leaf locked NOWAIT,
-- in the order a writer of a leaf takes them, so that the drop waits for no statement and no statement waits in line behind it; one holding
-- either puts the commit off (55P03), and the deletion with it. Its section is the drop of two leaves with their indexes and the commit.
CREATE OR REPLACE FUNCTION "core"."space_lexicon_gone"()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
AS $space_lexicon_gone$
DECLARE
    space_key text := pg_catalog.md5(OLD.project_id || '/' || OLD.cluster_id);
    parent text;
BEGIN
    FOREACH parent IN ARRAY ARRAY['passage_lexicon', 'record_vectors'] LOOP
        CONTINUE WHEN pg_catalog.to_regclass(pg_catalog.format('core.%I', parent || '_' || space_key)) IS NULL;
        EXECUTE pg_catalog.format('LOCK TABLE ONLY core.%I, core.%I IN ACCESS EXCLUSIVE MODE NOWAIT', parent, parent || '_' || space_key);
        EXECUTE pg_catalog.format('DROP TABLE core.%I', parent || '_' || space_key);
    END LOOP;
    RETURN NULL;
END
$space_lexicon_gone$;

-- Before a rebuild: the invalid indexes of the Space's partition, by its key, which a concurrent rebuild cut short leaves (its new index, or
-- its old one), dropped once the partition is locked NOWAIT, so that no statement of the Space waits in line behind a drop; all kept where
-- a statement holds the partition (55P03), which puts nothing off. `present`: false when the Space has no partition, deleted since; `kept`:
-- the newest kept leftover's making, its pg_class row's xmin read in 64 bits against the next xid (snapshotsBefore), or none.
CREATE OR REPLACE FUNCTION "core"."space_lexicon_tidied"(space_key text, OUT present boolean, OUT kept bigint)
RETURNS record
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
AS $space_lexicon_tidied$
DECLARE
    leaf regclass := pg_catalog.to_regclass(pg_catalog.format('core.%I', 'passage_lexicon_' || space_key));
    next bigint := pg_catalog.pg_snapshot_xmax(pg_catalog.pg_current_snapshot())::pg_catalog.text::pg_catalog.int8;
    leftovers text[];
    made bigint;
    leftover text;
BEGIN
    present := leaf IS NOT NULL;
    IF NOT present THEN
        RETURN;
    END IF;
    SELECT pg_catalog.array_agg(c.relname::pg_catalog.text ORDER BY c.relname),
            pg_catalog.max(next - (next - c.xmin::pg_catalog.text::pg_catalog.int8) % 4294967296)
        INTO leftovers, made
        FROM pg_catalog.pg_index AS i JOIN pg_catalog.pg_class AS c ON c.oid = i.indexrelid
        WHERE i.indrelid = leaf AND NOT i.indisvalid;
    IF leftovers IS NULL THEN
        RETURN;
    END IF;
    BEGIN
        EXECUTE pg_catalog.format('LOCK TABLE ONLY %s IN ACCESS EXCLUSIVE MODE NOWAIT', leaf);
    EXCEPTION WHEN lock_not_available THEN
        kept := made;
        RETURN;
    END;
    FOREACH leftover IN ARRAY leftovers LOOP
        EXECUTE pg_catalog.format('DROP INDEX IF EXISTS core.%I', leftover);
    END LOOP;
END
$space_lexicon_tidied$;
