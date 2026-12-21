-- core.vocabulary_counted() -> the function of the constraint triggers on core.vocabulary_units (deferred-triggers.json): at the commit,
-- each entry and id of a unit counted in the parts its audience gives it (core.vocabulary_parts), once more inserted, once less deleted,
-- both changed, a count at 0 deleted; each part changed takes core.vocabulary_generations' next value, one left with no count deleted,
-- so that a part made again meets no old generation. Under the project's advisory lock; a project gone counts nothing.
-- Copied into ddl.sql byte for byte; its search_path pinned, EXECUTE PUBLIC's, as the schema's other functions'.
CREATE OR REPLACE FUNCTION "core"."vocabulary_counted"()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $vocabulary_counted$
DECLARE
    part record;
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(json_build_array('vocabulary', OLD.project_id)::text, 0));
        FOR part IN SELECT p.kind, p.space_id, p.owner_kind, p.owner_id FROM (VALUES
                (CASE WHEN OLD.audience_space IS NULL THEN 'catalog' WHEN OLD.audience_published THEN 'published' ELSE 'unpublished' END,
                    coalesce(OLD.audience_space, ''), coalesce(OLD.audience_owner_kind, ''), coalesce(OLD.audience_owner_id, '')),
                (CASE WHEN OLD.audience_published THEN 'space' END, OLD.audience_space, '', '')) AS p(kind, space_id, owner_kind, owner_id)
            WHERE p.kind IS NOT NULL
        LOOP
            WITH gone AS (SELECT DISTINCT g.value FROM unnest(OLD.entries || OLD.ids) AS g(value)),
            emptied AS (
                DELETE FROM core.vocabulary_counts AS c USING gone
                 WHERE c.project_id = OLD.project_id AND c.kind = part.kind AND c.space_id = part.space_id AND c.owner_kind = part.owner_kind
                   AND c.owner_id = part.owner_id AND c.value = gone.value AND c.units <= 1
            )
            UPDATE core.vocabulary_counts AS c SET units = c.units - 1 FROM gone
             WHERE c.project_id = OLD.project_id AND c.kind = part.kind AND c.space_id = part.space_id AND c.owner_kind = part.owner_kind
               AND c.owner_id = part.owner_id AND c.value = gone.value AND c.units > 1;
            IF EXISTS (SELECT 1 FROM core.vocabulary_counts AS c WHERE c.project_id = OLD.project_id AND c.kind = part.kind
                    AND c.space_id = part.space_id AND c.owner_kind = part.owner_kind AND c.owner_id = part.owner_id) THEN
                UPDATE core.vocabulary_parts AS g SET generation = nextval('core.vocabulary_generations'::regclass)
                 WHERE g.project_id = OLD.project_id AND g.kind = part.kind AND g.space_id = part.space_id AND g.owner_kind = part.owner_kind
                   AND g.owner_id = part.owner_id;
            ELSE
                DELETE FROM core.vocabulary_parts AS g
                 WHERE g.project_id = OLD.project_id AND g.kind = part.kind AND g.space_id = part.space_id AND g.owner_kind = part.owner_kind
                   AND g.owner_id = part.owner_id;
            END IF;
        END LOOP;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') AND cardinality(NEW.entries) + cardinality(NEW.ids) > 0
        AND EXISTS (SELECT 1 FROM core.projects AS p WHERE p.project_id = NEW.project_id) THEN
        PERFORM pg_advisory_xact_lock(hashtextextended(json_build_array('vocabulary', NEW.project_id)::text, 0));
        FOR part IN SELECT p.kind, p.space_id, p.owner_kind, p.owner_id FROM (VALUES
                (CASE WHEN NEW.audience_space IS NULL THEN 'catalog' WHEN NEW.audience_published THEN 'published' ELSE 'unpublished' END,
                    coalesce(NEW.audience_space, ''), coalesce(NEW.audience_owner_kind, ''), coalesce(NEW.audience_owner_id, '')),
                (CASE WHEN NEW.audience_published THEN 'space' END, NEW.audience_space, '', '')) AS p(kind, space_id, owner_kind, owner_id)
            WHERE p.kind IS NOT NULL
        LOOP
            INSERT INTO core.vocabulary_parts AS g (project_id, kind, space_id, owner_kind, owner_id, generation)
            VALUES (NEW.project_id, part.kind, part.space_id, part.owner_kind, part.owner_id, nextval('core.vocabulary_generations'::regclass))
                ON CONFLICT (project_id, kind, space_id, owner_kind, owner_id) DO UPDATE SET generation = EXCLUDED.generation;
            INSERT INTO core.vocabulary_counts AS c (project_id, kind, space_id, owner_kind, owner_id, value, units)
            SELECT DISTINCT NEW.project_id, part.kind, part.space_id, part.owner_kind, part.owner_id, n.value, 1 FROM unnest(NEW.entries || NEW.ids) AS n(value)
                ON CONFLICT (project_id, kind, space_id, owner_kind, owner_id, value) DO UPDATE SET units = c.units + 1;
        END LOOP;
    END IF;
    RETURN NULL;
END
$vocabulary_counted$;
