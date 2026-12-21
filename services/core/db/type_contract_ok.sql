-- core.type_contract_ok(jsonb, jsonb, jsonb, jsonb, text, jsonb, text) -> whether a type's fields, unit key, personal values, period,
-- succession, subject and reference make one contract: rules no CHECK can read inline, jsonb_array_elements() being a set. Written by
-- ./tools/emit-ddl from the rule's one description (services/core/src/catalog/contractRule.ts), as its TypeScript validator is, and
-- held to it by gate 15: never edited here. Not STRICT, a NULL period or reference being a meaning; false on any shape, never NULL nor
-- an error; PL/pgSQL by position with no query, its path pinned. tools/db/type-contract.sql calls it on the rule's vectors.
CREATE OR REPLACE FUNCTION "core"."type_contract_ok"("fields" jsonb, "unit_key" jsonb, "personal_values" jsonb, "period" jsonb, "succession" text, "subject" jsonb, "reference" text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $type_contract_ok$
DECLARE
    field_names text[] := '{}';
    field_types text[] := '{}';
    days text[] := '{}';
    period_words text[] := '{}';
    key_names text[] := '{}';
    seen text[] := '{}';
    kept_groups jsonb := '[]';
    named text;
    field jsonb;
    listed jsonb;
    personal jsonb;
    role jsonb;
    key_field jsonb;
    subject_group jsonb;
    group_field jsonb;
BEGIN
    -- fields
    IF NOT (CASE WHEN jsonb_typeof(fields) = 'array' THEN jsonb_array_length(fields) BETWEEN 1 AND 64 ELSE false END) THEN
        RETURN false;
    END IF;
    FOR i1 IN 0 .. jsonb_array_length(fields) - 1 LOOP
        field := fields -> i1;
        IF NOT (CASE WHEN jsonb_typeof(field) = 'object' THEN field ?& ARRAY['name', 'type', 'description', 'required']::text[] AND field - ARRAY['name', 'type', 'description', 'required', 'default']::text[] = '{}'::jsonb ELSE false END) THEN
            RETURN false;
        END IF;
        IF NOT (jsonb_typeof((field -> 'required')) IS NOT DISTINCT FROM 'boolean') THEN
            RETURN false;
        END IF;
        IF NOT (CASE WHEN jsonb_typeof((field -> 'name')) = 'string' THEN ((field -> 'name') #>> '{}') ~ '^[a-z][a-z0-9_]{0,62}$' ELSE false END) THEN
            RETURN false;
        END IF;
        IF NOT (NOT (CASE WHEN jsonb_typeof((field -> 'name')) = 'string' THEN ((field -> 'name') #>> '{}') = ANY (field_names) ELSE false END)) THEN
            RETURN false;
        END IF;
        IF NOT (CASE WHEN jsonb_typeof((field -> 'type')) = 'string' THEN ((field -> 'type') #>> '{}') = ANY (ARRAY['string', 'number', 'date', 'entity', 'amount', 'identifier', 'boolean', 'list']::text[]) ELSE false END) THEN
            RETURN false;
        END IF;
        IF NOT (CASE WHEN jsonb_typeof((field -> 'description')) = 'string' THEN char_length(replace(((field -> 'description') #>> '{}'), '[REDACTED]', '_')) BETWEEN 1 AND 500 ELSE false END) THEN
            RETURN false;
        END IF;
        IF (CASE WHEN jsonb_typeof(field) = 'object' THEN field ? 'default' ELSE false END) THEN
            IF (CASE WHEN jsonb_typeof((field -> 'type')) = 'string' THEN ((field -> 'type') #>> '{}') = ANY (ARRAY['string', 'identifier']::text[]) ELSE false END) THEN
                IF NOT (CASE WHEN jsonb_typeof((field -> 'default')) = 'string' THEN char_length(replace(((field -> 'default') #>> '{}'), '[REDACTED]', '_')) BETWEEN 1 AND 500 ELSE false END) THEN
                    RETURN false;
                END IF;
            END IF;
            IF (CASE WHEN jsonb_typeof((field -> 'type')) = 'string' THEN ((field -> 'type') #>> '{}') = ANY (ARRAY['date']::text[]) ELSE false END) THEN
                IF NOT (CASE WHEN jsonb_typeof((field -> 'default')) = 'string' THEN (CASE WHEN ((field -> 'default') #>> '{}') ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$' THEN substr(((field -> 'default') #>> '{}'), 1, 4)::int >= 1 AND (length(((field -> 'default') #>> '{}')) = 4 OR (substr(((field -> 'default') #>> '{}'), 6, 2)::int BETWEEN 1 AND 12 AND (length(((field -> 'default') #>> '{}')) = 7 OR substr(((field -> 'default') #>> '{}'), 9, 2)::int BETWEEN 1 AND (CASE substr(((field -> 'default') #>> '{}'), 6, 2)::int WHEN 2 THEN CASE WHEN (substr(((field -> 'default') #>> '{}'), 1, 4)::int % 4 = 0 AND (substr(((field -> 'default') #>> '{}'), 1, 4)::int % 100 <> 0 OR substr(((field -> 'default') #>> '{}'), 1, 4)::int % 400 = 0)) THEN 29 ELSE 28 END WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30 ELSE 31 END)))) ELSE false END) ELSE false END) THEN
                    RETURN false;
                END IF;
            END IF;
            IF (CASE WHEN jsonb_typeof((field -> 'type')) = 'string' THEN ((field -> 'type') #>> '{}') = ANY (ARRAY['number']::text[]) ELSE false END) THEN
                IF NOT (CASE WHEN jsonb_typeof((field -> 'default')) = 'number' THEN abs(((field -> 'default'))::numeric) <= 9007199254740991 AND (((field -> 'default'))::numeric = 0 OR abs(((field -> 'default'))::numeric) >= 0.000001) ELSE false END) THEN
                    RETURN false;
                END IF;
            END IF;
            IF (CASE WHEN jsonb_typeof((field -> 'type')) = 'string' THEN ((field -> 'type') #>> '{}') = ANY (ARRAY['boolean']::text[]) ELSE false END) THEN
                IF NOT (jsonb_typeof((field -> 'default')) IS NOT DISTINCT FROM 'boolean') THEN
                    RETURN false;
                END IF;
            END IF;
            IF (CASE WHEN jsonb_typeof((field -> 'type')) = 'string' THEN ((field -> 'type') #>> '{}') = ANY (ARRAY['list']::text[]) ELSE false END) THEN
                IF NOT (CASE WHEN jsonb_typeof((field -> 'default')) = 'array' THEN jsonb_array_length((field -> 'default')) BETWEEN 0 AND 64 ELSE false END) THEN
                    RETURN false;
                END IF;
                FOR i2 IN 0 .. jsonb_array_length((field -> 'default')) - 1 LOOP
                    listed := (field -> 'default') -> i2;
                    IF NOT (CASE WHEN jsonb_typeof(listed) = 'string' THEN char_length(replace((listed #>> '{}'), '[REDACTED]', '_')) BETWEEN 1 AND 500 ELSE false END) THEN
                        RETURN false;
                    END IF;
                END LOOP;
            END IF;
            IF (CASE WHEN jsonb_typeof((field -> 'type')) = 'string' THEN ((field -> 'type') #>> '{}') = ANY (ARRAY['entity', 'amount']::text[]) ELSE false END) THEN
                RETURN false;
            END IF;
        END IF;
        named := ((field -> 'name') #>> '{}');
        field_names := field_names || named;
        named := ((field -> 'type') #>> '{}');
        field_types := field_types || named;
    END LOOP;
    -- personal_values
    IF NOT (jsonb_typeof(personal_values) IS NOT DISTINCT FROM 'array') THEN
        RETURN false;
    END IF;
    seen := '{}';
    FOR i3 IN 0 .. jsonb_array_length(personal_values) - 1 LOOP
        personal := personal_values -> i3;
        IF NOT (CASE WHEN jsonb_typeof(personal) = 'object' THEN personal ?& ARRAY['field', 'person']::text[] AND personal - ARRAY['field', 'person']::text[] = '{}'::jsonb ELSE false END) THEN
            RETURN false;
        END IF;
        IF NOT ((CASE WHEN jsonb_typeof((personal -> 'field')) = 'string' THEN ((personal -> 'field') #>> '{}') = ANY (field_names) ELSE false END) AND (CASE WHEN jsonb_typeof((personal -> 'person')) = 'string' THEN ((personal -> 'person') #>> '{}') = ANY (field_names) ELSE false END)) THEN
            RETURN false;
        END IF;
        IF NOT (NOT (CASE WHEN jsonb_typeof((personal -> 'field')) = 'string' AND jsonb_typeof((personal -> 'person')) = 'string' THEN ((personal -> 'field') #>> '{}') = ((personal -> 'person') #>> '{}') ELSE false END)) THEN
            RETURN false;
        END IF;
        IF NOT (NOT (CASE WHEN jsonb_typeof((personal -> 'field')) = 'string' THEN ((personal -> 'field') #>> '{}') = ANY (seen) ELSE false END)) THEN
            RETURN false;
        END IF;
        IF NOT coalesce(field_types[array_position(field_names, ((personal -> 'field') #>> '{}'))] = ANY (ARRAY['amount', 'date', 'string', 'number']::text[]), false) THEN
            RETURN false;
        END IF;
        IF NOT coalesce(field_types[array_position(field_names, ((personal -> 'person') #>> '{}'))] = ANY (ARRAY['entity', 'list', 'string']::text[]), false) THEN
            RETURN false;
        END IF;
        named := ((personal -> 'field') #>> '{}');
        seen := seen || named;
    END LOOP;
    -- period
    IF (NOT (period IS NULL)) THEN
        IF NOT (CASE WHEN jsonb_typeof(period) = 'object' THEN period ?& ARRAY[]::text[] AND period - ARRAY['from', 'within', 'at', 'by', 'to', 'roles']::text[] = '{}'::jsonb ELSE false END) THEN
            RETURN false;
        END IF;
        IF NOT (CASE WHEN jsonb_typeof(period) = 'object' THEN (period ? 'from')::integer + (period ? 'within')::integer + (period ? 'at')::integer + (period ? 'by')::integer = 1 ELSE false END) THEN
            RETURN false;
        END IF;
        IF NOT (NOT ((CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'to' ELSE false END) AND (NOT (CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'from' ELSE false END)))) THEN
            RETURN false;
        END IF;
        IF NOT (NOT ((CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'roles' ELSE false END) AND (NOT ((CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'from' ELSE false END) OR (CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'within' ELSE false END))))) THEN
            RETURN false;
        END IF;
        IF (CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'from' ELSE false END) THEN
            IF NOT (CASE WHEN jsonb_typeof((period -> 'from')) = 'string' THEN ((period -> 'from') #>> '{}') = ANY (field_names) ELSE false END) THEN
                RETURN false;
            END IF;
            IF NOT coalesce(field_types[array_position(field_names, ((period -> 'from') #>> '{}'))] = ANY (ARRAY['date']::text[]), false) THEN
                RETURN false;
            END IF;
            named := ((period -> 'from') #>> '{}');
            days := days || named;
        END IF;
        IF (CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'within' ELSE false END) THEN
            IF NOT (CASE WHEN jsonb_typeof((period -> 'within')) = 'string' THEN ((period -> 'within') #>> '{}') = ANY (field_names) ELSE false END) THEN
                RETURN false;
            END IF;
            IF NOT coalesce(field_types[array_position(field_names, ((period -> 'within') #>> '{}'))] = ANY (ARRAY['string']::text[]), false) THEN
                RETURN false;
            END IF;
            named := ((period -> 'within') #>> '{}');
            period_words := period_words || named;
        END IF;
        IF (CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'at' ELSE false END) THEN
            IF NOT (CASE WHEN jsonb_typeof((period -> 'at')) = 'string' THEN ((period -> 'at') #>> '{}') = ANY (field_names) ELSE false END) THEN
                RETURN false;
            END IF;
            IF NOT coalesce(field_types[array_position(field_names, ((period -> 'at') #>> '{}'))] = ANY (ARRAY['date']::text[]), false) THEN
                RETURN false;
            END IF;
            named := ((period -> 'at') #>> '{}');
            days := days || named;
        END IF;
        IF (CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'by' ELSE false END) THEN
            IF NOT (CASE WHEN jsonb_typeof((period -> 'by')) = 'string' THEN ((period -> 'by') #>> '{}') = ANY (field_names) ELSE false END) THEN
                RETURN false;
            END IF;
            IF NOT coalesce(field_types[array_position(field_names, ((period -> 'by') #>> '{}'))] = ANY (ARRAY['date']::text[]), false) THEN
                RETURN false;
            END IF;
            named := ((period -> 'by') #>> '{}');
            days := days || named;
        END IF;
        IF (CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'to' ELSE false END) THEN
            IF NOT (CASE WHEN jsonb_typeof((period -> 'to')) = 'string' THEN ((period -> 'to') #>> '{}') = ANY (field_names) ELSE false END) THEN
                RETURN false;
            END IF;
            IF NOT coalesce(field_types[array_position(field_names, ((period -> 'to') #>> '{}'))] = ANY (ARRAY['date']::text[]), false) THEN
                RETURN false;
            END IF;
            named := ((period -> 'to') #>> '{}');
            days := days || named;
        END IF;
        IF NOT (NOT (CASE WHEN jsonb_typeof((period -> 'from')) = 'string' AND jsonb_typeof((period -> 'to')) = 'string' THEN ((period -> 'from') #>> '{}') = ((period -> 'to') #>> '{}') ELSE false END)) THEN
            RETURN false;
        END IF;
        IF (CASE WHEN jsonb_typeof(period) = 'object' THEN period ? 'roles' ELSE false END) THEN
            IF NOT (CASE WHEN jsonb_typeof((period -> 'roles')) = 'array' THEN jsonb_array_length((period -> 'roles')) >= 1 ELSE false END) THEN
                RETURN false;
            END IF;
            seen := '{}';
            FOR i4 IN 0 .. jsonb_array_length((period -> 'roles')) - 1 LOOP
                role := (period -> 'roles') -> i4;
                IF NOT (CASE WHEN jsonb_typeof(role) = 'string' THEN (role #>> '{}') = ANY (field_names) ELSE false END) THEN
                    RETURN false;
                END IF;
                IF NOT coalesce(field_types[array_position(field_names, (role #>> '{}'))] = ANY (ARRAY['entity', 'list']::text[]), false) THEN
                    RETURN false;
                END IF;
                IF NOT (NOT (CASE WHEN jsonb_typeof(role) = 'string' THEN (role #>> '{}') = ANY (seen) ELSE false END)) THEN
                    RETURN false;
                END IF;
                named := (role #>> '{}');
                seen := seen || named;
            END LOOP;
        END IF;
    END IF;
    -- succession
    IF NOT coalesce(succession = ANY (ARRAY['state', 'each']::text[]), false) THEN
        RETURN false;
    END IF;
    -- unit_key
    IF NOT (jsonb_typeof(unit_key) IS NOT DISTINCT FROM 'array') THEN
        RETURN false;
    END IF;
    FOR i5 IN 0 .. jsonb_array_length(unit_key) - 1 LOOP
        key_field := unit_key -> i5;
        IF NOT (CASE WHEN jsonb_typeof(key_field) = 'string' THEN (key_field #>> '{}') = ANY (field_names) ELSE false END) THEN
            RETURN false;
        END IF;
        IF NOT (NOT (CASE WHEN jsonb_typeof(key_field) = 'string' THEN (key_field #>> '{}') = ANY (key_names) ELSE false END)) THEN
            RETURN false;
        END IF;
        IF NOT (NOT coalesce(field_types[array_position(field_names, (key_field #>> '{}'))] = ANY (ARRAY['amount', 'number', 'boolean']::text[]), false)) THEN
            RETURN false;
        END IF;
        IF coalesce(succession = ANY (ARRAY['state']::text[]), false) THEN
            IF NOT (NOT coalesce(field_types[array_position(field_names, (key_field #>> '{}'))] = ANY (ARRAY['list']::text[]), false)) THEN
                RETURN false;
            END IF;
            IF NOT (NOT (CASE WHEN jsonb_typeof(key_field) = 'string' THEN (key_field #>> '{}') = ANY (days) ELSE false END)) THEN
                RETURN false;
            END IF;
        END IF;
        named := (key_field #>> '{}');
        key_names := key_names || named;
    END LOOP;
    IF coalesce(succession = ANY (ARRAY['state']::text[]), false) THEN
        IF NOT (NOT (cardinality(key_names) = 0)) THEN
            RETURN false;
        END IF;
    END IF;
    -- subject
    IF NOT (((CASE WHEN jsonb_typeof(subject) = 'array' THEN jsonb_array_length(subject) BETWEEN 0 AND 0 ELSE false END) AND (cardinality(key_names) = 0)) OR ((CASE WHEN jsonb_typeof(subject) = 'array' THEN jsonb_array_length(subject) >= 1 ELSE false END) AND (NOT (cardinality(key_names) = 0)))) THEN
        RETURN false;
    END IF;
    FOR i6 IN 0 .. jsonb_array_length(subject) - 1 LOOP
        subject_group := subject -> i6;
        IF NOT (CASE WHEN jsonb_typeof(subject_group) = 'array' THEN jsonb_array_length(subject_group) >= 1 ELSE false END) THEN
            RETURN false;
        END IF;
        seen := '{}';
        FOR i7 IN 0 .. jsonb_array_length(subject_group) - 1 LOOP
            group_field := subject_group -> i7;
            IF NOT (CASE WHEN jsonb_typeof(group_field) = 'string' THEN (group_field #>> '{}') = ANY (key_names) ELSE false END) THEN
                RETURN false;
            END IF;
            IF NOT (NOT (CASE WHEN jsonb_typeof(group_field) = 'string' THEN (group_field #>> '{}') = ANY (seen) ELSE false END)) THEN
                RETURN false;
            END IF;
            IF NOT coalesce(field_types[array_position(field_names, (group_field #>> '{}'))] = ANY (ARRAY['entity', 'list', 'string', 'identifier']::text[]), false) THEN
                RETURN false;
            END IF;
            IF NOT (NOT (CASE WHEN jsonb_typeof(group_field) = 'string' THEN (group_field #>> '{}') = ANY (period_words) ELSE false END)) THEN
                RETURN false;
            END IF;
            named := (group_field #>> '{}');
            seen := seen || named;
        END LOOP;
        FOR i8 IN 0 .. jsonb_array_length(kept_groups) - 1 LOOP
            IF subject_group @> (kept_groups -> i8) OR (kept_groups -> i8) @> subject_group THEN
                RETURN false;
            END IF;
        END LOOP;
        kept_groups := kept_groups || jsonb_build_array(subject_group);
    END LOOP;
    -- reference
    IF (NOT (reference IS NULL)) THEN
        IF NOT coalesce(succession = ANY (ARRAY['each']::text[]), false) THEN
            RETURN false;
        END IF;
        IF NOT coalesce(reference = ANY (field_names), false) THEN
            RETURN false;
        END IF;
        IF NOT coalesce(field_types[array_position(field_names, reference)] = ANY (ARRAY['identifier']::text[]), false) THEN
            RETURN false;
        END IF;
        IF NOT (NOT coalesce(reference = ANY (key_names), false)) THEN
            RETURN false;
        END IF;
    END IF;
    RETURN true;
END
$type_contract_ok$;
