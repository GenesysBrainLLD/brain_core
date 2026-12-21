-- core.ascending_set(jsonb) -> whether a JSON array is a set of strings in its one canonical form, each after the one before it in code
-- point order: a record's unit key's participants (memories_unit_key_chk), which two writers naming them in another order, or one twice,
-- would write as two keys of one unit. COLLATE "C", for two servers' locales could order them otherwise; the participants, tags and
-- erasure keys, are ASCII, where the orders are one. Anything but an array is false; STRICT; PL/pgSQL by position, its path pinned, as
-- core.type_contract_ok's. Copied into ddl.sql byte for byte; tools/db/unit-key.sql holds it.
CREATE OR REPLACE FUNCTION "core"."ascending_set"("list" jsonb)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $ascending_set$
DECLARE
    n integer;
BEGIN
    IF jsonb_typeof(list) <> 'array' THEN
        RETURN false;
    END IF;
    n := jsonb_array_length(list);
    FOR i IN 0 .. n - 1 LOOP
        IF jsonb_typeof(list -> i) <> 'string' THEN
            RETURN false;
        END IF;
        IF i > 0 AND NOT ((list ->> i) COLLATE "C" > (list ->> (i - 1)) COLLATE "C") THEN
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END
$ascending_set$;
