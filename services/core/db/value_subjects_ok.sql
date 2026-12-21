-- core.value_subjects_ok(jsonb, text[]) -> whether a row's attribution of its Tier 3 values has its form: an object keyed by each value's
-- Tier 3 tag (packages/gbtag/src/grammar.ts, TIER3), each entry 'nobody', 'unowned' or 1 to 16 distinct subjects, a person's tag or the
-- erasure key of one left in clear, each among the row's handles: an erasure finds a row by them, so one naming a subject they lack would
-- keep her name. Who a subject is, and whether each value has an entry, are the writer's; the erasure reads a NULL attribution, or a
-- value with none, as unowned. PL/pgSQL, STRICT, its path pinned as core.all_match's; tools/db/value-subjects.sql holds it.
CREATE OR REPLACE FUNCTION "core"."value_subjects_ok"("attribution" jsonb, "persons" text[])
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $value_subjects_ok$
DECLARE
    value_tag text;
    entry jsonb;
    subject jsonb;
    subjects text[];
BEGIN
    IF jsonb_typeof(attribution) <> 'object' THEN
        RETURN false;
    END IF;
    FOR value_tag, entry IN SELECT e.key, e.value FROM jsonb_each(attribution) AS e LOOP
        IF value_tag !~ '^\[(AMOUNT|ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}\]$' THEN
            RETURN false;
        END IF;
        IF jsonb_typeof(entry) = 'string' THEN
            IF entry #>> '{}' NOT IN ('nobody', 'unowned') THEN
                RETURN false;
            END IF;
        ELSIF jsonb_typeof(entry) = 'array' THEN
            IF jsonb_array_length(entry) NOT BETWEEN 1 AND 16 THEN
                RETURN false;
            END IF;
            subjects := '{}';
            FOR subject IN SELECT s.value FROM jsonb_array_elements(entry) AS s LOOP
                IF jsonb_typeof(subject) <> 'string'
                   OR subject #>> '{}' !~ '^(\[PERSON_[0-9a-f]{16}\]|ek1_[a-f0-9]{64})$'
                   OR subject #>> '{}' = ANY (subjects) THEN
                    RETURN false;
                END IF;
                IF (subject #>> '{}' = ANY (persons)) IS NOT TRUE THEN
                    RETURN false;
                END IF;
                subjects := subjects || (subject #>> '{}');
            END LOOP;
        ELSE
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END
$value_subjects_ok$;
