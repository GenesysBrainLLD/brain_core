-- Emitted from the schema in services/core/src/schema/ by ./tools/emit-ddl. Do not edit:
-- the schema is the source, and gate 15 (./tools/check-ddl) refuses a DDL that is not its
-- emission, byte for byte.
--
-- One schema per service is the half of the service boundary that an import cannot
-- route around: a lint is worked around with an import, a missing GRANT is not. The
-- grants that complete it are in grants.sql.

-- The literals below hold a backslash as a backslash, as the standard reads them: a CHECK that holds one in a
-- pattern would install another pattern in a session that read them otherwise. The server's default, set here so
-- that no server or session set otherwise decides what this file installs, for a client that sends it a statement at
-- a time, as psql -f does; one that sends it as a single query has it read whole before this runs, and sets it before,
-- as the suites' scratch database does.
SET standard_conforming_strings = on;

-- And the catalog's path, until the file sets its own below. The checks that come first, the operators they compare
-- with and the format() that writes the database's settings would run under the path the session or the database gives
-- them: one naming first a schema that holds an exact overload of one of them, an <> on text or a format(text, name,
-- text), would run that instead, as the role that installs. pg_temp is never searched for a function or an operator,
-- and listed, it is searched last for a type.
SET search_path TO pg_catalog, pg_temp;

-- The CHECKs read characters, and count them: the class trim() removes names them by their code point,
-- U+00A0 and U+FEFF among them, and a length counts them. In a database
-- encoded otherwise a pattern and char_length() read bytes, and the same constraints refuse what
-- their rules admit, with every statement below installed. So this file installs into UTF8
-- alone, and says so before it makes anything.
DO $do$ BEGIN
    IF current_setting('server_encoding') <> 'UTF8' THEN
        RAISE EXCEPTION 'ddl.sql installs into a UTF8 database, and this one is %', current_setting('server_encoding');
    END IF;
END $do$;

-- pgvector lives in a schema the extensions have to themselves, which grants.sql gives every service's role USAGE on:
-- not public, which grants.sql closes to PUBLIC and a USAGE would reopen, nor a service's, which a second service with
-- vectors would have to read through a grant across schemas, which gate 7 refuses. Where pgvector is held already, CREATE EXTENSION IF NOT
-- EXISTS does nothing: held elsewhere, the first table with a vector would fail on a type that is not there, and say no more. So this
-- file stops first and says where pgvector is and where it belongs. It moves nothing it did not make: the database's owner decides.
DO $do$
DECLARE
    held_in text;
BEGIN
    SELECT n.nspname INTO held_in
      FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'vector';
    IF held_in <> 'extensions' THEN
        RAISE EXCEPTION 'pgvector is installed in schema % of this database, where ddl.sql needs it in schema extensions', held_in
            USING HINT = 'ddl.sql moves nothing it did not make: move pgvector to schema extensions yourself, if nothing else in this database needs it where it is, or install into a database that does not hold it.';
    END IF;
END $do$;
CREATE SCHEMA IF NOT EXISTS "extensions";
CREATE EXTENSION IF NOT EXISTS vector SCHEMA "extensions";   -- pgvector >= 0.8.0, for the iterative scans set below; tools/db/postgres.Dockerfile pins it

-- pg_textsearch, BM25 in the database, lives beside it: the extension has a composite type, and Postgres makes none in
-- pg_catalog but under allow_system_table_mods, which no installation is asked to set. Its planner hooks find its types and
-- operators by the extension's own schema, whatever the session's path. Its library is preloaded by the server
-- (shared_preload_libraries), without which CREATE EXTENSION refuses.
DO $do$
DECLARE
    held_in text;
BEGIN
    SELECT n.nspname INTO held_in
      FROM pg_catalog.pg_extension e JOIN pg_catalog.pg_namespace n ON n.oid = e.extnamespace
     WHERE e.extname = 'pg_textsearch';
    IF held_in <> 'extensions' THEN
        RAISE EXCEPTION 'pg_textsearch is installed in schema % of this database, where ddl.sql needs it in schema extensions', held_in
            USING HINT = 'ddl.sql moves nothing it did not make, and the extension is not relocatable: install into a database that does not hold it.';
    END IF;
    IF (regexp_match(current_setting('pg_textsearch.library_version', true), '^([0-9]+)[.]([0-9]+)'))::integer[] < ARRAY[1, 7] THEN
        RAISE EXCEPTION 'the server runs pg_textsearch %, where ddl.sql needs 1.7.0 or later: install the version tools/db/textsearch.sh pins, restart the server, then start again', current_setting('pg_textsearch.library_version');
    END IF;
END $do$;
CREATE EXTENSION IF NOT EXISTS pg_textsearch SCHEMA "extensions";   -- 1.7.0, built from its pinned archive (tools/db/textsearch.sh)

CREATE SCHEMA IF NOT EXISTS "core";

-- Set on the database, for every session whatever role it runs as, SET ROLE and the oracle of gate 13 included, which
-- sets nothing: pgvector 0.8.0's iterative index scans, since with HNSW and the default ef_search
-- of 40 a filter selecting 10% of rows returns about 4 results, and this schema filters heavily; and the search path by
-- which a session that sets none, psql by hand among them, finds both extensions' types, functions and operators. The
-- services' sessions set their own, the catalog's alone, and their statements write such a name with its schema.
-- ALTER DATABASE needs a name, and takes no CURRENT_DATABASE: format() with current_database() names this one in plain SQL.
DO $do$ BEGIN
    EXECUTE format('ALTER DATABASE %I SET hnsw.iterative_scan = %L', current_database(), 'relaxed_order');
    EXECUTE format('ALTER DATABASE %I SET search_path = pg_catalog, extensions, pg_temp', current_database());
    EXECUTE format('ALTER DATABASE %I SET jit = off', current_database());   -- as the client sets it: a pooler may not carry its setting
END $do$;
-- ALTER DATABASE reaches the next session and not this one. This session keeps the catalog's path for everything it
-- makes below: a CHECK, an index and a default bind the functions and the operators they call by the path of the
-- session that makes them, where one of an exact type made beforehand in a schema that path names, an @> on text[] or
-- a >= of a numeric and an integer, would stand for the catalog's. So the statements below
-- name pgvector's types and operator classes with its schema.
SET search_path TO pg_catalog, pg_temp;

-- core.all_distinct(text[]) -> whether every element of a list is a value and no two are equal. Copied into ddl.sql byte for byte.
-- A CHECK holds no subquery, so one that counts distinct elements calls this: in PL/pgSQL, which keeps its query's plan for the session, where
-- an SQL body holding a subquery is planned again in every statement. Its path is pinned, since PL/pgSQL resolves its names under its caller's;
-- plan_cache_mode is auto, since the product's client forces a custom plan (packages/db/src/index.ts), which would plan it for every row.
-- tools/db/lists.sql holds its form, its pin, its answers and what the CHECKs hand it.
CREATE OR REPLACE FUNCTION "core"."all_distinct"("list" text[])
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $all_distinct$
BEGIN
    RETURN (SELECT count(DISTINCT e) = cardinality(list) FROM unnest(list) AS e);
END
$all_distinct$;

-- core.all_match(text[], text, int4range) -> whether every element of a list is a value whose length, in code points, is in the range, and which
-- the pattern matches. Copied into ddl.sql byte for byte. A CHECK reads no element of an open list itself, and a pattern on the
-- elements joined takes one holding the separator for two. The length is apart, since a pattern's {m,n} counts to 255 and is far slower. A loop in
-- PL/pgSQL runs without the executor; its path is pinned, pg_temp last, since its names, the type text among them, resolve under its caller's.
-- tools/db/lists.sql holds its form, its pin, its answers and what the CHECKs hand it; tools/db/service-role.ts its pin as svc_core.
CREATE OR REPLACE FUNCTION "core"."all_match"("list" text[], "pattern" text, "lengths" int4range)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $all_match$
DECLARE
    element text;
BEGIN
    FOREACH element IN ARRAY list LOOP
        IF element IS NULL OR NOT (char_length(element) <@ lengths AND element ~ pattern) THEN
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END
$all_match$;

-- core.distinct_within(text[], integer) -> whether a list names at most so many distinct values. Copied into ddl.sql byte for byte.
-- A CHECK holds no subquery, so one that bounds two lists together, a value in both counted once -- an API key's two cones of
-- Spaces -- calls this on their concatenation: in PL/pgSQL, which keeps its query's plan for the session, its path pinned and its plan
-- cache mode auto for the reasons core.all_distinct's are (services/core/db/all_distinct.sql). tools/db/lists.sql holds its answers.
CREATE OR REPLACE FUNCTION "core"."distinct_within"("list" text[], "most" integer)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $distinct_within$
BEGIN
    RETURN (SELECT count(DISTINCT e) <= most FROM unnest(list) AS e);
END
$distinct_within$;

-- core.raise_gb(code, hint): the refusals the core's statements raise from inside themselves, since a statement is atomic: a refusal
-- raised in a CTE leaves nothing of it written and costs no statement of its own. The codes, those the list below names, are SQLSTATEs
-- of a class no Postgres error is in, closed here so that no caller's text becomes one; each is answered where it is read (maskedIngest.ts,
-- registryWrite.ts, the stages, identityGenerations.ts; statementFailures.ts for GB013, which any read at a generation may meet) and pinned
-- by its lessons. The hint is never a parameter, which a driver's error carries already. VOLATILE; not STRICT, for a NULL hint; EXECUTE
-- PUBLIC's. A boolean, for a CASE: it never returns.
CREATE OR REPLACE FUNCTION "core"."raise_gb"("code" text, "hint" text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $raise_gb$
BEGIN
    IF code NOT IN ('GB001', 'GB002', 'GB003', 'GB004', 'GB005', 'GB006', 'GB007', 'GB008', 'GB010', 'GB011', 'GB012', 'GB013', 'GB014', 'GB015', 'GB016', 'GB017', 'GB018', 'GB019') THEN
        RAISE EXCEPTION 'core.raise_gb: no such refusal' USING ERRCODE = 'XX000';
    END IF;
    RAISE EXCEPTION 'the core''s statement refused' USING ERRCODE = code, HINT = coalesce(hint, '');
END
$raise_gb$;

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

-- core.mention_lookup_ok(jsonb, text[]) -> whether a passage's lookup pairs have their form: an array of at most 1,024 pairs, each an
-- object of exactly a key -- ml1_ and 64 lowercase hex --, an anchor -- a person's tag the row's tags hold, so that an erasure finds
-- the pair by the row's tags -- and a component, first or surname; each pair once. Copied into ddl.sql byte for byte by
-- the emitter; PL/pgSQL, its path pinned, IMMUTABLE STRICT PARALLEL SAFE, for core.value_subjects_ok's reasons (value_subjects_ok.sql).
CREATE OR REPLACE FUNCTION "core"."mention_lookup_ok"("pairs" jsonb, "tags" text[])
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $mention_lookup_ok$
DECLARE
    pair jsonb;
    one text;
    seen text[] := '{}';
BEGIN
    IF jsonb_typeof(pairs) <> 'array' OR jsonb_array_length(pairs) > 1024 THEN
        RETURN false;
    END IF;
    FOR pair IN SELECT p.value FROM jsonb_array_elements(pairs) AS p LOOP
        IF jsonb_typeof(pair) <> 'object' OR (SELECT count(*) FROM jsonb_object_keys(pair)) <> 3 THEN
            RETURN false;
        END IF;
        IF jsonb_typeof(pair -> 'key') IS DISTINCT FROM 'string' OR jsonb_typeof(pair -> 'anchor') IS DISTINCT FROM 'string'
           OR jsonb_typeof(pair -> 'component') IS DISTINCT FROM 'string' THEN
            RETURN false;
        END IF;
        IF pair ->> 'key' !~ '^ml1_[a-f0-9]{64}$' OR pair ->> 'anchor' !~ '^\[PERSON_[0-9a-f]{16}\]$'
           OR pair ->> 'component' NOT IN ('first', 'surname') THEN
            RETURN false;
        END IF;
        IF (pair ->> 'anchor' = ANY (tags)) IS NOT TRUE THEN
            RETURN false;
        END IF;
        one := (pair ->> 'key') || ' ' || (pair ->> 'anchor') || ' ' || (pair ->> 'component');
        IF one = ANY (seen) THEN
            RETURN false;
        END IF;
        seen := seen || one;
    END LOOP;
    RETURN true;
END
$mention_lookup_ok$;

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

-- core.tags_hold(text[], text[], text) -> whether each match of the pattern anywhere in the texts is one of the tags: an erasure finds
-- a row by her handles, so a text naming her by a tag its row's tags lack would keep her for good; participant rows are not held.
-- The CHECKs (tagsHeld) pass IDENTITY_TAG_ANYWHERE (columns.ts), no copy of gbtag/1's types here: an advanced
-- regular expression with no director and no embedded option, which the body wraps in ^(?:...)$. Never NULL, on which a CHECK passes;
-- tools/db/tags-hold.sql holds its answers, stageNets.test.ts its CHECKs.
CREATE OR REPLACE FUNCTION "core"."tags_hold"("tags" text[], "texts" text[], "pattern" text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $tags_hold$
DECLARE
    whole text;
    held text[] := '{}';
    tag text;
    t text;
    rest text;
BEGIN
    IF pattern IS NULL THEN
        RETURN false;
    END IF;
    IF texts IS NULL THEN
        RETURN true;
    END IF;
    whole := '^(?:' || pattern || ')$';
    IF tags IS NOT NULL THEN
        FOREACH tag IN ARRAY tags LOOP
            IF tag ~ whole THEN
                held := held || tag;
            END IF;
        END LOOP;
    END IF;
    FOREACH t IN ARRAY texts LOOP
        CONTINUE WHEN t IS NULL;
        rest := t;
        FOREACH tag IN ARRAY held LOOP
            rest := replace(rest, tag, ' ');
        END LOOP;
        IF rest ~ pattern THEN
            RETURN false;
        END IF;
    END LOOP;
    RETURN true;
END
$tags_hold$;

-- core.source_fingerprint(text, text) -> the SHA-256, lowercase hex, of the passages a document holds now, a line each, its text's
-- length before it so that a text holding a tab or a line feed is no two passages; no vector, tag, key or attribution. An erasure
-- rewrites the text too, so the stored fingerprint stays the source's and a first stage alone is held to it (core.fingerprint_holds;
-- stageNets.test.ts). The stages compute the same bytes (services/core/src/ingest/document/fingerprint.ts);
-- its search_path pinned, and plan_cache_mode auto as core.raise_gb's.
CREATE OR REPLACE FUNCTION "core"."source_fingerprint"("project_id" text, "document_id" text)
RETURNS text
LANGUAGE plpgsql
STABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $source_fingerprint$
BEGIN
    RETURN encode(sha256(convert_to(coalesce((
        SELECT string_agg(p.ordinal::text || E'\t' || p.page::text || E'\t' || CASE WHEN p.is_table THEN 't' ELSE 'f' END || E'\t'
                          || char_length(p.text)::text || E'\t' || p.text || E'\n', '' ORDER BY p.ordinal)
          FROM core.passages AS p
         WHERE p.project_id = $1 AND p.document_id = $2), ''), 'UTF8')), 'hex');
END
$source_fingerprint$;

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

-- core.index_leftover_dropped(leftover): the index of core that a concurrent rebuild cut short left beside another, by its own name, dropped:
-- whether it was. Every write of its table keeps it up, and it holds what the rebuild was to take. Only an index that is invalid and has the
-- name Postgres gives such a one, the one being made or the one replaced, is dropped; and none while its rebuild runs, which holds its table
-- SHARE UPDATE EXCLUSIVE from its beginning to its end, as this takes it first, waiting for nobody. A drop wants the table alone: it waits
-- for those who read or write it then, whoever comes after waiting behind it, no longer than its lock_timeout; refused, it holds nobody and
-- is asked again (services/core/src/repositories/indexRebuild.ts). It runs as the schema's installer, owner of every table, EXECUTE as
-- Postgres grants it.
CREATE OR REPLACE FUNCTION "core"."index_leftover_dropped"(leftover text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
SET lock_timeout = '500ms'
AS $index_leftover_dropped$
DECLARE
    held regclass;
BEGIN
    SELECT i.indrelid INTO held FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid
        WHERE x.relnamespace = 'core'::pg_catalog.regnamespace AND x.relname = leftover AND x.relname ~ '_cc(new|old)[0-9]*$' AND NOT i.indisvalid;
    IF held IS NULL THEN
        RETURN false;
    END IF;
    EXECUTE pg_catalog.format('LOCK TABLE ONLY %s IN SHARE UPDATE EXCLUSIVE MODE NOWAIT', held);
    EXECUTE pg_catalog.format('LOCK TABLE ONLY %s IN ACCESS EXCLUSIVE MODE', held);
    -- Read again now that nobody else holds the table: a rebuild that ended between the two has dropped it, or made it valid.
    PERFORM 1 FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class x ON x.oid = i.indexrelid
        WHERE x.relnamespace = 'core'::pg_catalog.regnamespace AND x.relname = leftover AND i.indrelid = held AND NOT i.indisvalid;
    IF NOT FOUND THEN
        RETURN false;
    END IF;
    EXECUTE pg_catalog.format('DROP INDEX core.%I', leftover);
    RETURN true;
EXCEPTION WHEN lock_not_available THEN
    RETURN false;
END
$index_leftover_dropped$;

-- core.lexical_query(lexical text) -> a question's words as the search hands them to BM25 (services/core/src/search/lexical.ts): the
-- english configuration's first written token of each lexeme, in order, so that a repeated word counts once, as pg_textsearch would not;
-- a compound whole, and no word that is one of its parts, which BM25 reads again in it (two compounds sharing a part count it twice).
-- Tokens, never lexemes, which the stemmer does not always read back. Copied into ddl.sql as it is; IMMUTABLE as to_tsvector is, so
-- that a custom plan folds it into the constant the ordered scan reads its limit with; the path pinned, as the other functions'.
CREATE OR REPLACE FUNCTION "core"."lexical_query"(lexical text)
RETURNS text
LANGUAGE sql
IMMUTABLE STRICT PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $lexical_query$
    WITH tokens AS (
        SELECT t.token, t.alias, t.lexemes[1] AS lexeme, pg_catalog.row_number() OVER () AS place
          FROM pg_catalog.ts_debug('english'::pg_catalog.regconfig, lexical) AS t
         WHERE pg_catalog.cardinality(t.lexemes) > 0
    )
    SELECT COALESCE(pg_catalog.string_agg(firsts.token, ' ' ORDER BY firsts.place), '')
      FROM (SELECT DISTINCT ON (tokens.lexeme) tokens.token, tokens.place FROM tokens
             WHERE tokens.alias NOT LIKE 'hword%part'
               AND (tokens.alias LIKE '%hword' OR tokens.lexeme NOT IN (SELECT parts.lexeme FROM tokens AS parts WHERE parts.alias LIKE 'hword%part'))
             ORDER BY tokens.lexeme, tokens.place) AS firsts
$lexical_query$;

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

-- core.change_ticketed() -> the function of the constraint triggers on core.document_changes (deferred-triggers.json): at the commit, a change
-- row its transaction wrote takes, under its project's advisory lock -- the vocabulary's key, which the commits of its counts take too -- the next
-- value of core.vocabulary_generations as its ticket. The lock is let go once the commit is visible, so that a project's tickets follow the order
-- of its commits and a follower whose cursor passed a ticket meets no commit below it. A row gone since, or stamped already, takes none.
-- Copied into ddl.sql byte for byte; its search_path pinned, EXECUTE PUBLIC's, as the schema's other functions'.
CREATE OR REPLACE FUNCTION "core"."change_ticketed"()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
SET plan_cache_mode = auto
AS $change_ticketed$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended(json_build_array('vocabulary', NEW.project_id)::text, 0));
    UPDATE core.document_changes AS c SET ticket = nextval('core.vocabulary_generations'::regclass)
     WHERE c.project_id = NEW.project_id AND c.document_id = NEW.document_id AND c.ticket IS NULL;
    RETURN NULL;
END
$change_ticketed$;

-- core.document_fence_key(owner's kind, owner, source) -> what a deleted document's fence names its source by: the SHA-256, lowercase hex,
-- of the writer's namespace and the client's id of the document, so that the fence names neither. The deletion writes it
-- (services/core/src/repositories/storeErasure.ts) and the refusal below reads by it. EXECUTE PUBLIC's.
CREATE OR REPLACE FUNCTION "core"."document_fence_key"("of_kind" text, "of_owner" text, "of_source" text)
RETURNS text
LANGUAGE plpgsql
STABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $document_fence_key$
BEGIN
    RETURN encode(sha256(convert_to(json_build_array(of_kind, of_owner, of_source)::text, 'UTF8')), 'hex');
END
$document_fence_key$;

-- core.document_fence_refuses(project, Space, owner's kind, owner, source, ticket, version): whether a deleted document's fence refuses a
-- write -- its door's receipt ticket below the fence's, or a page of a version a deletion of the source left open --, read by the fence's
-- key on the calling statement's snapshot: STABLE, the reception's where its write reaches a document that is there, made after every
-- deletion of its source (services/core/src/repositories/maskedIngest.ts). EXECUTE PUBLIC's.
CREATE OR REPLACE FUNCTION "core"."document_fence_refuses"("of_project" text, "of_space" text, "of_kind" text, "of_owner" text, "of_source" text,
    "taken" bigint, "of_version" text)
RETURNS boolean
LANGUAGE plpgsql
STABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $document_fence_refuses$
BEGIN
    RETURN EXISTS (SELECT 1 FROM core.document_fences f WHERE f.project_id = of_project AND f.cluster_id = of_space
        AND f.source_key = core.document_fence_key(of_kind, of_owner, of_source) AND (taken < f.ticket OR of_version = ANY (f.open_versions)));
END
$document_fence_refuses$;

-- core.document_fenced(...): the same refusal on a snapshot of its own, taken after the calling statement's insert of the source's new row,
-- so that a fence committed before that insert is seen whatever the statement's own snapshot (maskedIngest.ts). VOLATILE: never inlined,
-- each call a snapshot, which core.document_fence_refuses reads under. EXECUTE PUBLIC's.
CREATE OR REPLACE FUNCTION "core"."document_fenced"("of_project" text, "of_space" text, "of_kind" text, "of_owner" text, "of_source" text,
    "taken" bigint, "of_version" text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE PARALLEL UNSAFE
SET search_path = pg_catalog, pg_temp
AS $document_fenced$
BEGIN
    RETURN core.document_fence_refuses(of_project, of_space, of_kind, of_owner, of_source, taken, of_version);
END
$document_fenced$;

-- core.unit_front(...) -> what holds of one unit at a day by the sources alone, no model called: a statement leaves the front only where a
-- source proves it no longer holds -- a later attested start of another value, an attested end, the same source's later word, a correction
-- or a replacement that names it --, closing another writer's only with the mandate; the rest stands beside, latest stated first. An item,
-- a statement and field, is one element of each array, in the order storeReads.ts's unitFront names, so that nothing here reads a table:
-- PL/pgSQL by position, of built-in types as the schema declares none of its own, its path pinned. Copied into ddl.sql byte for byte.
CREATE OR REPLACE FUNCTION "core"."unit_front"("statement" integer[], "stated" integer[], "field" text[], "value" text[], "wrong" text[],
    "kind" text[], "space" text[], "record" text[], "document" text[], "source" text[], "writer" text[],
    -- named and covered (those also of the item's type or Space): closing grants naming a writer, as many as there are. An array of arrays
    -- is rectangular, so an item's are one text, ids joined by a space, which no id holds ('grt_' and hex, by closing_grants_grant_id_chk),
    -- split where they are compared. replaced_mandated: whether the replacement has the mandate, as the read decides it once for every use.
    "named" text[], "covered" text[], "administered" boolean[], "day" date[], "attested" boolean[], "covers" daterange[], "period" daterange[],
    "list" text[], "occurs" date[], "replaced_by" text[], "replaced_because" text[], "replaced_day" date[], "replaced_writer" text[],
    "replaced_mandated" boolean[], "on_day" date, "held_from" date, "held_to" date, "each" boolean, "flow" boolean, "common_order" boolean,
    "referenced" boolean, "standings" boolean)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $unit_front$
DECLARE
    n integer := coalesce(cardinality(statement), 0);
    m integer := 0;
    i integer;
    j integer;
    g integer;
    a integer;
    b integer;
    k integer;
    l integer;
    nw integer := 0;
    tier3 constant text := '\[(?:AMOUNT|ADDRESS|DOB)_([0-9a-f]{16})_[1-9][0-9]{0,5}\]';
    cls text[] := '{}';
    h0 date[] := '{}';
    h1 date[] := '{}';
    lt date[] := '{}';
    sa date[] := '{}';
    oe date[] := '{}';
    p1 date[] := '{}';
    p2 date[] := '{}';
    ns text[] := '{}';
    isv boolean[] := '{}';
    gone boolean[] := '{}';
    cause text[] := '{}';
    by_doc text[] := '{}';
    by_rec text[] := '{}';
    by_day date[] := '{}';
    by_writer text[] := '{}';
    chal date[] := '{}';
    st_front boolean[] := '{}';
    st_planned boolean[] := '{}';
    st_gone boolean[] := '{}';
    st_live boolean[] := '{}';
    st_unplaced boolean[] := '{}';
    st_challenged boolean[] := '{}';
    st_item integer[] := '{}';
    st_from date[] := '{}';
    st_until date[] := '{}';
    st_by integer[] := '{}';
    w_spk date[] := '{}';
    -- A statement's own start, before a round's proofs move it; whether its replacement has the mandate, whether it is replaced as wrong
    -- with it, the replacing memory's statement of its field that takes its place -- the first that attests no start of its own, else the
    -- first --, and whether any of them states the value it names wrong; the statement whose value it proves -- itself, what takes its
    -- place, none for nothing --; the correction that finds it wrong; a correction whose named wrong value held nowhere.
    hs date[] := '{}';
    rm boolean[] := '{}';
    wr boolean[] := '{}';
    tk integer[] := '{}';
    rsw boolean[] := '{}';
    pv integer[] := '{}';
    cby integer[] := '{}';
    unpl boolean[] := '{}';
    -- A replacing memory's first statement of a field that attests no start of its own, and its first that does.
    tn integer;
    ta integer;
    -- A statement holding from the place of one its memory replaced as wrong, which a correction of it does not take; one holding a
    -- place that replacement gives it, whatever it was stated from.
    tkn boolean[] := '{}';
    rp boolean[] := '{}';
    -- What challenges a statement, the earliest: a statement of the field, or 0, its replacing memory; each value in front's first
    -- statement and each statement's value in front; what stands beside each statement, read with its standing.
    chb integer[] := '{}';
    hb integer;
    fv_item integer[];
    fk integer[] := '{}';
    st_beside jsonb[] := '{}';
    -- The statement whose later word closes it.
    p2w integer[] := '{}';
    -- Where a placed correction holds from, this round and the one before: its own proofs close it from there.
    cq date[] := '{}';
    cp date[] := '{}';
    lti date;
    nxt integer;
    rounds integer;
    turned boolean;
    -- The rings: whether a statement was found wrong by one itself found wrong, without which there is none; whether the round found one; the
    -- statement whose walk stepped on each; the ring each stands on, named by one of its statements.
    came boolean;
    ringed boolean;
    sn integer[] := '{}';
    rg integer[] := '{}';
    pns text;
    pcmp text;
    p2c date[] := '{}';
    -- The field's statements of each value a correction names wrong, gathered once a field: the values, and each one's run of wk_items.
    wk_value text[] := '{}';
    wk_from integer[] := '{}';
    wk_to integer[] := '{}';
    wk_items integer[] := '{}';
    nwk integer;
    nwi integer;
    wk integer;
    wq integer;
    wfirst integer;
    wlast integer;
    nd integer[] := '{}';
    inv integer[] := '{}';
    cov integer[] := '{}';
    ncov integer;
    se integer;
    we integer;
    pe integer;
    p integer;
    q integer;
    r integer;
    r2 integer;
    c integer;
    pass integer;
    ci integer;
    mid integer;
    lo_i integer;
    hi_i integer;
    slot integer;
    nsl integer;
    ncl integer;
    sl_source text[] := '{}';
    sl_fr1 date[] := '{}';
    sl_ns1 text[] := '{}';
    sl_cmp1 text[] := '{}';
    sl_fr2 date[] := '{}';
    sl_ns2 text[] := '{}';
    sl_cmp2 text[] := '{}';
    cl_slot integer[] := '{}';
    cl_fr date[] := '{}';
    cl_tt date[] := '{}';
    cl_ns text[] := '{}';
    cl_cmp text[] := '{}';
    -- The statements behind a source's two earliest words, and behind each of its closings.
    sl_by1 integer[] := '{}';
    sl_by2 integer[] := '{}';
    cl_by integer[] := '{}';
    cw integer;
    fv_stated integer[];
    fv_value text[];
    fv_ns text[];
    fv_day date[];
    fv_bound boolean[];
    fv_since date[];
    fv_late date[];
    fv_records jsonb[];
    fv_ends jsonb[] := '{}';
    nf integer;
    l_count integer[] := '{0,0,0,0,0,0,0}';
    l_day date[] := '{}';
    l_space text[] := '{}';
    l_record text[] := '{}';
    best date;
    bcause text;
    bj integer;
    ct date;
    fr date;
    lo date;
    hold date;
    rw text;
    rns text;
    -- A closing statement's own columns, read once for every statement it is compared with.
    c_wrong text;
    c_value text;
    c_writer text;
    c_admin boolean;
    c_named text[];
    placed boolean;
    seen boolean;
    not_compared boolean;
    attested_front boolean;
    last_close date;
    last_cause text;
    until date;
    fronts jsonb := '[]';
    vals jsonb;
    ends jsonb := '[]';
    ended_fields jsonb := '[]';
    ended_day date;
    -- The fields an end no proof orders against stands beside, the latest such end's day; the whole state's own; the earliest of the values
    -- in front's latest starts.
    undecided_fields jsonb := '[]';
    undecided_day date;
    bd date;
    wsb date;
    fm date;
    -- Those ends of a field, the whole state's first: how many are the whole state's, how many in all.
    be integer[] := '{}';
    nws integer;
    nbe integer;
    next_change date;
    held boolean := false;
    -- What held in the window asked, a statement each: its field, its value, the first and the last day of the window it held.
    win jsonb[] := '{}';
    in_from date;
    in_last date;
    standing jsonb[] := '{}';
    out jsonb;
    occ_most integer := 0;
    occ_total integer := 0;
    occ_run integer := 0;
    occ_day date;
    occ_ended boolean := false;
    occ_challenged boolean := false;
    occ_all boolean;
    occ_any boolean := false;
    occ_mand boolean;
    occ_again boolean;
    occ_status text;
    s_day date;
    s_space text;
    s_record text;
    t_day date;
    t_space text;
    t_record text;
BEGIN
    FOR i IN 1 .. n LOOP
        m := greatest(m, statement[i]);
        rm[i] := coalesce(replaced_mandated[i], false);
        wr[i] := rm[i] AND replaced_because[i] IS NOT DISTINCT FROM 'wrong';
        w_spk[i] := CASE WHEN replaced_because[i] = 'changed' AND rm[i] THEN replaced_day[i] ELSE 'infinity' END;
    END LOOP;
    FOR i IN 1 .. m LOOP
        st_front[i] := false; st_planned[i] := false; st_gone[i] := false; st_live[i] := false; st_unplaced[i] := false;
        st_challenged[i] := false; st_item[i] := NULL; st_from[i] := NULL; st_until[i] := NULL; st_by[i] := NULL; st_beside[i] := '[]';
    END LOOP;
    FOR i IN 1 .. n LOOP
        IF st_item[statement[i]] IS NULL THEN
            st_item[statement[i]] := i;
        END IF;
    END LOOP;

    IF each THEN
        -- An occurrence: its count and its day by its sources' lists, a range across sources unless a reference joins them; its status a
        -- state. A statement whose memory a mandated replacement finds wrong proves neither: it stands corrected, and its list counts none,
        -- though it is still one of the statements whose replacements by the day read end the occurrence.
        FOR i IN 1 .. n LOOP
            IF kind[i] IN ('ends', 'proposes') THEN
                CONTINUE;
            END IF;
            occ_any := true;
            IF wr[i] THEN
                CONTINUE;
            END IF;
            occ_total := occ_total + 1;
            IF i > 1 AND kind[i - 1] NOT IN ('ends', 'proposes') AND document[i - 1] IS NOT DISTINCT FROM document[i]
                AND list[i - 1] IS NOT DISTINCT FROM list[i] THEN
                occ_run := occ_run + 1;
            ELSE
                occ_run := 1;
            END IF;
            occ_most := greatest(occ_most, occ_run);
            IF occurs[i] IS NOT NULL AND (occ_day IS NULL OR occurs[i] < occ_day) THEN
                occ_day := occurs[i];
            END IF;
        END LOOP;
        -- An end ends it where its day is attested or its own, with the mandate over every statement standing at the day read, which one its
        -- mandated replacement takes past by then does not; none does that is bound or wrong, that its own such replacement as changed takes
        -- past by its day, or after whose day a statement standing at the day read and attested by it says it again.
        FOR i IN 1 .. n LOOP
            ct := coalesce(lower(period[i]), day[i]);
            IF kind[i] <> 'ends' OR wr[i] OR (period[i] IS NULL AND NOT attested[i]) OR ct > on_day OR ct >= w_spk[i] THEN
                CONTINUE;
            END IF;
            occ_all := true; occ_again := false;
            c_writer := writer[i]; c_admin := administered[i]; c_named := string_to_array(named[i], ' ');
            FOR j IN 1 .. n LOOP
                IF kind[j] IN ('ends', 'proposes') OR wr[j] OR w_spk[j] <= on_day THEN
                    CONTINUE;
                END IF;
                IF NOT (c_writer = writer[j] OR c_admin OR common_order OR coalesce(c_named && string_to_array(covered[j], ' '), false)) THEN
                    occ_all := false;
                END IF;
                IF (period[j] IS NOT NULL OR attested[j]) AND coalesce(lower(period[j]), day[j]) > ct AND coalesce(lower(period[j]), day[j]) <= on_day THEN
                    occ_again := true;
                END IF;
            END LOOP;
            IF occ_again THEN
                CONTINUE;
            END IF;
            IF occ_all THEN occ_ended := true; ELSE occ_challenged := true; END IF;
        END LOOP;
        occ_all := occ_any;
        occ_mand := true;
        FOR i IN 1 .. n LOOP
            IF kind[i] IN ('ends', 'proposes') THEN
                CONTINUE;
            END IF;
            IF replaced_by[i] IS NULL OR replaced_day[i] > on_day THEN
                occ_all := false;
            ELSIF NOT rm[i] THEN
                occ_mand := false;
            END IF;
        END LOOP;
        IF occ_all THEN
            IF occ_mand THEN occ_ended := true; ELSE occ_challenged := true; END IF;
        END IF;
        occ_status := CASE WHEN occ_ended THEN 'ended' WHEN occ_day IS NULL THEN 'undated' WHEN occ_day > on_day THEN 'planned' ELSE 'held' END;
        -- A statement its mandated replacement takes past by the day read stands behind as a state's does, closed by the replacing memory:
        -- corrected, never held, where replaced as wrong; else earlier, held until that memory's day.
        FOR i IN 1 .. n LOOP
            IF kind[i] IN ('ends', 'proposes') THEN
                CONTINUE;
            END IF;
            IF wr[i] OR w_spk[i] <= on_day THEN
                by_doc[i] := replaced_by[i]; by_rec[i] := NULL; by_day[i] := replaced_day[i]; by_writer[i] := replaced_writer[i];
                st_by[statement[i]] := i;
                IF wr[i] THEN
                    st_gone[statement[i]] := true;
                ELSE
                    st_live[statement[i]] := true; st_until[statement[i]] := w_spk[i];
                END IF;
                CONTINUE;
            END IF;
            st_live[statement[i]] := true;
            st_front[statement[i]] := NOT occ_ended;
            st_challenged[statement[i]] := occ_challenged AND NOT occ_ended;
        END LOOP;
        held := held_from IS NOT NULL AND occ_day IS NOT NULL AND occ_day >= held_from AND occ_day < held_to AND NOT occ_ended;
        out := jsonb_build_object('occurrence', jsonb_build_object('status', occ_status, 'day', occ_day, 'least', occ_most,
            'most', CASE WHEN referenced THEN occ_most ELSE occ_total END, 'challenged', occ_challenged, 'stated', occ_total),
            'next_change', CASE WHEN NOT occ_ended AND occ_day > on_day THEN occ_day END);
    ELSE
        -- Each item's time: its own period from its start; a change or an end on its attested day; a plain statement somewhere within
        -- the period its document covers; else a claim on its stated day; a day known only by its receipt, a window that starts nowhere.
        FOR i IN 1 .. n LOOP
            IF field[i] IS NULL THEN
                nw := i;
            END IF;
            p1[i] := NULL; p2[i] := NULL;
            isv[i] := kind[i] IN ('states', 'changes') AND value[i] IS NOT NULL AND field[i] IS NOT NULL;
            IF period[i] IS NOT NULL THEN
                cls[i] := 'att';
                h0[i] := coalesce(lower(period[i]), '-infinity');
                sa[i] := lower(period[i]);
                oe[i] := upper(period[i]);
                lt[i] := CASE WHEN upper(period[i]) IS NOT NULL THEN upper(period[i]) - 1 ELSE coalesce(lower(period[i]), '-infinity') END;
            ELSIF kind[i] IN ('changes', 'ends') AND attested[i] THEN
                cls[i] := 'att'; h0[i] := day[i]; sa[i] := day[i]; oe[i] := NULL; lt[i] := day[i];
            ELSIF kind[i] IN ('changes', 'ends') THEN
                cls[i] := 'bound'; h0[i] := '-infinity'; sa[i] := NULL; oe[i] := NULL; lt[i] := day[i];
            ELSIF covers[i] IS NOT NULL THEN
                cls[i] := 'covered'; h0[i] := lower(covers[i]); sa[i] := NULL; oe[i] := NULL; p1[i] := lower(covers[i]);
                p2[i] := upper(covers[i]); lt[i] := upper(covers[i]) - 1;
            ELSIF attested[i] THEN
                cls[i] := 'claim'; h0[i] := day[i]; sa[i] := NULL; oe[i] := NULL; lt[i] := day[i];
            ELSE
                cls[i] := 'bound'; h0[i] := '-infinity'; sa[i] := NULL; oe[i] := NULL; lt[i] := day[i];
            END IF;
            -- A value is compared as stored, its letters' case and its spaces kept: where a field's type makes two spellings one value, its
            -- writer writes the one (records.ts); a free text's two spellings may be two values. A Tier 3 value is compared only with one of
            -- its own write: its namespace, '' for none, '*' for two writes' in one value.
            rw := coalesce(value[i], wrong[i]);
            rns := CASE WHEN rw IS NULL THEN NULL ELSE substring(rw FROM tier3) END;
            ns[i] := CASE WHEN rns IS NULL THEN '' WHEN regexp_replace(rw, '\[(?:AMOUNT|ADDRESS|DOB)_' || rns || '_', '', 'g') ~ tier3 THEN '*' ELSE rns END;
            pv[i] := CASE WHEN NOT wr[i] THEN i END;
            hs[i] := h0[i];
        END LOOP;
        wsb := NULL; nws := 0;
        FOR i IN 1 .. nw LOOP
            IF cls[i] = 'bound' AND pv[i] = i AND lt[i] <= on_day THEN
                wsb := greatest(wsb, lt[i]);
                nws := nws + 1; be[nws] := i;
            END IF;
        END LOOP;
        -- The whole state's ends come first, their attested starts first among them, in time order: a search's prefix.
        we := 0;
        WHILE we < nw AND sa[we + 1] IS NOT NULL LOOP
            we := we + 1;
        END LOOP;

        g := nw + 1;
        WHILE g <= n LOOP
            a := g;
            b := g;
            WHILE b < n AND field[b + 1] = field[a] LOOP
                b := b + 1;
            END LOOP;
            g := b + 1;
            -- A field's attested starts come first, in time order; past each, the next start of another value or an end.
            se := a - 1;
            WHILE se < b AND sa[se + 1] IS NOT NULL LOOP
                se := se + 1;
            END LOOP;
            ncov := 0;
            FOR i IN a .. b LOOP
                inv[stated[i]] := i;
                IF isv[i] AND cls[i] = 'covered' THEN
                    ncov := ncov + 1; cov[ncov] := i;
                END IF;
                tk[i] := NULL; rsw[i] := false; cby[i] := NULL; cq[i] := NULL; cp[i] := NULL;
                IF wr[i] THEN
                    tn := NULL; ta := NULL;
                    FOR j IN a .. b LOOP
                        IF (isv[j] OR (kind[j] = 'corrects' AND value[j] IS NOT NULL)) AND document[j] = replaced_by[i] THEN
                            IF cls[j] = 'att' THEN
                                ta := coalesce(ta, j);
                            ELSE
                                tn := coalesce(tn, j);
                            END IF;
                            IF value[j] = wrong[i] THEN
                                rsw[i] := true;
                            END IF;
                        END IF;
                    END LOOP;
                    tk[i] := coalesce(tn, ta);
                END IF;
            END LOOP;

            -- In rounds, the proofs, then the corrections. A statement replaced as wrong proves the replacing memory's statement of its field,
            -- one a round finds corrected the right value that takes its place, either with none in its place nothing; a correction proves
            -- nothing. What a corrected statement closes stays closed but where the right value is the value it closed, so that the second
            -- round turns nothing as a rule; where a correction naming only a wrong value opens what another then finds, or two turn each
            -- other's finds, the rounds go on, as many as the field's statements at most.
            rounds := 0; nwk := 0; nwi := 0; rg := '{}'; came := false;
            LOOP
                -- What takes a gone statement's place can lead back to it: a correction replaced as wrong finds wrong for its place-taker, whatever
                -- was found of that one before. Such a ring proves nothing: its statements find each other wrong no more, in this round read again or
                -- in one after it, and what the ring alone closed stands beside the rest, as statements that contradict each other do. Each ring
                -- joins two statements at least that none had joined, so the rounds read again are fewer than the field's statements. It is looked
                -- for from each statement that proves a value and, once the field holds one, from the corrections too: so a ring that corrections
                -- alone make, which the place of no other statement leads into, is left closed only where the field holds no other.
                ringed := false;
                IF came THEN
                    sn := '{}';
                    FOR i IN a .. b LOOP
                        nxt := CASE WHEN kind[i] = 'corrects' AND rg = '{}' THEN NULL WHEN wr[i] THEN tk[i] ELSE i END;
                        WHILE nxt IS NOT NULL AND sn[nxt] IS NULL LOOP
                            sn[nxt] := i;
                            nxt := cby[nxt];
                        END LOOP;
                        IF sn[nxt] = i THEN
                            ringed := true;
                            j := nxt;
                            LOOP
                                k := rg[j];
                                IF k IS NULL THEN
                                    rg[j] := nxt;
                                ELSIF k <> nxt THEN
                                    FOR c IN a .. b LOOP
                                        IF rg[c] = k THEN rg[c] := nxt; END IF;
                                    END LOOP;
                                END IF;
                                j := cby[j];
                                EXIT WHEN j = nxt;
                            END LOOP;
                        END IF;
                    END LOOP;
                END IF;
                IF NOT ringed THEN
                    turned := false;
                    FOR i IN a .. b LOOP
                        -- What takes a gone statement's place, followed past each correction of the place-taker in turn to the one that holds, none
                        -- where that one states no value or attests its own start, which proves its value from there alone. The walk ends, since a
                        -- ring it could enter was found above; a place-taker is never itself replaced as wrong, as that replacement, with the
                        -- mandate the read decides once, undoes the one it holds the place by.
                        nxt := CASE WHEN kind[i] = 'corrects' THEN NULL WHEN wr[i] THEN tk[i] WHEN cby[i] IS NOT NULL THEN cby[i] WHEN kind[i] = 'ends' OR isv[i] THEN i END;
                        WHILE cby[nxt] IS NOT NULL LOOP
                            nxt := cby[nxt];
                        END LOOP;
                        IF nxt <> i AND (value[nxt] IS NULL OR cls[nxt] = 'att') THEN
                            nxt := NULL;
                        END IF;
                        IF nxt IS DISTINCT FROM pv[i] OR cq[i] IS DISTINCT FROM cp[i] THEN
                            pv[i] := nxt; cp[i] := cq[i]; turned := true;
                        END IF;
                    END LOOP;
                    EXIT WHEN rounds > 0 AND (NOT turned OR rounds >= b - a + 1);
                    rounds := rounds + 1;
                END IF;
                came := false;
                FOR i IN a .. b LOOP
                    h0[i] := hs[i]; h1[i] := 'infinity'; gone[i] := false; cause[i] := NULL; chal[i] := NULL; p2c[i] := NULL; p2w[i] := NULL; cby[i] := NULL; cq[i] := NULL; tkn[i] := false;
                    rp[i] := false; chb[i] := NULL;
                    by_doc[i] := NULL; by_rec[i] := NULL; by_day[i] := NULL; by_writer[i] := NULL; unpl[i] := false;
                    IF kind[i] = 'corrects' THEN
                        isv[i] := false;
                    END IF;
                END LOOP;
                -- Past each attested start, the next proving another value, or an end: what a start proves can change a round.
                FOR p IN REVERSE se .. a LOOP
                    IF p = se OR pv[p] IS NULL OR pv[p + 1] IS NULL OR kind[pv[p]] = 'ends' OR kind[pv[p + 1]] = 'ends'
                        OR NOT (ns[pv[p]] = ns[pv[p + 1]] AND ns[pv[p]] <> '*' AND value[pv[p]] = value[pv[p + 1]]) THEN
                        nd[p] := p + 1;
                    ELSE
                        nd[p] := nd[p + 1];
                    END IF;
                END LOOP;

                -- A plain statement of a period holds from a dated change to its value inside the period, where one exists.
                FOR c IN 1 .. ncov LOOP
                    i := cov[c];
                    lo := NULL;
                    FOR j IN a .. se LOOP
                        IF pv[j] IS NOT NULL AND kind[pv[j]] <> 'ends' AND sa[j] >= p1[i] AND sa[j] < p2[i] AND ns[pv[j]] = ns[i] AND ns[i] <> '*'
                            AND value[pv[j]] = value[i] THEN
                            lo := sa[j];
                            EXIT;
                        END IF;
                    END LOOP;
                    IF lo IS NOT NULL THEN
                        h0[i] := lo;
                    END IF;
                END LOOP;

                -- The same source's later word, by one pass in the order of statement: for a source in its own words, the two earliest
                -- times its later words speak of, of two values; a word of one memory is none of another of the same memory.
                nsl := 0; ncl := 0;
                r := 1;
                WHILE r <= b - a + 1 LOOP
                    r2 := r;
                    WHILE r2 < b - a + 1 AND document[inv[r2 + 1]] IS NOT DISTINCT FROM document[inv[r]] LOOP
                        r2 := r2 + 1;
                    END LOOP;
                    FOR q IN r .. r2 LOOP
                        i := inv[q];
                        IF NOT (isv[i] OR (kind[i] = 'corrects' AND value[i] IS NOT NULL)) OR source[i] IS NOT DISTINCT FROM document[i] THEN
                            CONTINUE;
                        END IF;
                        slot := NULL;
                        FOR c IN 1 .. nsl LOOP
                            IF sl_source[c] = source[i] THEN slot := c; EXIT; END IF;
                        END LOOP;
                        IF slot IS NULL THEN
                            CONTINUE;
                        END IF;
                        IF sl_fr1[slot] IS NULL THEN
                            ct := NULL; cw := NULL;
                        ELSIF NOT (sl_ns1[slot] = ns[i] AND ns[i] <> '*' AND sl_cmp1[slot] = value[i]) THEN
                            ct := sl_fr1[slot]; cw := sl_by1[slot];
                        ELSE
                            ct := sl_fr2[slot]; cw := sl_by2[slot];
                        END IF;
                        FOR c IN 1 .. ncl LOOP
                            IF cl_slot[c] = slot AND cl_tt[c] > h0[i] AND NOT (cl_ns[c] = ns[i] AND ns[i] <> '*' AND cl_cmp[c] = value[i])
                                AND (ct IS NULL OR cl_fr[c] < ct) THEN
                                ct := cl_fr[c]; cw := cl_by[c];
                            END IF;
                        END LOOP;
                        IF ct IS NOT NULL THEN
                            p2c[i] := greatest(ct, h0[i]); p2w[i] := cw;
                        END IF;
                    END LOOP;
                    FOR q IN r .. r2 LOOP
                        i := inv[q];
                        fr := CASE WHEN period[i] IS NOT NULL THEN coalesce(lower(period[i]), '-infinity') ELSE day[i] END;
                        IF NOT isv[i] OR pv[i] IS NULL OR source[i] IS NOT DISTINCT FROM document[i] OR fr >= w_spk[i] THEN
                            CONTINUE;
                        END IF;
                        slot := NULL;
                        FOR c IN 1 .. nsl LOOP
                            IF sl_source[c] = source[i] THEN slot := c; EXIT; END IF;
                        END LOOP;
                        IF slot IS NULL THEN
                            nsl := nsl + 1; slot := nsl; sl_source[slot] := source[i];
                            sl_fr1[slot] := NULL; sl_ns1[slot] := NULL; sl_cmp1[slot] := NULL; sl_fr2[slot] := NULL; sl_ns2[slot] := NULL; sl_cmp2[slot] := NULL;
                            sl_by1[slot] := NULL; sl_by2[slot] := NULL;
                        END IF;
                        pns := ns[pv[i]]; pcmp := value[pv[i]];
                        IF oe[i] IS NOT NULL THEN
                            ncl := ncl + 1; cl_slot[ncl] := slot; cl_fr[ncl] := fr; cl_tt[ncl] := oe[i]; cl_ns[ncl] := pns; cl_cmp[ncl] := pcmp; cl_by[ncl] := i;
                        ELSIF sl_fr1[slot] IS NULL THEN
                            sl_fr1[slot] := fr; sl_ns1[slot] := pns; sl_cmp1[slot] := pcmp; sl_by1[slot] := i;
                        ELSIF sl_ns1[slot] = pns AND pns <> '*' AND sl_cmp1[slot] = pcmp THEN
                            IF fr < sl_fr1[slot] THEN
                                sl_fr1[slot] := fr; sl_by1[slot] := i;
                            END IF;
                        ELSIF fr < sl_fr1[slot] THEN
                            sl_fr2[slot] := sl_fr1[slot]; sl_ns2[slot] := sl_ns1[slot]; sl_cmp2[slot] := sl_cmp1[slot]; sl_by2[slot] := sl_by1[slot];
                            sl_fr1[slot] := fr; sl_ns1[slot] := pns; sl_cmp1[slot] := pcmp; sl_by1[slot] := i;
                        ELSIF sl_fr2[slot] IS NULL OR fr < sl_fr2[slot] THEN
                            sl_fr2[slot] := fr; sl_ns2[slot] := pns; sl_cmp2[slot] := pcmp; sl_by2[slot] := i;
                        END IF;
                    END LOOP;
                    r := r2 + 1;
                END LOOP;

                -- What closes each value, a correction's own among them: the earliest proof whose writer may close it; one that may not
                -- stands beside it as a challenge.
                FOR i IN a .. b LOOP
                    IF NOT isv[i] AND NOT (kind[i] = 'corrects' AND value[i] IS NOT NULL) THEN
                        CONTINUE;
                    END IF;
                    best := 'infinity'; bcause := NULL; bj := NULL; hold := NULL; hb := NULL; lti := coalesce(cp[i], lt[i]);
                    IF oe[i] IS NOT NULL THEN
                        best := oe[i]; bcause := 'end'; bj := i;
                    END IF;
                    -- The field's later attested starts of another value and its ends, then the whole state's ends: the first by a binary search.
                    FOR pass IN 1 .. 2 LOOP
                        IF pass = 1 THEN lo_i := a; hi_i := se + 1; ELSE lo_i := 1; hi_i := we + 1; END IF;
                        pe := hi_i - 1;
                        WHILE lo_i < hi_i LOOP
                            mid := (lo_i + hi_i) / 2;
                            IF sa[mid] > lti THEN hi_i := mid; ELSE lo_i := mid + 1; END IF;
                        END LOOP;
                        p := lo_i;
                        WHILE p <= pe AND sa[p] < best LOOP
                            IF p = i OR pv[p] IS NULL OR sa[p] >= w_spk[p] THEN
                                p := p + 1;
                                CONTINUE;
                            END IF;
                            IF kind[pv[p]] <> 'ends' AND ns[pv[p]] = ns[i] AND ns[i] <> '*' AND value[pv[p]] = value[i] THEN
                                p := nd[p];
                                CONTINUE;
                            END IF;
                            IF writer[p] = writer[i] OR administered[p] OR common_order
                                OR coalesce(string_to_array(named[p], ' ') && string_to_array(covered[i], ' '), false) THEN
                                best := sa[p]; bcause := CASE WHEN kind[pv[p]] = 'ends' THEN 'end' ELSE 'start' END; bj := p;
                                EXIT;
                            END IF;
                            IF hold IS NULL OR sa[p] < hold THEN
                                hold := sa[p]; hb := p;
                            END IF;
                            p := p + 1;
                        END LOOP;
                    END LOOP;
                    -- A period of another value passed, for a value attested before it began.
                    FOR c IN 1 .. ncov LOOP
                        j := cov[c];
                        IF j <> i AND pv[j] IS NOT NULL AND lti < p1[j] AND p2[j] < least(best, w_spk[j])
                            AND NOT (ns[i] = ns[pv[j]] AND ns[i] <> '*' AND value[i] = value[pv[j]]) THEN
                            IF writer[j] = writer[i] OR administered[j] OR common_order
                                OR coalesce(string_to_array(named[j], ' ') && string_to_array(covered[i], ' '), false) THEN
                                best := p2[j]; bcause := 'start'; bj := j;
                            ELSIF hold IS NULL OR p2[j] < hold THEN
                                hold := p2[j]; hb := j;
                            END IF;
                        END IF;
                    END LOOP;
                    IF p2c[i] IS NOT NULL AND p2c[i] < best THEN
                        best := p2c[i]; bcause := 'start'; bj := p2w[i];
                    END IF;
                    IF replaced_because[i] = 'changed' THEN
                        IF rm[i] THEN
                            IF replaced_day[i] < best THEN
                                best := replaced_day[i]; bcause := 'replaced'; bj := NULL;
                            END IF;
                        ELSIF hold IS NULL OR replaced_day[i] < hold THEN
                            hold := replaced_day[i]; hb := 0;
                        END IF;
                    END IF;
                    h1[i] := best; cause[i] := bcause;
                    IF bcause = 'replaced' THEN
                        by_doc[i] := replaced_by[i]; by_rec[i] := NULL; by_day[i] := replaced_day[i]; by_writer[i] := replaced_writer[i];
                    ELSIF bj IS NOT NULL AND bj <> i THEN
                        by_doc[i] := document[bj]; by_rec[i] := record[bj]; by_day[i] := best; by_writer[i] := writer[bj];
                    END IF;
                    IF hold IS NOT NULL AND hold < best THEN
                        chal[i] := hold; chb[i] := hb;
                    END IF;
                END LOOP;

                -- A memory replaced as wrong never held, a correction's right value among its statements: the replacing memory's statements
                -- of the unit take its place, a correction's right value among them, which holds it whatever wrong value it names; each holds
                -- from the replaced one's start, but one that attests its own start, which holds from there.
                FOR i IN a .. b LOOP
                    IF NOT isv[i] AND NOT (kind[i] = 'corrects' AND value[i] IS NOT NULL) THEN
                        CONTINUE;
                    END IF;
                    IF replaced_because[i] IS DISTINCT FROM 'wrong' THEN
                        CONTINUE;
                    END IF;
                    IF wr[i] THEN
                        gone[i] := true;
                        by_doc[i] := replaced_by[i]; by_rec[i] := NULL; by_day[i] := replaced_day[i]; by_writer[i] := replaced_writer[i];
                        FOR j IN a .. b LOOP
                            IF (isv[j] OR (kind[j] = 'corrects' AND value[j] IS NOT NULL)) AND document[j] = replaced_by[i] THEN
                                rp[j] := true;
                                IF h0[i] < h0[j] AND cls[j] <> 'att' THEN
                                    h0[j] := h0[i]; tkn[j] := true;
                                END IF;
                            END IF;
                        END LOOP;
                    ELSIF chal[i] IS NULL THEN
                        chal[i] := replaced_day[i]; chb[i] := 0;
                    END IF;
                END LOOP;

                -- Corrections, oldest first, of what was stated before each or beside it, against the times their own statements do not close: the wrong value
                -- one names, else the values it can compare that differ from its right one, where they hold at its time, or a named value's latest
                -- stretch before it. What it corrects never held, and its right value takes the place; a named wrong value held nowhere, unplaced,
                -- but where its memory's replacement placed it. One replaced as wrong corrects the wrong value it names for its place-taker, with
                -- that one's mandate, unless its replacing memory states that value in the field; one that names none corrects nothing.
                FOR q IN REVERSE b - a + 1 .. 1 LOOP
                    i := inv[q];
                    IF kind[i] <> 'corrects' THEN
                        CONTINUE;
                    END IF;
                    ci := i;
                    IF wr[i] THEN
                        isv[i] := value[i] IS NOT NULL;
                        ci := tk[i];
                        IF ci IS NULL OR wrong[i] IS NULL OR rsw[i] THEN
                            CONTINUE;
                        END IF;
                    END IF;
                    c_wrong := wrong[i]; c_value := value[ci]; c_writer := writer[ci]; c_admin := administered[ci]; c_named := string_to_array(named[ci], ' ');
                    ct := CASE WHEN cls[i] = 'att' THEN hs[i] ELSE day[i] END;
                    lo := 'infinity'; placed := false; seen := false; last_close := NULL;
                    IF c_wrong IS NOT NULL THEN
                        rns := coalesce(substring(c_wrong FROM tier3), '');
                        wk := NULL;
                        FOR c IN 1 .. nwk LOOP
                            IF wk_value[c] = rns || ' ' || c_wrong THEN
                                wk := c;
                                EXIT;
                            END IF;
                        END LOOP;
                        IF wk IS NULL THEN
                            nwk := nwk + 1; wk := nwk; wk_value[wk] := rns || ' ' || c_wrong; wk_from[wk] := nwi + 1;
                            FOR j IN a .. b LOOP
                                IF ns[j] = rns AND value[j] = c_wrong THEN
                                    nwi := nwi + 1; wk_items[nwi] := j;
                                END IF;
                            END LOOP;
                            wk_to[wk] := nwi;
                        END IF;
                        FOR wq IN wk_from[wk] .. wk_to[wk] LOOP
                            j := wk_items[wq];
                            IF isv[j] AND NOT gone[j] AND (stated[j] > stated[i] OR document[j] = document[i]) THEN
                                IF flow OR (h0[j] <= ct AND ct < h1[j]) THEN
                                    seen := true;
                                ELSIF h1[j] <= ct AND h0[j] < h1[j] AND (last_close IS NULL OR h1[j] > last_close) THEN
                                    last_close := h1[j];
                                END IF;
                            END IF;
                        END LOOP;
                        IF NOT seen AND last_close IS NULL THEN
                            IF ci = i AND NOT rp[i] THEN
                                unpl[i] := true;
                            ELSIF ci = i THEN
                                isv[i] := c_value IS NOT NULL;
                            END IF;
                            CONTINUE;
                        END IF;
                    END IF;
                    wfirst := CASE WHEN c_wrong IS NULL THEN a ELSE wk_from[wk] END; wlast := CASE WHEN c_wrong IS NULL THEN b ELSE wk_to[wk] END;
                    FOR wq IN wfirst .. wlast LOOP
                        j := CASE WHEN c_wrong IS NULL THEN wq ELSE wk_items[wq] END;
                        IF NOT isv[j] OR gone[j] OR (stated[j] < stated[i] AND document[j] IS DISTINCT FROM document[i]) THEN
                            CONTINUE;
                        END IF;
                        IF c_wrong IS NOT NULL THEN
                            IF NOT (CASE WHEN seen THEN flow OR (h0[j] <= ct AND ct < h1[j]) ELSE h1[j] = last_close AND h0[j] < h1[j] END) THEN
                                CONTINUE;
                            END IF;
                        ELSIF c_value IS NULL OR NOT (ns[j] = ns[ci] AND ns[ci] <> '*' AND value[j] <> value[ci] AND (flow OR (h0[j] <= ct AND ct < h1[j]))) THEN
                            CONTINUE;
                        END IF;
                        IF rg[j] = rg[ci] THEN
                            CONTINUE;
                        ELSIF writer[j] = c_writer OR c_admin OR common_order OR coalesce(c_named && string_to_array(covered[j], ' '), false) THEN
                            gone[j] := true; placed := true; lo := least(lo, CASE WHEN tkn[j] THEN hs[j] ELSE h0[j] END); cby[j] := ci;
                            came := came OR cby[ci] IS NOT NULL;
                            by_doc[j] := document[ci]; by_rec[j] := record[ci]; by_day[j] := day[ci]; by_writer[j] := c_writer;
                        ELSIF chal[j] IS NULL THEN
                            chal[j] := day[ci]; chb[j] := ci;
                        END IF;
                    END LOOP;
                    IF ci <> i THEN
                        IF placed AND cls[ci] <> 'att' THEN
                            h0[ci] := least(h0[ci], lo); cq[ci] := h0[ci];
                        END IF;
                    ELSIF c_value IS NOT NULL THEN
                        isv[i] := true;
                        IF placed AND cls[i] <> 'att' THEN
                            h0[i] := CASE WHEN rp[i] THEN least(h0[i], lo) ELSE lo END; cq[i] := h0[i];
                        END IF;
                    END IF;
                END LOOP;
            END LOOP;
            FOR i IN a .. b LOOP
                IF unpl[i] THEN
                    st_unplaced[statement[i]] := true;
                END IF;
            END LOOP;

            -- The front at the day, latest stated first, each value once with every record that states it; what stands behind it.
            fv_value := '{}'; fv_ns := '{}'; fv_day := '{}'; fv_bound := '{}'; fv_since := '{}'; fv_late := '{}'; fv_records := '{}'; fv_stated := '{}';
            fv_item := '{}';
            FOR i IN a .. b LOOP
                fk[i] := NULL;
            END LOOP;
            nf := 0; not_compared := false; attested_front := false; last_close := NULL; last_cause := NULL; until := NULL;
            FOR q IN 1 .. b - a + 1 LOOP
                i := inv[q];
                IF NOT isv[i] THEN
                    CONTINUE;
                END IF;
                IF gone[i] THEN
                    st_gone[statement[i]] := true;
                    IF st_by[statement[i]] IS NULL THEN st_by[statement[i]] := i; END IF;
                    CONTINUE;
                END IF;
                st_live[statement[i]] := true;
                IF st_from[statement[i]] IS NULL OR h0[i] < st_from[statement[i]] THEN
                    st_from[statement[i]] := h0[i];
                END IF;
                IF st_until[statement[i]] IS NULL OR h1[i] >= st_until[statement[i]] THEN
                    st_until[statement[i]] := h1[i]; st_by[statement[i]] := i;
                END IF;
                IF h0[i] > on_day AND h0[i] < h1[i] THEN
                    st_planned[statement[i]] := true;
                    next_change := least(next_change, h0[i]);
                END IF;
                IF h1[i] > on_day AND h1[i] < 'infinity' AND h0[i] < h1[i] THEN
                    next_change := least(next_change, h1[i]);
                END IF;
                IF cls[i] = 'covered' AND p2[i] > on_day AND h0[i] < h1[i] THEN
                    next_change := least(next_change, p2[i]);
                END IF;
                -- A value held in the window is one a statement held on a day of it, as that day's front holds it: those days kept, the first
                -- and the last, a statement known by its receipt held from that day on.
                IF held_from IS NOT NULL THEN
                    in_from := greatest(h0[i], CASE WHEN cls[i] = 'bound' THEN lt[i] END, held_from);
                    in_last := least(h1[i], held_to) - 1;
                    IF in_from <= in_last THEN
                        held := true;
                        win := array_append(win, jsonb_build_array(field[a], value[i], in_from, in_last));
                    END IF;
                END IF;
                IF h1[i] <= on_day AND h0[i] < h1[i] AND (last_close IS NULL OR h1[i] > last_close) THEN
                    last_close := h1[i]; last_cause := cause[i];
                END IF;
                IF NOT (h0[i] <= on_day AND on_day < h1[i]) THEN
                    CONTINUE;
                END IF;
                st_front[statement[i]] := true;
                IF chal[i] IS NOT NULL AND chal[i] <= on_day THEN
                    st_challenged[statement[i]] := true;
                END IF;
                IF cls[i] <> 'bound' THEN
                    attested_front := true;
                END IF;
                IF cls[i] = 'covered' AND on_day >= p2[i] AND (until IS NULL OR p2[i] > until) THEN
                    until := p2[i];
                END IF;
                k := NULL;
                FOR j IN 1 .. nf LOOP
                    IF fv_ns[j] = ns[i] AND ns[i] <> '*' AND fv_value[j] = value[i] THEN
                        k := j;
                        EXIT;
                    END IF;
                END LOOP;
                IF k IS NULL THEN
                    FOR j IN 1 .. nf LOOP
                        IF NOT (fv_ns[j] = ns[i] AND ns[i] <> '*') THEN
                            not_compared := true;
                        END IF;
                    END LOOP;
                    nf := nf + 1;
                    fv_value[nf] := value[i]; fv_ns[nf] := ns[i]; fv_day[nf] := day[i]; fv_bound[nf] := NOT attested[i];
                    fv_since[nf] := h0[i]; fv_late[nf] := h0[i]; fv_records[nf] := jsonb_build_array(jsonb_build_array(space[i], record[i]));
                    fv_item[nf] := i; fk[i] := nf;
                ELSE
                    fk[i] := k;
                    fv_records[k] := fv_records[k] || jsonb_build_array(jsonb_build_array(space[i], record[i]));
                    fv_since[k] := least(fv_since[k], h0[i]); fv_late[k] := greatest(fv_late[k], h0[i]);
                END IF;
            END LOOP;
            -- An end whose day is a bound stands beside the values in front, undecided, unless each has a start in front attested after that
            -- day: a start orders the end before it, a day it shares orders neither. Such ends kept, the whole state's, then the field's.
            IF nf > 0 THEN
                bd := wsb; nbe := nws;
                FOR j IN a .. b LOOP
                    IF kind[j] = 'ends' AND cls[j] = 'bound' AND pv[j] = j AND lt[j] <= on_day THEN
                        bd := greatest(bd, lt[j]);
                        nbe := nbe + 1; be[nbe] := j;
                    END IF;
                END LOOP;
                fm := 'infinity';
                FOR j IN 1 .. nf LOOP
                    fm := least(fm, fv_late[j]);
                END LOOP;
                IF bd >= fm THEN
                    undecided_fields := undecided_fields || to_jsonb(field[a]);
                    undecided_day := greatest(undecided_day, bd);
                END IF;
            END IF;
            -- Beside each statement in front: the field's other values in front, undecided or, of two writes' Tier 3 values, not compared;
            -- what challenges it, which challenges it in turn; and each end kept that no start of its value in front orders, undecided:
            -- [why, field, value -- none of an end --, Space, record, document, day, writer].
            IF standings THEN
                FOR k IN 1 .. nf LOOP
                    fv_ends[k] := '[]';
                    FOR c IN 1 .. nbe LOOP
                        IF fv_late[k] <= lt[be[c]] THEN
                            fv_ends[k] := fv_ends[k] || jsonb_build_array(jsonb_build_array('undecided', field[a], NULL, space[be[c]], record[be[c]],
                                document[be[c]], day[be[c]], writer[be[c]]));
                        END IF;
                    END LOOP;
                END LOOP;
                FOR i IN a .. b LOOP
                    IF fk[i] IS NULL THEN
                        CONTINUE;
                    END IF;
                    FOR j IN 1 .. nf LOOP
                        IF j <> fk[i] THEN
                            k := fv_item[j];
                            st_beside[statement[i]] := st_beside[statement[i]] || jsonb_build_array(jsonb_build_array(
                                CASE WHEN fv_ns[j] = ns[i] AND ns[i] <> '*' THEN 'undecided' ELSE 'not_compared' END, field[a], fv_value[j], space[k], record[k],
                                document[k], fv_day[j], writer[k]));
                        END IF;
                    END LOOP;
                    IF chal[i] IS NOT NULL AND chal[i] <= on_day AND chb[i] IS NOT NULL THEN
                        k := chb[i];
                        st_beside[statement[i]] := st_beside[statement[i]] || jsonb_build_array(CASE WHEN k = 0
                            THEN jsonb_build_array('challenged', field[a], NULL, NULL, NULL, replaced_by[i], chal[i], replaced_writer[i])
                            ELSE jsonb_build_array('challenged', field[a], CASE WHEN kind[k] IN ('ends', 'corrects') OR pv[k] IS NULL THEN value[k] ELSE value[pv[k]] END,
                                space[k], record[k], document[k], chal[i], writer[k]) END);
                        IF k > 0 THEN
                            st_beside[statement[k]] := st_beside[statement[k]] || jsonb_build_array(jsonb_build_array('challenges', field[a], value[i], space[i],
                                record[i], document[i], day[i], writer[i]));
                        END IF;
                    END IF;
                    st_beside[statement[i]] := st_beside[statement[i]] || fv_ends[fk[i]];
                END LOOP;
            END IF;
            IF NOT attested_front AND last_cause IN ('end', 'replaced') THEN
                ended_fields := ended_fields || to_jsonb(field[a]);
                ended_day := greatest(ended_day, last_close);
            END IF;
            IF nf > 0 THEN
                vals := '[]';
                FOR j IN 1 .. nf LOOP
                    vals := vals || jsonb_build_array(jsonb_build_object('value', fv_value[j], 'day', fv_day[j], 'bound', fv_bound[j],
                        'records', fv_records[j]));
                END LOOP;
                fronts := fronts || jsonb_build_array(jsonb_build_object('field', field[a], 'values', vals,
                    'not_compared', not_compared, 'since', CASE WHEN fv_since[1] > '-infinity' THEN fv_since[1] END, 'attested_until', until));
            END IF;
        END LOOP;
        -- What ended, each kind of end with its fields and its latest day: the ends a proof orders, then those standing beside the front.
        IF jsonb_array_length(ended_fields) > 0 THEN
            ends := jsonb_build_array(jsonb_build_object('fields', ended_fields, 'day', ended_day));
        END IF;
        IF jsonb_array_length(undecided_fields) > 0 THEN
            ends := ends || jsonb_build_array(jsonb_build_object('fields', undecided_fields, 'day', undecided_day, 'undecided', true));
        END IF;
        out := jsonb_build_object('front', fronts, 'ended', CASE WHEN jsonb_array_length(ends) > 0 THEN ends END, 'next_change', next_change);
        IF held_from IS NOT NULL THEN
            out := out || jsonb_build_object('window', to_jsonb(win));
        END IF;
    END IF;

    -- Each statement's standing, and the lists behind the front, counted, each with its newest three.
    FOR i IN 1 .. m LOOP
        IF st_item[i] IS NULL THEN
            CONTINUE;
        END IF;
        j := st_item[i];
        rw := CASE
            WHEN kind[j] = 'proposes' THEN 'proposed'
            WHEN st_unplaced[i] THEN 'unplaced'
            WHEN st_front[i] AND st_challenged[i] THEN 'challenged'
            WHEN st_front[i] THEN 'front'
            WHEN st_planned[i] THEN 'planned'
            WHEN st_gone[i] AND NOT st_live[i] THEN 'corrected'
            WHEN NOT st_live[i] THEN 'proof'
            ELSE 'earlier' END;
        l := CASE rw WHEN 'challenged' THEN 1 WHEN 'earlier' THEN 2 WHEN 'corrected' THEN 3 WHEN 'proposed' THEN 4 WHEN 'planned' THEN 5
            WHEN 'unplaced' THEN 6 WHEN 'front' THEN CASE WHEN each THEN 7 END END;
        IF l IS NOT NULL THEN
            l_count[l] := l_count[l] + 1;
            s_day := day[j]; s_space := space[j]; s_record := record[j];
            FOR k IN (l - 1) * 3 + 1 .. (l - 1) * 3 + 3 LOOP
                IF l_record[k] IS NULL THEN
                    l_day[k] := s_day; l_space[k] := s_space; l_record[k] := s_record;
                    EXIT;
                END IF;
                IF s_day > l_day[k] OR (s_day = l_day[k] AND s_record < l_record[k]) OR (l_day[k] IS NULL AND s_day IS NOT NULL) THEN
                    t_day := l_day[k]; t_space := l_space[k]; t_record := l_record[k];
                    l_day[k] := s_day; l_space[k] := s_space; l_record[k] := s_record;
                    s_day := t_day; s_space := t_space; s_record := t_record;
                END IF;
            END LOOP;
        END IF;
        IF standings THEN
            standing := array_append(standing, jsonb_build_array(space[j], record[j], rw, CASE WHEN st_from[i] > '-infinity' THEN st_from[i] END,
                CASE WHEN st_until[i] < 'infinity' THEN st_until[i] END, by_doc[st_by[i]], by_rec[st_by[i]], by_day[st_by[i]], by_writer[st_by[i]], st_beside[i]));
        END IF;
    END LOOP;
    FOR l IN 1 .. CASE WHEN each THEN 7 ELSE 6 END LOOP
        vals := '[]';
        FOR k IN (l - 1) * 3 + 1 .. (l - 1) * 3 + 3 LOOP
            IF l_record[k] IS NOT NULL THEN
                vals := vals || jsonb_build_array(jsonb_build_array(l_space[k], l_record[k]));
            END IF;
        END LOOP;
        out := out || jsonb_build_object((ARRAY['challenged', 'earlier', 'corrected', 'proposed', 'planned', 'unplaced', 'stating'])[l],
            jsonb_build_object('count', l_count[l], 'newest', vals));
    END LOOP;
    out := out || jsonb_build_object('sources', (SELECT count(DISTINCT source[st_item[s.i]]) FROM generate_series(1, m) AS s(i) WHERE st_front[s.i]), 'held', held);
    IF standings THEN
        out := out || jsonb_build_object('standings', to_jsonb(standing));
    END IF;
    RETURN out;
END
$unit_front$;
-- core.replacements_held(jsonb) -> the replacements that hold over a read's documents: of the bound replacements a reader may read, each
-- {by, of, because, day, writer, mandated}, those whose replacing memory no mandated replacement of it as wrong undoes,
-- at every level, an undo of an undo restoring the first; one a replaced document, one with the mandate before one without, then one as
-- wrong before one as changed, the earlier first. A bound replacement names the version it read, so none holds in a cycle: the rounds end
-- by the chain's length.
CREATE OR REPLACE FUNCTION "core"."replacements_held"("edges" jsonb)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE PARALLEL SAFE
SET search_path = pg_catalog, pg_temp
AS $replacements_held$
DECLARE
    n integer := coalesce(jsonb_array_length(edges), 0);
    e jsonb;
    wronged boolean[] := '{}';
    next_wronged boolean[] := '{}';
    holds boolean;
    em boolean;
    jm boolean;
    best integer[] := '{}';
    out jsonb := '[]';
    i integer;
    j integer;
    round integer;
BEGIN
    FOR i IN 1 .. n LOOP
        wronged[i] := false;
    END LOOP;
    -- A document's replacer is undone where an unundone replacement of it as wrong stands with its writer's or the project's mandate.
    FOR round IN 1 .. n + 1 LOOP
        FOR i IN 1 .. n LOOP
            next_wronged[i] := false;
            FOR j IN 1 .. n LOOP
                IF (edges -> (j - 1) ->> 'of') = (edges -> (i - 1) ->> 'by') AND (edges -> (j - 1) ->> 'because') = 'wrong' AND NOT wronged[j]
                    AND coalesce((edges -> (j - 1) ->> 'mandated')::boolean, false) THEN
                    next_wronged[i] := true;
                END IF;
            END LOOP;
        END LOOP;
        EXIT WHEN next_wronged = wronged;
        wronged := next_wronged;
    END LOOP;
    FOR i IN 1 .. n LOOP
        IF wronged[i] THEN
            CONTINUE;
        END IF;
        e := edges -> (i - 1);
        em := coalesce((e ->> 'mandated')::boolean, false);
        holds := true;
        FOR j IN 1 .. n LOOP
            jm := coalesce((edges -> (j - 1) ->> 'mandated')::boolean, false);
            IF j <> i AND NOT wronged[j] AND (edges -> (j - 1) ->> 'of') = (e ->> 'of') AND ((jm AND NOT em) OR (jm = em AND (
                ((edges -> (j - 1) ->> 'because') = 'wrong' AND (e ->> 'because') <> 'wrong')
                OR ((edges -> (j - 1) ->> 'because') = (e ->> 'because') AND ((edges -> (j - 1) ->> 'day') < (e ->> 'day')
                    OR ((edges -> (j - 1) ->> 'day') = (e ->> 'day') AND (edges -> (j - 1) ->> 'by') < (e ->> 'by'))))))) THEN
                holds := false;
            END IF;
        END LOOP;
        IF holds THEN
            out := out || jsonb_build_array(jsonb_build_object('of_document', e ->> 'of', 'by_document', e ->> 'by', 'because', e ->> 'because',
                'day', e -> 'day', 'writer', e -> 'writer', 'mandated', e -> 'mandated'));
        END IF;
    END LOOP;
    RETURN out;
END
$replacements_held$;

CREATE SEQUENCE "core"."receipt_tickets" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9007199254740991 START WITH 1 CACHE 1 NO CYCLE;
CREATE SEQUENCE "core"."vocabulary_generations" AS bigint INCREMENT BY 1 MINVALUE 1 MAXVALUE 9007199254740991 START WITH 1 CACHE 1 NO CYCLE;

CREATE TABLE "core"."api_keys" (
    "key_id" text NOT NULL,
    "project_id" text NOT NULL,
    "app_id" text NOT NULL,
    "token_hash" text NOT NULL,
    "client_key_jwk" jsonb NOT NULL,
    "client_key_thumbprint" text NOT NULL,
    "space_ids" text[] NOT NULL,
    "read_space_ids" text[] NOT NULL DEFAULT ('{}'::text[]),
    "operations" text[] NOT NULL,
    "clear_policy" text NOT NULL DEFAULT 'on_request',
    "read_clear_policy" text NOT NULL DEFAULT 'forbidden',
    "name" text,
    "held_by" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "revoked_at" timestamp with time zone,
    "replaces" text,
    "replace_kind" text,
    "lineage_id" text NOT NULL,
    "idempotency_key_digest" text NOT NULL,
    "request_fingerprint" text NOT NULL,
    CONSTRAINT "api_keys_pk" PRIMARY KEY ("key_id"),
    CONSTRAINT "api_keys_key_id_format_chk" CHECK (key_id ~ '^key_[a-f0-9]{24}$'),
    CONSTRAINT "api_keys_token_hash_format_chk" CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "api_keys_client_key_jwk_chk" CHECK ((pg_catalog.jsonb_typeof(client_key_jwk) = 'object' AND (client_key_jwk - ARRAY['kty', 'crv', 'x', 'y']) = '{}'::jsonb AND client_key_jwk ->> 'kty' = 'EC' AND client_key_jwk ->> 'crv' = 'P-256' AND pg_catalog.jsonb_typeof(client_key_jwk -> 'x') = 'string' AND pg_catalog.jsonb_typeof(client_key_jwk -> 'y') = 'string' AND (client_key_jwk ->> 'x') ~ '^[A-Za-z0-9_-]{43}$' AND (client_key_jwk ->> 'y') ~ '^[A-Za-z0-9_-]{43}$') IS TRUE),
    CONSTRAINT "api_keys_client_key_thumbprint_chk" CHECK ((client_key_thumbprint = pg_catalog.rtrim(pg_catalog.translate(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('{"crv":"P-256","kty":"EC","x":"' || (client_key_jwk ->> 'x') || '","y":"' || (client_key_jwk ->> 'y') || '"}', 'UTF8')), 'base64'), '+/', '-_'), '=')) IS TRUE),
    CONSTRAINT "api_keys_space_ids_chk" CHECK (pg_catalog.cardinality(space_ids) BETWEEN 1 AND 50 AND core.all_distinct(space_ids) AND core.all_match(space_ids, '^[A-Za-z0-9_-]+$', '[1,128]'::int4range)),
    CONSTRAINT "api_keys_read_space_ids_chk" CHECK (pg_catalog.cardinality(read_space_ids) <= 50 AND core.all_distinct(read_space_ids) AND core.all_match(read_space_ids, '^[A-Za-z0-9_-]+$', '[1,128]'::int4range)),
    CONSTRAINT "api_keys_spaces_within_chk" CHECK (core.distinct_within(space_ids || read_space_ids, 50)),
    CONSTRAINT "api_keys_operations_chk" CHECK (pg_catalog.cardinality(operations) BETWEEN 1 AND 4 AND core.all_distinct(operations) AND operations <@ ARRAY['ingest', 'search', 'chat', 'history']::text[]),
    CONSTRAINT "api_keys_clear_policy_chk" CHECK (clear_policy IN ('on_request','forbidden')),
    CONSTRAINT "api_keys_read_clear_policy_chk" CHECK (read_clear_policy IN ('on_request','forbidden')),
    CONSTRAINT "api_keys_name_chk" CHECK (name IS NULL OR pg_catalog.char_length(name) BETWEEN 1 AND 100),
    CONSTRAINT "api_keys_held_by_chk" CHECK (held_by ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "api_keys_lifetime_chk" CHECK (expires_at > created_at AND expires_at <= created_at + interval '31536000 seconds'),
    CONSTRAINT "api_keys_revoked_at_chk" CHECK (revoked_at IS NULL OR revoked_at >= created_at),
    CONSTRAINT "api_keys_replace_chk" CHECK ((replaces IS NULL) = (replace_kind IS NULL) AND (replace_kind IS NULL OR replace_kind IN ('rotation','adoption')) AND (replaces IS NULL) = (lineage_id = key_id) AND replaces IS DISTINCT FROM key_id),
    CONSTRAINT "api_keys_operation_chk" CHECK (idempotency_key_digest ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "api_keys_space_ids_list_ck" CHECK (pg_catalog.cardinality("space_ids") = 0 OR (pg_catalog.array_ndims("space_ids") = 1 AND pg_catalog.array_lower("space_ids", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "space_ids") = 0)),
    CONSTRAINT "api_keys_read_space_ids_list_ck" CHECK (pg_catalog.cardinality("read_space_ids") = 0 OR (pg_catalog.array_ndims("read_space_ids") = 1 AND pg_catalog.array_lower("read_space_ids", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "read_space_ids") = 0)),
    CONSTRAINT "api_keys_operations_list_ck" CHECK (pg_catalog.cardinality("operations") = 0 OR (pg_catalog.array_ndims("operations") = 1 AND pg_catalog.array_lower("operations", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "operations") = 0))
);

CREATE TABLE "core"."apps" (
    "app_id" text NOT NULL,
    "project_id" text NOT NULL,
    "clear_policy" text NOT NULL DEFAULT 'on_request',
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "name" text NOT NULL,
    "kind" text NOT NULL,
    "mcp_client_id" text,
    "requests_per_minute" integer,
    "clear_approval" text,
    "revision" integer NOT NULL DEFAULT 1,
    "created_by" text NOT NULL,
    "idempotency_key_digest" text NOT NULL,
    "request_fingerprint" text NOT NULL,
    "deleted_at" timestamp with time zone,
    "deleted_by" text,
    CONSTRAINT "apps_pk" PRIMARY KEY ("app_id"),
    CONSTRAINT "apps_app_id_format_chk" CHECK (app_id ~ '^app_[a-f0-9]{24}$'),
    CONSTRAINT "apps_clear_policy_chk" CHECK (clear_policy IN ('on_request','forbidden')),
    CONSTRAINT "apps_name_chk" CHECK (pg_catalog.char_length(name) BETWEEN 1 AND 100),
    CONSTRAINT "apps_kind_chk" CHECK (kind IN ('agent', 'mcp_client') AND (kind = 'mcp_client') = (mcp_client_id IS NOT NULL)),
    CONSTRAINT "apps_mcp_client_id_chk" CHECK (mcp_client_id IS NULL OR (mcp_client_id ~ '^https://[!-~]+$' AND pg_catalog.char_length(mcp_client_id) <= 2048)),
    CONSTRAINT "apps_requests_per_minute_chk" CHECK (requests_per_minute IS NULL OR requests_per_minute >= 1),
    CONSTRAINT "apps_clear_approval_chk" CHECK ((kind = 'mcp_client') = (clear_approval IS NOT NULL) AND clear_approval IN ('approved','unverified')),
    CONSTRAINT "apps_revision_chk" CHECK (revision >= 1),
    CONSTRAINT "apps_created_by_chk" CHECK (created_by ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "apps_operation_chk" CHECK (idempotency_key_digest ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "apps_tombstone_chk" CHECK ((deleted_at IS NULL) = (deleted_by IS NULL) AND (deleted_at IS NULL OR deleted_at >= created_at))
);

CREATE TABLE "core"."audit_logs" (
    "id" uuid NOT NULL DEFAULT (pg_catalog.gen_random_uuid()),
    "project_id" text NOT NULL,
    "actor_kind" text NOT NULL,
    "actor_id" text NOT NULL,
    "action" text NOT NULL,
    "target_collection" text NOT NULL,
    "target_doc_path" text NOT NULL,
    "before_state" text,
    "after_state" text,
    "occurred_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "expires_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now() + interval '365 days'),
    CONSTRAINT "audit_logs_pk" PRIMARY KEY ("id"),
    CONSTRAINT "audit_logs_action_chk" CHECK (action IN ('app_created','app_updated','host_approval_changed','app_deleted','api_key_issued','api_key_rotated','api_key_adopted','api_key_revoked','api_keys_revoked_held_by','project_updated','exit_switch_changed','release_switch_changed','administrator_added','administrator_removed','member_added','member_removed','identities_linked','identities_vetoed','identities_unmerged','identities_unmerge_removed','person_erasure_confirmed','person_request_closed','closing_grant_created','closing_grant_deleted','type_declared','type_open','type_closed','type_open_to_texts','type_closed_to_texts','masking_profile_changed','served_in_clear')),
    CONSTRAINT "audit_logs_actor_kind_chk" CHECK (actor_kind IN ('subject','api_key','system')),
    CONSTRAINT "audit_logs_actor_id_chk" CHECK (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$')),
    CONSTRAINT "audit_logs_change_chk" CHECK ((action IN ('exit_switch_changed','release_switch_changed','host_approval_changed','masking_profile_changed','app_deleted')) = (before_state IS NOT NULL) AND (action IN ('exit_switch_changed','release_switch_changed','host_approval_changed','masking_profile_changed','served_in_clear')) = (after_state IS NOT NULL) AND (after_state IS NULL OR before_state IS NULL OR before_state <> after_state)),
    CONSTRAINT "audit_logs_states_chk" CHECK ((action <> 'exit_switch_changed' OR (before_state IN ('on_request','forbidden') AND after_state IN ('on_request','forbidden'))) AND (action <> 'release_switch_changed' OR (before_state IN ('on_request','forbidden') AND after_state IN ('on_request','forbidden'))) AND (action <> 'host_approval_changed' OR (before_state IN ('approved','unverified') AND after_state IN ('approved','unverified'))) AND (action NOT IN ('masking_profile_changed') OR (before_state ~ '^[0-9]+( (person|username|organization|country|region|city|site|street|postcode|email|phone|domain|ip_address|dob|personal_date|age|amount|case_number|invoice_number|customer_number|cheque_number|other_reference))*$' AND after_state ~ '^[0-9]+( (person|username|organization|country|region|city|site|street|postcode|email|phone|domain|ip_address|dob|personal_date|age|amount|case_number|invoice_number|customer_number|cheque_number|other_reference))*$')) AND (action <> 'app_deleted' OR before_state IN ('on_request','on_request approved','on_request unverified','forbidden','forbidden approved','forbidden unverified')) AND (action NOT IN ('served_in_clear') OR after_state ~ '^rows [0-9]+ writings [0-9]+ results [0-9]+$')),
    CONSTRAINT "audit_logs_expiry_chk" CHECK (expires_at > occurred_at),
    CONSTRAINT "audit_logs_life_chk" CHECK ((action IN ('exit_switch_changed','release_switch_changed','host_approval_changed','masking_profile_changed','app_deleted')) = (expires_at = 'infinity'::pg_catalog.timestamptz))
);

CREATE TABLE "core"."authentication_barriers" (
    "subject" text NOT NULL,
    "barred_at" timestamp with time zone NOT NULL,
    CONSTRAINT "authentication_barriers_pk" PRIMARY KEY ("subject"),
    CONSTRAINT "authentication_barriers_subject_chk" CHECK (subject ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]')
);

CREATE TABLE "core"."authentication_sessions" (
    "session_id" uuid NOT NULL DEFAULT (pg_catalog.gen_random_uuid()),
    "token_hash" text NOT NULL,
    "subject" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "revoked_at" timestamp with time zone,
    "profile" text NOT NULL,
    "client_key_jwk" jsonb,
    "client_key_thumbprint" text,
    "previous_key_jwk" jsonb,
    "previous_key_thumbprint" text,
    "minted_key_thumbprint" text,
    "previous_key_until" timestamp with time zone,
    "session_use" text NOT NULL,
    "audience" text,
    "parent_session_id" uuid,
    "refresh_family_id" uuid,
    CONSTRAINT "authentication_sessions_pk" PRIMARY KEY ("session_id"),
    CONSTRAINT "authentication_sessions_token_hash_format_chk" CHECK (token_hash ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "authentication_sessions_subject_chk" CHECK (subject ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "authentication_sessions_lifetime_chk" CHECK (expires_at > created_at AND expires_at <= created_at + interval '43200 seconds'),
    CONSTRAINT "authentication_sessions_revoked_at_chk" CHECK (revoked_at IS NULL OR revoked_at >= created_at),
    CONSTRAINT "authentication_sessions_profile_chk" CHECK (profile IN ('bound', 'unbound') AND (profile = 'bound') = (client_key_jwk IS NOT NULL) AND (client_key_jwk IS NULL) = (client_key_thumbprint IS NULL)),
    CONSTRAINT "authentication_sessions_client_key_jwk_chk" CHECK (client_key_jwk IS NULL OR (pg_catalog.jsonb_typeof(client_key_jwk) = 'object' AND (client_key_jwk - ARRAY['kty', 'crv', 'x', 'y']) = '{}'::jsonb AND client_key_jwk ->> 'kty' = 'EC' AND client_key_jwk ->> 'crv' = 'P-256' AND pg_catalog.jsonb_typeof(client_key_jwk -> 'x') = 'string' AND pg_catalog.jsonb_typeof(client_key_jwk -> 'y') = 'string' AND (client_key_jwk ->> 'x') ~ '^[A-Za-z0-9_-]{43}$' AND (client_key_jwk ->> 'y') ~ '^[A-Za-z0-9_-]{43}$') IS TRUE),
    CONSTRAINT "authentication_sessions_client_key_thumbprint_chk" CHECK (client_key_jwk IS NULL OR (client_key_thumbprint = pg_catalog.rtrim(pg_catalog.translate(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('{"crv":"P-256","kty":"EC","x":"' || (client_key_jwk ->> 'x') || '","y":"' || (client_key_jwk ->> 'y') || '"}', 'UTF8')), 'base64'), '+/', '-_'), '=')) IS TRUE),
    CONSTRAINT "authentication_sessions_minted_key_chk" CHECK ((client_key_jwk IS NULL) = (minted_key_thumbprint IS NULL) AND (minted_key_thumbprint IS NULL OR minted_key_thumbprint ~ '^[A-Za-z0-9_-]{43}$')),
    CONSTRAINT "authentication_sessions_previous_key_chk" CHECK ((previous_key_jwk IS NULL) = (previous_key_thumbprint IS NULL) AND (previous_key_jwk IS NULL) = (previous_key_until IS NULL) AND (previous_key_jwk IS NULL OR profile = 'bound')),
    CONSTRAINT "authentication_sessions_previous_key_jwk_chk" CHECK (previous_key_jwk IS NULL OR (pg_catalog.jsonb_typeof(previous_key_jwk) = 'object' AND (previous_key_jwk - ARRAY['kty', 'crv', 'x', 'y']) = '{}'::jsonb AND previous_key_jwk ->> 'kty' = 'EC' AND previous_key_jwk ->> 'crv' = 'P-256' AND pg_catalog.jsonb_typeof(previous_key_jwk -> 'x') = 'string' AND pg_catalog.jsonb_typeof(previous_key_jwk -> 'y') = 'string' AND (previous_key_jwk ->> 'x') ~ '^[A-Za-z0-9_-]{43}$' AND (previous_key_jwk ->> 'y') ~ '^[A-Za-z0-9_-]{43}$') IS TRUE),
    CONSTRAINT "authentication_sessions_previous_key_thumbprint_chk" CHECK (previous_key_jwk IS NULL OR (previous_key_thumbprint = pg_catalog.rtrim(pg_catalog.translate(pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to('{"crv":"P-256","kty":"EC","x":"' || (previous_key_jwk ->> 'x') || '","y":"' || (previous_key_jwk ->> 'y') || '"}', 'UTF8')), 'base64'), '+/', '-_'), '=')) IS TRUE),
    CONSTRAINT "authentication_sessions_edge_chk" CHECK ((profile = 'unbound') = (audience IS NOT NULL) AND (audience IS NULL OR audience IN ('edge-rest', 'edge-mcp')) AND (audience IS NOT DISTINCT FROM 'edge-rest') = (parent_session_id IS NOT NULL) AND (audience IS NOT DISTINCT FROM 'edge-mcp') = (refresh_family_id IS NOT NULL) AND parent_session_id IS DISTINCT FROM session_id AND (profile <> 'unbound' OR expires_at <= created_at + interval '900 seconds')),
    CONSTRAINT "authentication_sessions_use_chk" CHECK (session_use IN ('data', 'admin') AND (session_use <> 'admin' OR (profile = 'bound' AND expires_at <= created_at + interval '900 seconds')))
);

CREATE TABLE "core"."closing_grants" (
    "project_id" text NOT NULL,
    "grant_id" text NOT NULL,
    "writers" text[] NOT NULL,
    "type_id" text,
    "cluster_id" text,
    "granted_by" text NOT NULL,
    "granted_at" timestamp with time zone NOT NULL,
    "idempotency_key_digest" text NOT NULL,
    "request_fingerprint" text NOT NULL,
    CONSTRAINT "closing_grants_pk" PRIMARY KEY ("project_id", "grant_id"),
    CONSTRAINT "closing_grants_grant_id_chk" CHECK (grant_id ~ '^grt_[a-f0-9]{24}$'),
    CONSTRAINT "closing_grants_writers_chk" CHECK (pg_catalog.cardinality(writers) BETWEEN 2 AND 20 AND core.all_distinct(writers) AND core.all_match(writers, '^(app|key)_[a-f0-9]+$', '[28,28]'::int4range)),
    CONSTRAINT "closing_grants_scope_chk" CHECK (pg_catalog.num_nulls(type_id, cluster_id) = 1),
    CONSTRAINT "closing_grants_type_id_chk" CHECK (type_id ~ '^typ_[a-f0-9]{24}$'),
    CONSTRAINT "closing_grants_granted_by_chk" CHECK (granted_by ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "closing_grants_operation_chk" CHECK (idempotency_key_digest ~ '^[a-f0-9]{64}$' AND request_fingerprint ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "closing_grants_writers_list_ck" CHECK (pg_catalog.cardinality("writers") = 0 OR (pg_catalog.array_ndims("writers") = 1 AND pg_catalog.array_lower("writers", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "writers") = 0))
);

CREATE TABLE "core"."cluster_members" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "subject" text NOT NULL,
    "added_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "added_by" text NOT NULL,
    "deleted_at" timestamp with time zone,
    "deleted_by" text,
    CONSTRAINT "cluster_members_pk" PRIMARY KEY ("project_id", "cluster_id", "subject"),
    CONSTRAINT "cluster_members_tombstone_chk" CHECK ((deleted_at IS NULL) = (deleted_by IS NULL))
);

CREATE TABLE "core"."clusters" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "cluster_name" text NOT NULL,
    "description" text,
    "state" text NOT NULL DEFAULT 'active',
    "current_epoch" integer NOT NULL DEFAULT 0,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "deleted_at" timestamp with time zone,
    "created_by" text,
    "creation_key_digest" text,
    "creation_fingerprint" text,
    "purge_attempts" integer NOT NULL DEFAULT 0,
    "purge_failure" text,
    "purge_available_at" timestamp with time zone,
    "purge_owed" boolean NOT NULL DEFAULT false,
    CONSTRAINT "clusters_pk" PRIMARY KEY ("project_id", "cluster_id"),
    CONSTRAINT "clusters_creation_chk" CHECK ((created_by IS NULL) = (creation_key_digest IS NULL) AND (created_by IS NULL) = (creation_fingerprint IS NULL) AND (creation_key_digest IS NULL OR creation_key_digest ~ '^[a-f0-9]{64}$') AND (creation_fingerprint IS NULL OR creation_fingerprint ~ '^[a-f0-9]{64}$')),
    CONSTRAINT "clusters_cluster_id_format" CHECK (cluster_id ~ '^[A-Za-z0-9_-]{1,128}$'),
    CONSTRAINT "clusters_cluster_name_min" CHECK ((pg_catalog.char_length(cluster_name) >= 3 OR pg_catalog.char_length(cluster_name) + pg_catalog.char_length(pg_catalog.regexp_replace(cluster_name, '[^\U00010000-\U0010ffff]', '', 'g')) >= 3)),
    CONSTRAINT "clusters_state_enum" CHECK (state IN ('active','rekeying')),
    CONSTRAINT "clusters_current_epoch_range" CHECK (current_epoch BETWEEN 0 AND 2147483647),
    CONSTRAINT "clusters_purge_chk" CHECK (purge_attempts >= 0 AND (purge_attempts = 0) = (purge_failure IS NULL) AND (purge_failure IS NULL) = (purge_available_at IS NULL) AND (purge_attempts = 0 OR deleted_at IS NOT NULL) AND (purge_failure IS NULL OR purge_failure IN ('statement_bound','lock_held','statement','masker_unavailable','masker_refused')))
);

CREATE TABLE "core"."conversation_messages" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "conversation_id" text NOT NULL,
    "position" integer NOT NULL,
    "role" text NOT NULL,
    "family_id" text NOT NULL,
    "speaker" text,
    "actor_kind" text,
    "actor_id" text,
    "idempotency_key_digest" text,
    "request_fingerprint" text,
    "text" text NOT NULL,
    "entries" text[] NOT NULL DEFAULT ('{}'::text[]),
    "tags" text[] NOT NULL DEFAULT ('{}'::text[]),
    "erasure_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "piece_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "mention_lookup" jsonb NOT NULL DEFAULT ('[]'::jsonb),
    "value_subjects" jsonb,
    "tier3_ns" text,
    "shown" jsonb,
    "answer" jsonb,
    "results" jsonb,
    "released" bytea,
    "source_writes" text[] NOT NULL DEFAULT ('{}'::text[]),
    "source_versions" text[] NOT NULL DEFAULT ('{}'::text[]),
    "source_facts" text[] NOT NULL DEFAULT ('{}'::text[]),
    "created_at" timestamp with time zone DEFAULT (pg_catalog.now()),
    "source_types" text[] NOT NULL DEFAULT ('{}'::text[]),
    CONSTRAINT "conversation_messages_pk" PRIMARY KEY ("project_id", "cluster_id", "conversation_id", "position"),
    CONSTRAINT "conversation_messages_place_chk" CHECK (position >= 1),
    CONSTRAINT "conversation_messages_role_chk" CHECK (role IN ('turn','answer','gone') AND family_id ~ '^[a-f0-9]{32}$' AND (role = 'answer' OR family_id ~ '^[0-7]')
        AND (role <> 'answer' OR family_id ~ '^[89a-f]')),
    CONSTRAINT "conversation_messages_turn_chk" CHECK ((role = 'turn') = (speaker IS NOT NULL) AND (role = 'turn') = (actor_kind IS NOT NULL) AND (actor_kind IS NULL) = (actor_id IS NULL)
        AND (role = 'answer') = (idempotency_key_digest IS NULL) AND (role = 'turn') = (tier3_ns IS NOT NULL) AND (role <> 'answer' OR answer IS NOT NULL) AND (role <> 'gone' OR answer IS NULL)
        AND (role = 'turn') = (request_fingerprint IS NOT NULL) AND (role = 'turn') = (shown IS NOT NULL)),
    CONSTRAINT "conversation_messages_speaker_chk" CHECK (speaker IS NULL OR speaker IN ('person','agent')),
    CONSTRAINT "conversation_messages_actor_kind_chk" CHECK (actor_kind IN ('subject','api_key')),
    CONSTRAINT "conversation_messages_actor_chk" CHECK (actor_kind IS NULL OR (actor_kind <> 'subject' OR actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]') AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$')),
    CONSTRAINT "conversation_messages_key_chk" CHECK ((idempotency_key_digest IS NULL OR idempotency_key_digest ~ '^[a-f0-9]{64}$')
        AND (request_fingerprint IS NULL OR request_fingerprint ~ '^[a-f0-9]{64}$') AND (shown IS NULL OR pg_catalog.jsonb_typeof(shown) = 'array')),
    CONSTRAINT "conversation_messages_created_at_chk" CHECK ((role = 'gone') = (created_at IS NULL)),
    CONSTRAINT "conversation_messages_text_chk" CHECK ((role = 'gone') = (text = '') AND (role = 'gone' OR pg_catalog.char_length(pg_catalog.replace(text, '[REDACTED]', '_')) BETWEEN 1 AND 20000)),
    CONSTRAINT "conversation_messages_handles_chk" CHECK ((CASE WHEN pg_catalog.cardinality(tags) = 0 THEN true ELSE core.all_distinct(tags) AND core.all_match(tags, '^\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]$', '[24,31]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(erasure_keys) = 0 THEN true ELSE core.all_distinct(erasure_keys) AND core.all_match(erasure_keys, '^ek1_[a-f0-9]+$', '[68,68]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(piece_keys) = 0 THEN true ELSE core.all_distinct(piece_keys) AND core.all_match(piece_keys, '^ec1_[a-f0-9]+$', '[68,68]'::int4range) END)),
    CONSTRAINT "conversation_messages_tags_hold_chk" CHECK (core.tags_hold(tags, ARRAY[text, answer::text], '\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]')),
    CONSTRAINT "conversation_messages_mention_lookup_chk" CHECK (core.mention_lookup_ok(mention_lookup, tags)),
    CONSTRAINT "conversation_messages_value_subjects_chk" CHECK ((CASE WHEN value_subjects IS NULL THEN true ELSE core.value_subjects_ok(value_subjects, pg_catalog.array_cat(tags, erasure_keys)) END)),
    CONSTRAINT "conversation_messages_tier3_ns_chk" CHECK (tier3_ns IS NULL OR tier3_ns ~ '^[0-9a-f]{16}$'),
    CONSTRAINT "conversation_messages_sources_chk" CHECK ((role = 'answer' OR (pg_catalog.cardinality(source_writes) = 0 AND pg_catalog.cardinality(source_versions) = 0
        AND pg_catalog.cardinality(source_facts) = 0 AND pg_catalog.cardinality(source_types) = 0)) AND (CASE WHEN pg_catalog.cardinality(source_writes) = 0 THEN true ELSE core.all_distinct(source_writes) AND core.all_match(source_writes, '^[0-9a-f]+$', '[16,16]'::int4range) END)
        AND (CASE WHEN pg_catalog.cardinality(source_versions) = 0 THEN true ELSE core.all_distinct(source_versions) AND core.all_match(source_versions, '^doc_[a-f0-9]{32}:[1-9][0-9]*$', '[38,47]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(source_facts) = 0 THEN true ELSE core.all_distinct(source_facts) AND core.all_match(source_facts, '^[89a-f][0-9a-f]+$', '[32,32]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(source_types) = 0 THEN true ELSE core.all_distinct(source_types) AND core.all_match(source_types, '^typ_[a-f0-9]{24}:[1-9][0-9]*$', '[30,39]'::int4range) END)),
    CONSTRAINT "conversation_messages_answer_chk" CHECK ((answer IS NULL OR pg_catalog.jsonb_typeof(answer) = 'object') AND (results IS NULL OR pg_catalog.jsonb_typeof(results) = 'array')
        AND (role = 'answer' OR (results IS NULL AND released IS NULL))),
    CONSTRAINT "conversation_messages_entries_list_ck" CHECK (pg_catalog.cardinality("entries") = 0 OR (pg_catalog.array_ndims("entries") = 1 AND pg_catalog.array_lower("entries", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "entries") = 0)),
    CONSTRAINT "conversation_messages_tags_list_ck" CHECK (pg_catalog.cardinality("tags") = 0 OR (pg_catalog.array_ndims("tags") = 1 AND pg_catalog.array_lower("tags", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "tags") = 0)),
    CONSTRAINT "conversation_messages_erasure_keys_list_ck" CHECK (pg_catalog.cardinality("erasure_keys") = 0 OR (pg_catalog.array_ndims("erasure_keys") = 1 AND pg_catalog.array_lower("erasure_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "erasure_keys") = 0)),
    CONSTRAINT "conversation_messages_piece_keys_list_ck" CHECK (pg_catalog.cardinality("piece_keys") = 0 OR (pg_catalog.array_ndims("piece_keys") = 1 AND pg_catalog.array_lower("piece_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "piece_keys") = 0)),
    CONSTRAINT "conversation_messages_source_writes_list_ck" CHECK (pg_catalog.cardinality("source_writes") = 0 OR (pg_catalog.array_ndims("source_writes") = 1 AND pg_catalog.array_lower("source_writes", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "source_writes") = 0)),
    CONSTRAINT "conversation_messages_source_versions_list_ck" CHECK (pg_catalog.cardinality("source_versions") = 0 OR (pg_catalog.array_ndims("source_versions") = 1 AND pg_catalog.array_lower("source_versions", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "source_versions") = 0)),
    CONSTRAINT "conversation_messages_source_facts_list_ck" CHECK (pg_catalog.cardinality("source_facts") = 0 OR (pg_catalog.array_ndims("source_facts") = 1 AND pg_catalog.array_lower("source_facts", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "source_facts") = 0)),
    CONSTRAINT "conversation_messages_source_types_list_ck" CHECK (pg_catalog.cardinality("source_types") = 0 OR (pg_catalog.array_ndims("source_types") = 1 AND pg_catalog.array_lower("source_types", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "source_types") = 0))
);

CREATE TABLE "core"."conversations" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "conversation_id" text NOT NULL,
    "actor_kind" text NOT NULL,
    "actor_id" text NOT NULL,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "creation_key_digest" text NOT NULL,
    "creation_fingerprint" text NOT NULL,
    "private" boolean NOT NULL,
    "off_record" boolean NOT NULL,
    "last_position" integer NOT NULL DEFAULT 0,
    "agent_text" boolean NOT NULL DEFAULT false,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "generation" bigint NOT NULL DEFAULT 0,
    CONSTRAINT "conversations_pk" PRIMARY KEY ("project_id", "cluster_id", "conversation_id"),
    CONSTRAINT "conversations_conversation_id_format_chk" CHECK (conversation_id ~ '^conv_[a-f0-9]{24}$'),
    CONSTRAINT "conversations_actor_kind_chk" CHECK (actor_kind IN ('subject','api_key')),
    CONSTRAINT "conversations_actor_chk" CHECK ((actor_kind <> 'subject' OR (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' AND owner_kind = 'subject' AND owner_id = actor_id)) AND (actor_kind <> 'api_key' OR (owner_kind IN ('app','app_end_user') AND actor_id ~ '^key_[a-f0-9]{24}$'))),
    CONSTRAINT "conversations_owner_kind_chk" CHECK (owner_kind IN ('subject','app','app_end_user')),
    CONSTRAINT "conversations_owner_id_format_chk" CHECK ((owner_kind <> 'app' OR owner_id ~ '^app_[a-f0-9]{24}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^app_[a-f0-9]{24}/.')),
    CONSTRAINT "conversations_creation_chk" CHECK (creation_key_digest ~ '^[a-f0-9]{64}$' AND creation_fingerprint ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "conversations_last_position_chk" CHECK (last_position >= 0)
);

CREATE TABLE "core"."creation_receipts" (
    "made" text NOT NULL,
    "created_by" text NOT NULL,
    "creation_key_digest" text NOT NULL,
    CONSTRAINT "creation_receipts_pk" PRIMARY KEY ("made", "created_by", "creation_key_digest"),
    CONSTRAINT "creation_receipts_made_enum" CHECK (made IN ('project','space')),
    CONSTRAINT "creation_receipts_digest_chk" CHECK (creation_key_digest ~ '^[a-f0-9]{64}$')
);

CREATE TABLE "core"."deletion_audits" (
    "id" uuid NOT NULL DEFAULT (pg_catalog.gen_random_uuid()),
    "project_ref" text NOT NULL,
    "project_incarnation_id" uuid NOT NULL,
    "actor_kind" text NOT NULL,
    "actor_id" text NOT NULL,
    "kind" text NOT NULL,
    "occurred_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "expires_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now() + interval '365 days'),
    CONSTRAINT "deletion_audits_pk" PRIMARY KEY ("id"),
    CONSTRAINT "deletion_audits_actor_kind_chk" CHECK (actor_kind IN ('subject','api_key')),
    CONSTRAINT "deletion_audits_actor_id_chk" CHECK (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$')),
    CONSTRAINT "deletion_audits_actor_of_kind_chk" CHECK ((actor_kind = 'api_key') = (kind = 'end_user')),
    CONSTRAINT "deletion_audits_kind_chk" CHECK (kind IN ('document','space','project','end_user','conversation','message')),
    CONSTRAINT "deletion_audits_expiry_chk" CHECK (expires_at > occurred_at)
);

CREATE TABLE "core"."deletion_counters" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "counter" bigint NOT NULL DEFAULT 0,
    CONSTRAINT "deletion_counters_pk" PRIMARY KEY ("project_id", "cluster_id"),
    CONSTRAINT "deletion_counters_counter_chk" CHECK (counter >= 0)
);

CREATE TABLE "core"."document_changes" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "document_id" text NOT NULL,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "space_publication" jsonb,
    "version" integer NOT NULL,
    "stage" integer NOT NULL,
    "change" text NOT NULL,
    "changes" integer NOT NULL,
    "type_ids" text[] NOT NULL DEFAULT ('{}'::text[]),
    "type_ids_ever" text[] NOT NULL DEFAULT ('{}'::text[]),
    "source" text NOT NULL,
    "speaker" text NOT NULL,
    "host" text,
    "version_at" timestamp with time zone NOT NULL,
    "replaces_document" text,
    "replaced_ever" text[] NOT NULL DEFAULT ('{}'::text[]),
    "changed_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "ticket" bigint,
    CONSTRAINT "document_changes_pk" PRIMARY KEY ("project_id", "document_id"),
    CONSTRAINT "document_changes_document_id_chk" CHECK (document_id ~ '^doc_[a-f0-9]{32}$'),
    CONSTRAINT "document_changes_owner_kind_chk" CHECK (owner_kind IN ('subject','app','app_end_user')),
    CONSTRAINT "document_changes_owner_id_format_chk" CHECK ((owner_kind <> 'app' OR owner_id ~ '^app_[a-f0-9]{24}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^app_[a-f0-9]{24}/.')),
    CONSTRAINT "document_changes_version_chk" CHECK (version >= 1 AND stage BETWEEN 1 AND 3 AND changes >= 1),
    CONSTRAINT "document_changes_change_chk" CHECK (change IN ('version','stage','erased','deleted')),
    CONSTRAINT "document_changes_writing_chk" CHECK (speaker IN ('person','agent') AND source IN ('document','said') AND (host IS NULL OR host ~ '^[a-f0-9]{64}$')),
    CONSTRAINT "document_changes_type_ids_chk" CHECK (core.all_distinct(type_ids) AND core.all_match(type_ids, '^typ_[a-f0-9]+$', '[28,28]'::int4range) AND core.all_distinct(type_ids_ever) AND core.all_match(type_ids_ever, '^typ_[a-f0-9]+$', '[28,28]'::int4range)),
    CONSTRAINT "document_changes_replaces_chk" CHECK (replaces_document IS NULL OR (replaces_document ~ '^doc_[a-f0-9]{32}$' AND replaces_document <> document_id)),
    CONSTRAINT "document_changes_replaced_ever_chk" CHECK (core.all_distinct(replaced_ever) AND core.all_match(replaced_ever, '^doc_[a-f0-9]+$', '[36,36]'::int4range)),
    CONSTRAINT "document_changes_ticket_chk" CHECK (ticket IS NULL OR ticket >= 1),
    CONSTRAINT "document_changes_type_ids_list_ck" CHECK (pg_catalog.cardinality("type_ids") = 0 OR (pg_catalog.array_ndims("type_ids") = 1 AND pg_catalog.array_lower("type_ids", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "type_ids") = 0)),
    CONSTRAINT "document_changes_type_ids_ever_list_ck" CHECK (pg_catalog.cardinality("type_ids_ever") = 0 OR (pg_catalog.array_ndims("type_ids_ever") = 1 AND pg_catalog.array_lower("type_ids_ever", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "type_ids_ever") = 0)),
    CONSTRAINT "document_changes_replaced_ever_list_ck" CHECK (pg_catalog.cardinality("replaced_ever") = 0 OR (pg_catalog.array_ndims("replaced_ever") = 1 AND pg_catalog.array_lower("replaced_ever", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "replaced_ever") = 0))
);

CREATE TABLE "core"."document_fences" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "source_key" text NOT NULL,
    "ticket" bigint NOT NULL,
    "open_versions" text[] NOT NULL DEFAULT ('{}'::text[]),
    CONSTRAINT "document_fences_pk" PRIMARY KEY ("project_id", "cluster_id", "source_key"),
    CONSTRAINT "document_fences_source_key_chk" CHECK (source_key ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "document_fences_ticket_chk" CHECK (ticket >= 1),
    CONSTRAINT "document_fences_open_versions_chk" CHECK (core.all_match(open_versions, '^[a-f0-9]+$', '[32,32]'::int4range)),
    CONSTRAINT "document_fences_open_versions_list_ck" CHECK (pg_catalog.cardinality("open_versions") = 0 OR (pg_catalog.array_ndims("open_versions") = 1 AND pg_catalog.array_lower("open_versions", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "open_versions") = 0))
);

CREATE TABLE "core"."document_receipts" (
    "project_id" text NOT NULL,
    "document_id" text NOT NULL,
    "version" integer NOT NULL,
    "version_id" text,
    "pages" text NOT NULL,
    "complete" boolean NOT NULL,
    "speaker" text NOT NULL,
    "source" text NOT NULL,
    "host" text,
    "zone" integer,
    CONSTRAINT "document_receipts_pk" PRIMARY KEY ("project_id", "document_id", "version"),
    CONSTRAINT "document_receipts_version_chk" CHECK (version >= 1 AND (version_id IS NULL OR version_id ~ '^[a-f0-9]{32}$') AND (version_id IS NOT NULL OR complete)),
    CONSTRAINT "document_receipts_pages_chk" CHECK (pages ~ '^[1-9][0-9]*(-[1-9][0-9]*)?(,[1-9][0-9]*(-[1-9][0-9]*)?)*$'),
    CONSTRAINT "document_receipts_writing_chk" CHECK (speaker IN ('person','agent') AND source IN ('document','said') AND (host IS NULL OR host ~ '^[a-f0-9]{64}$') AND (zone IS NULL OR zone BETWEEN -720 AND 840))
);

CREATE TABLE "core"."documents" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "document_id" text NOT NULL,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "source_doc" text NOT NULL,
    "received_version" integer NOT NULL,
    "received_ticket" bigint NOT NULL DEFAULT (pg_catalog.nextval('core.receipt_tickets'::pg_catalog.regclass)),
    "admitted_order" integer NOT NULL DEFAULT 1,
    "open_version" text,
    "open_pages" integer NOT NULL DEFAULT 0,
    "session_id" text NOT NULL DEFAULT (pg_catalog.md5(pg_catalog.gen_random_uuid()::pg_catalog.text)),
    "session_known" text[] NOT NULL DEFAULT ('{}'::text[]),
    "version" integer NOT NULL DEFAULT 0,
    "stage" integer NOT NULL DEFAULT 0,
    "version_at" timestamp with time zone,
    "version_ticket" bigint,
    "speaker" text,
    "source" text,
    "host" text,
    "zone" integer,
    "replaces_document" text,
    "replaces_version" integer,
    "replaces_because" text,
    "writer_key" text,
    "administered" boolean NOT NULL DEFAULT false,
    "copied" boolean NOT NULL DEFAULT false,
    "source_fingerprint" text,
    "erasure_mark" bigint[],
    "records_mark" bigint,
    "coverage" jsonb,
    "records_residue" jsonb,
    "space_publication" jsonb,
    "masked_off" text[] NOT NULL DEFAULT ('{}'::text[]),
    "withheld_at" timestamp with time zone,
    "brief" jsonb,
    "brief_ns" text,
    "typed_records" jsonb,
    "brief_residue" jsonb,
    "document_period" daterange,
    "document_period_label" text,
    "issued" date,
    "tags" text[] NOT NULL DEFAULT ('{}'::text[]),
    "erasure_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "piece_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "value_subjects" jsonb,
    "personal_tags" text[] NOT NULL DEFAULT ('{}'::text[]),
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "space_key" text NOT NULL GENERATED ALWAYS AS (pg_catalog.md5(project_id || '/' || cluster_id)) STORED,
    "stated_day" date GENERATED ALWAYS AS (coalesce(issued, CASE WHEN pg_catalog.upper(document_period) = pg_catalog.lower(document_period) + 1 THEN pg_catalog.lower(document_period) END, (pg_catalog.timezone(pg_catalog.make_interval(0, 0, 0, 0, 0, coalesce(zone, 0)), version_at))::pg_catalog.date)) STORED,
    "day_stated" boolean GENERATED ALWAYS AS (CASE WHEN issued IS NOT NULL THEN true WHEN version_at IS NULL THEN NULL ELSE (pg_catalog.upper(document_period) = pg_catalog.lower(document_period) + 1) IS TRUE OR (source = 'said' AND source_doc ~ '^mem_' AND NOT copied) END) STORED,
    "day_attested" boolean GENERATED ALWAYS AS (CASE WHEN issued IS NOT NULL THEN true WHEN version_at IS NULL THEN NULL ELSE source = 'said' AND source_doc ~ '^mem_' AND NOT copied END) STORED,
    CONSTRAINT "documents_pk" PRIMARY KEY ("project_id", "document_id"),
    CONSTRAINT "documents_owner_kind_chk" CHECK (owner_kind IN ('subject','app','app_end_user')),
    CONSTRAINT "documents_owner_id_format_chk" CHECK ((owner_kind <> 'app' OR owner_id ~ '^app_[a-f0-9]{24}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^app_[a-f0-9]{24}/.')),
    CONSTRAINT "documents_document_id_chk" CHECK (document_id ~ '^doc_[a-f0-9]{32}$'),
    CONSTRAINT "documents_source_doc_chk" CHECK (source_doc ~ '^(pdf_[a-f0-9]{16}|mem_[a-f0-9]{32}|itm_[a-f0-9]{32})$'),
    CONSTRAINT "documents_admission_chk" CHECK (admitted_order >= 1 AND open_pages >= 0 AND (open_version IS NULL) = (open_pages = 0) AND (open_version IS NULL OR (open_version ~ '^[a-f0-9]{32}$' AND source_doc ~ '^pdf_'))),
    CONSTRAINT "documents_version_chk" CHECK (received_version >= 1 AND version BETWEEN 0 AND received_version AND stage BETWEEN 0 AND 3 AND (version = 0) = (stage = 0)),
    CONSTRAINT "documents_received_ticket_chk" CHECK (received_ticket >= 1),
    CONSTRAINT "documents_typed_records_chk" CHECK (typed_records IS NULL OR (stage BETWEEN 1 AND 2 AND source_doc ~ '^mem_' AND pg_catalog.jsonb_typeof(typed_records) = 'object')),
    CONSTRAINT "documents_version_at_chk" CHECK ((stage = 0) = (version_at IS NULL) AND (version_at IS NULL) = (version_ticket IS NULL) AND (version_ticket IS NULL OR version_ticket >= 1)),
    CONSTRAINT "documents_provenance_chk" CHECK ((stage = 0) = (speaker IS NULL) AND (stage = 0) = (source IS NULL) AND (speaker IS NULL OR speaker IN ('person','agent')) AND (source IS NULL OR source IN ('document','said')) AND (host IS NULL OR (stage >= 1 AND host ~ '^[a-f0-9]{64}$')) AND (zone IS NULL OR (stage >= 1 AND source = 'said' AND source_doc ~ '^mem_' AND NOT copied)) AND (zone IS NULL OR zone BETWEEN -720 AND 840)),
    CONSTRAINT "documents_replaces_chk" CHECK ((replaces_document IS NULL) = (replaces_version IS NULL) AND (replaces_document IS NULL) = (replaces_because IS NULL) AND (replaces_document IS NULL OR (stage >= 1 AND source_doc ~ '^mem_' AND replaces_document ~ '^doc_[a-f0-9]{32}$' AND replaces_document <> document_id AND replaces_version >= 1 AND replaces_because IN ('changed','wrong')))),
    CONSTRAINT "documents_writer_key_chk" CHECK (writer_key IS NULL OR (stage >= 1 AND owner_kind <> 'subject' AND writer_key ~ '^key_[a-f0-9]{24}$')),
    CONSTRAINT "documents_administered_chk" CHECK (NOT administered OR (stage >= 1 AND owner_kind = 'subject')),
    CONSTRAINT "documents_copied_chk" CHECK (NOT copied OR source_doc ~ '^mem_'),
    CONSTRAINT "documents_session_chk" CHECK (session_id ~ '^[a-f0-9]{32}$' AND pg_catalog.cardinality(session_known) <= 256 AND (CASE WHEN pg_catalog.cardinality(session_known) = 0 THEN true ELSE core.all_distinct(session_known) AND core.all_match(session_known, '^[0-9a-f]+$', '[16,16]'::int4range) END)),
    CONSTRAINT "documents_fingerprint_chk" CHECK ((stage = 0) = (source_fingerprint IS NULL) AND (source_fingerprint IS NULL OR source_fingerprint ~ '^[a-f0-9]{64}$')),
    CONSTRAINT "documents_marks_chk" CHECK ((stage = 0) = (erasure_mark IS NULL) AND (erasure_mark IS NULL OR (pg_catalog.cardinality(erasure_mark) = 3 AND erasure_mark[1] = version AND erasure_mark[2] = stage AND erasure_mark[3] >= 0)) AND (stage = 3) = (records_mark IS NOT NULL) AND (records_mark IS NULL OR records_mark = erasure_mark[3])),
    CONSTRAINT "documents_brief_chk" CHECK ((brief IS NULL OR (stage >= 2 AND CASE WHEN pg_catalog.jsonb_typeof(brief) <> 'object' THEN false ELSE brief - ARRAY['title','kind','summary','parties','defined_terms','sections']::text[] = '{}'::jsonb END)) AND (brief IS NOT NULL OR (document_period IS NULL AND issued IS NULL AND pg_catalog.cardinality(tags) = 0 AND pg_catalog.cardinality(erasure_keys) = 0 AND pg_catalog.cardinality(piece_keys) = 0 AND value_subjects IS NULL AND pg_catalog.cardinality(personal_tags) = 0))),
    CONSTRAINT "documents_period_chk" CHECK ((document_period IS NULL) = (document_period_label IS NULL) AND (document_period IS NULL OR (NOT pg_catalog.isempty(document_period) AND pg_catalog.isfinite(pg_catalog.lower(document_period)) IS NOT FALSE AND pg_catalog.isfinite(pg_catalog.upper(document_period)) IS NOT FALSE)) AND (document_period_label IS NULL OR pg_catalog.char_length(pg_catalog.replace(document_period_label, '[REDACTED]', '_')) BETWEEN 1 AND 200)),
    CONSTRAINT "documents_handles_chk" CHECK ((CASE WHEN pg_catalog.cardinality(tags) = 0 THEN true ELSE core.all_distinct(tags) AND core.all_match(tags, '^\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]$', '[24,31]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(erasure_keys) = 0 THEN true ELSE core.all_distinct(erasure_keys) AND core.all_match(erasure_keys, '^ek1_[a-f0-9]+$', '[68,68]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(piece_keys) = 0 THEN true ELSE core.all_distinct(piece_keys) AND core.all_match(piece_keys, '^ec1_[a-f0-9]+$', '[68,68]'::int4range) END)),
    CONSTRAINT "documents_value_subjects_chk" CHECK ((CASE WHEN value_subjects IS NULL THEN true ELSE core.value_subjects_ok(value_subjects, pg_catalog.array_cat(tags, erasure_keys)) END)),
    CONSTRAINT "documents_personal_tags_chk" CHECK ((CASE WHEN pg_catalog.cardinality(personal_tags) = 0 THEN true ELSE core.all_distinct(personal_tags) AND core.all_match(personal_tags, '^\[(AMOUNT|ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}\]$', '[24,33]'::int4range) END)),
    CONSTRAINT "documents_brief_ns_chk" CHECK ((brief IS NULL) = (brief_ns IS NULL) AND (brief_ns IS NULL OR brief_ns ~ '^[0-9a-f]{16}$')),
    CONSTRAINT "documents_brief_residue_chk" CHECK ((stage >= 2) = (brief_residue IS NOT NULL) AND (CASE WHEN brief_residue IS NULL THEN true WHEN pg_catalog.jsonb_typeof(brief_residue) <> 'object' THEN false WHEN NOT (brief_residue ?& ARRAY['unread', 'dropped', 'tooLong', 'bare', 'cut', 'said']::text[]) OR brief_residue - ARRAY['unread', 'dropped', 'tooLong', 'bare', 'cut', 'said']::text[] <> '{}'::jsonb THEN false WHEN pg_catalog.jsonb_path_exists(brief_residue, 'strict $.* ? (@.type() != "number")') THEN false WHEN pg_catalog.jsonb_path_exists(brief_residue, 'strict $.* ? (@ != @.floor() || @ < 0 || @ > 2147483647)') THEN false WHEN pg_catalog.jsonb_path_exists(brief_residue - 'cut'::text, 'strict $.* ? (@ > 1)') THEN false ELSE (brief_residue ->> 'unread')::int4 + (brief_residue ->> 'dropped')::int4 + (brief_residue ->> 'tooLong')::int4 + (brief_residue ->> 'said')::int4 <= 1 AND (brief IS NULL OR (brief_residue ->> 'unread')::int4 + (brief_residue ->> 'dropped')::int4 + (brief_residue ->> 'tooLong')::int4 + (brief_residue ->> 'said')::int4 = 0) AND (brief IS NOT NULL OR ((brief_residue ->> 'bare')::int4 = 0 AND (brief_residue ->> 'cut')::int4 = 0)) END)),
    CONSTRAINT "documents_coverage_chk" CHECK ((stage = 3) = (coverage IS NOT NULL) AND (CASE WHEN coverage IS NULL THEN true WHEN pg_catalog.jsonb_typeof(coverage) <> 'object' THEN false WHEN pg_catalog.jsonb_path_exists(coverage, 'strict $.keyvalue() ? (!(@.key like_regex "^[1-9][0-9]{0,9}$") || @.value.type() != "object")') THEN false WHEN pg_catalog.jsonb_path_exists(coverage, 'strict $.keyvalue() ? (@.key.double() > 2147483647)') THEN false WHEN pg_catalog.jsonb_path_exists(coverage, 'strict $.*.keyvalue() ? (!(@.key == "lines" || @.key == "numbered" || @.key == "recorded") || @.value.type() != "number")') THEN false WHEN pg_catalog.jsonb_path_exists(coverage, 'strict $.*.* ? (@ != @.floor() || @ < 0 || @ > 2147483647)') THEN false ELSE NOT pg_catalog.jsonb_path_exists(coverage, 'lax $.* ? (!exists(@.lines) || !exists(@.numbered) || !exists(@.recorded) || @.recorded > @.lines || @.numbered > @.lines)') END)),
    CONSTRAINT "documents_records_residue_chk" CHECK ((stage = 3) = (records_residue IS NOT NULL) AND (CASE WHEN records_residue IS NULL THEN true WHEN pg_catalog.jsonb_typeof(records_residue) <> 'object' THEN false WHEN NOT (records_residue ?& ARRAY['sections', 'unread', 'saturated', 'beyondBound', 'refused', 'tooLong', 'dropped', 'typesAtBound', 'typesRefused']::text[]) OR records_residue - ARRAY['sections', 'unread', 'saturated', 'beyondBound', 'refused', 'tooLong', 'dropped', 'typesAtBound', 'typesRefused']::text[] <> '{}'::jsonb THEN false WHEN pg_catalog.jsonb_path_exists(records_residue - 'typesRefused'::text, 'strict $.* ? (@.type() != "number")') THEN false WHEN pg_catalog.jsonb_path_exists(records_residue - 'typesRefused'::text, 'strict $.* ? (@ != @.floor() || @ < 0 || @ > 2147483647)') THEN false WHEN pg_catalog.jsonb_typeof(records_residue -> 'typesRefused') <> 'object' THEN false WHEN pg_catalog.jsonb_path_exists(records_residue -> 'typesRefused', 'strict $.keyvalue() ? (!(@.key like_regex "^(malformed|name_format|name_reserved|standard|description|field_reserved|fields|unit_key|personal_values|period|succession|subject|reference|holds_tag|holds_key|identifier_masked|identifier_clear|description_clear|too_long|incompatible_contract|bound|closed)$") || @.value.type() != "number")') THEN false WHEN pg_catalog.jsonb_path_exists(records_residue -> 'typesRefused', 'strict $.* ? (@ != @.floor() || @ < 1 || @ > 2147483647)') THEN false ELSE (records_residue ->> 'unread')::int4 <= (records_residue ->> 'sections')::int4 AND (records_residue ->> 'saturated')::int4 <= (records_residue ->> 'sections')::int4 - (records_residue ->> 'unread')::int4 AND (records_residue ->> 'typesAtBound')::int4 <= 1 END)),
    CONSTRAINT "documents_tags_hold_chk" CHECK ((CASE WHEN brief IS NULL THEN true ELSE core.tags_hold(tags, ARRAY[brief::text, document_period_label], '\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]') END)),
    CONSTRAINT "documents_tags_list_ck" CHECK (pg_catalog.cardinality("tags") = 0 OR (pg_catalog.array_ndims("tags") = 1 AND pg_catalog.array_lower("tags", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "tags") = 0)),
    CONSTRAINT "documents_erasure_keys_list_ck" CHECK (pg_catalog.cardinality("erasure_keys") = 0 OR (pg_catalog.array_ndims("erasure_keys") = 1 AND pg_catalog.array_lower("erasure_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "erasure_keys") = 0)),
    CONSTRAINT "documents_piece_keys_list_ck" CHECK (pg_catalog.cardinality("piece_keys") = 0 OR (pg_catalog.array_ndims("piece_keys") = 1 AND pg_catalog.array_lower("piece_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "piece_keys") = 0)),
    CONSTRAINT "documents_erasure_mark_list_ck" CHECK (pg_catalog.cardinality("erasure_mark") = 0 OR (pg_catalog.array_ndims("erasure_mark") = 1 AND pg_catalog.array_lower("erasure_mark", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "erasure_mark") = 0)),
    CONSTRAINT "documents_session_known_list_ck" CHECK (pg_catalog.cardinality("session_known") = 0 OR (pg_catalog.array_ndims("session_known") = 1 AND pg_catalog.array_lower("session_known", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "session_known") = 0)),
    CONSTRAINT "documents_masked_off_chk" CHECK (masked_off <@ ARRAY['person','username','organization','country','region','city','site','street','postcode','email','phone','domain','ip_address','dob','personal_date','age','amount','case_number','invoice_number','customer_number','cheque_number','other_reference']::text[] AND core.all_distinct(masked_off) AND (stage >= 1 OR pg_catalog.cardinality(masked_off) = 0)),
    CONSTRAINT "documents_withheld_chk" CHECK (withheld_at IS NULL OR stage >= 1),
    CONSTRAINT "documents_masked_off_list_ck" CHECK (pg_catalog.cardinality("masked_off") = 0 OR (pg_catalog.array_ndims("masked_off") = 1 AND pg_catalog.array_lower("masked_off", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "masked_off") = 0)),
    CONSTRAINT "documents_personal_tags_list_ck" CHECK (pg_catalog.cardinality("personal_tags") = 0 OR (pg_catalog.array_ndims("personal_tags") = 1 AND pg_catalog.array_lower("personal_tags", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "personal_tags") = 0))
);

CREATE TABLE "core"."enclave_wraps" (
    "project_id" text NOT NULL,
    "purpose" smallint NOT NULL,
    "cluster_id" text,
    "scope" text NOT NULL,
    "counter" integer NOT NULL,
    "key_id" text NOT NULL,
    "ciphertext" bytea NOT NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "updated_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    CONSTRAINT "enclave_wraps_pk" PRIMARY KEY ("project_id", "scope", "counter", "key_id"),
    CONSTRAINT "enclave_wraps_purpose_chk" CHECK (purpose IN (1, 2, 4)),
    CONSTRAINT "enclave_wraps_kind_chk" CHECK ((purpose <> 1 OR cluster_id IS NULL) AND (purpose <> 2 OR cluster_id IS NOT NULL)),
    CONSTRAINT "enclave_wraps_scope_chk" CHECK (scope = coalesce(cluster_id, '')),
    CONSTRAINT "enclave_wraps_counter_chk" CHECK (counter BETWEEN 0 AND 2147483647),
    CONSTRAINT "enclave_wraps_key_id_format_chk" CHECK (key_id ~ '^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$'),
    CONSTRAINT "enclave_wraps_ciphertext_len_chk" CHECK (pg_catalog.octet_length(ciphertext) = 60)
);

CREATE TABLE "core"."end_users" (
    "end_user_id" text NOT NULL,
    "project_id" text NOT NULL,
    "app_id" text NOT NULL,
    "idempotency_key_digest" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "deleted_at" timestamp with time zone,
    "purge_attempts" integer NOT NULL DEFAULT 0,
    "purge_failure" text,
    "purge_available_at" timestamp with time zone,
    "purge_owed" boolean NOT NULL DEFAULT false,
    CONSTRAINT "end_users_pk" PRIMARY KEY ("end_user_id"),
    CONSTRAINT "end_users_end_user_id_format_chk" CHECK (end_user_id ~ '^eu_[a-f0-9]{24}$'),
    CONSTRAINT "end_users_operation_chk" CHECK (idempotency_key_digest ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "end_users_deleted_chk" CHECK (deleted_at IS NULL OR deleted_at >= created_at),
    CONSTRAINT "end_users_purge_chk" CHECK (purge_attempts >= 0 AND (purge_attempts = 0) = (purge_failure IS NULL) AND (purge_failure IS NULL) = (purge_available_at IS NULL) AND (purge_attempts = 0 OR deleted_at IS NOT NULL) AND (purge_failure IS NULL OR purge_failure IN ('statement_bound','lock_held','statement','masker_unavailable','masker_refused')))
);

CREATE TABLE "core"."entity_canonicals" (
    "project_id" text NOT NULL,
    "entity_id" text NOT NULL,
    "sealed" bytea,
    "checked" bigint NOT NULL,
    CONSTRAINT "entity_canonicals_pk" PRIMARY KEY ("project_id", "entity_id"),
    CONSTRAINT "entity_canonicals_sealed_chk" CHECK (sealed IS NULL OR pg_catalog.octet_length(sealed) = 2077),
    CONSTRAINT "entity_canonicals_checked_chk" CHECK (checked >= 0)
);

CREATE TABLE "core"."entity_identity" (
    "project_id" text NOT NULL,
    "entity_id" text NOT NULL,
    "entity_class" text NOT NULL,
    "entity_type" text NOT NULL,
    "commitment" text NOT NULL,
    "type_version" integer NOT NULL DEFAULT 1,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "word_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "parts_only" boolean NOT NULL DEFAULT false,
    CONSTRAINT "entity_identity_pk" PRIMARY KEY ("project_id", "entity_id"),
    CONSTRAINT "entity_identity_id_format_chk" CHECK (entity_id ~ '^[0-9a-f]{16}$'),
    CONSTRAINT "entity_identity_class_chk" CHECK (entity_class IN ('name','email','phone','identifier','domain')),
    CONSTRAINT "entity_identity_type_chk" CHECK (entity_type IN ('PERSON','ORGANIZATION','LOCATION','EMAIL','PHONE','IDENTIFIER','DOMAIN')),
    CONSTRAINT "entity_identity_class_type_chk" CHECK ((entity_class = 'name') = (entity_type IN ('PERSON','ORGANIZATION','LOCATION')) AND (entity_class <> 'email' OR entity_type = 'EMAIL') AND (entity_class <> 'phone' OR entity_type = 'PHONE') AND (entity_class <> 'identifier' OR entity_type = 'IDENTIFIER') AND (entity_class <> 'domain' OR entity_type = 'DOMAIN')),
    CONSTRAINT "entity_identity_commitment_chk" CHECK (commitment ~ '^[0-9a-f]{64}$' AND pg_catalog.left(commitment, 16) = entity_id),
    CONSTRAINT "entity_identity_type_version_chk" CHECK (type_version >= 1),
    CONSTRAINT "entity_identity_parts_only_chk" CHECK (NOT parts_only OR entity_class = 'name'),
    CONSTRAINT "entity_identity_word_keys_chk" CHECK (pg_catalog.cardinality(word_keys) <= 8 AND (pg_catalog.cardinality(word_keys) = 0 OR entity_class = 'name') AND (CASE WHEN pg_catalog.cardinality(word_keys) = 0 THEN true ELSE core.all_distinct(word_keys) AND core.all_match(word_keys, '^mw1_[a-f0-9]+$', '[68,68]'::int4range) END)),
    CONSTRAINT "entity_identity_word_keys_list_ck" CHECK (pg_catalog.cardinality("word_keys") = 0 OR (pg_catalog.array_ndims("word_keys") = 1 AND pg_catalog.array_lower("word_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "word_keys") = 0))
);

CREATE TABLE "core"."entity_values" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "entity_id" text NOT NULL,
    "ciphertext" bytea NOT NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    CONSTRAINT "entity_values_pk" PRIMARY KEY ("project_id", "cluster_id", "entity_id"),
    CONSTRAINT "entity_values_ciphertext_chk" CHECK (pg_catalog.octet_length(ciphertext) = 1059)
);

CREATE TABLE "core"."erasure_marks" (
    "project_id" text NOT NULL,
    "mark" bigint NOT NULL,
    CONSTRAINT "erasure_marks_pk" PRIMARY KEY ("project_id"),
    CONSTRAINT "erasure_marks_mark_chk" CHECK (mark >= 0)
);

CREATE TABLE "core"."exit_switches" (
    "project_id" text NOT NULL,
    "family" text NOT NULL,
    "clear_policy" text NOT NULL,
    "release_policy" text NOT NULL DEFAULT 'forbidden',
    CONSTRAINT "exit_switches_pk" PRIMARY KEY ("project_id", "family"),
    CONSTRAINT "exit_switches_family_chk" CHECK (family IN ('PERSON','ORGANIZATION','LOCATION','EMAIL','PHONE','IDENTIFIER','DOMAIN','AMOUNT','ADDRESS','DOB','CARD')),
    CONSTRAINT "exit_switches_clear_policy_chk" CHECK (clear_policy IN ('on_request','forbidden')),
    CONSTRAINT "exit_switches_release_policy_chk" CHECK (release_policy IN ('on_request','forbidden')),
    CONSTRAINT "exit_switches_release_family_chk" CHECK (release_policy = 'forbidden' OR family IN ('PERSON','ORGANIZATION','LOCATION'))
);

CREATE TABLE "core"."family_tier3_dictionaries" (
    "project_id" text NOT NULL,
    "ns" text NOT NULL,
    "piece" smallint NOT NULL,
    "piece_count" smallint NOT NULL,
    "cluster_id" text NOT NULL,
    "memory_id" text NOT NULL,
    "ciphertext" bytea NOT NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    CONSTRAINT "family_tier3_dictionaries_pk" PRIMARY KEY ("project_id", "ns", "piece"),
    CONSTRAINT "family_tier3_dictionaries_piece_chk" CHECK (piece BETWEEN 1 AND piece_count AND piece_count <= 151),
    CONSTRAINT "family_tier3_dictionaries_memory_id_chk" CHECK (memory_id ~ '^[a-f0-9]{32}$'),
    CONSTRAINT "family_tier3_dictionaries_ciphertext_chk" CHECK (pg_catalog.octet_length(ciphertext) > 33 AND pg_catalog.octet_length(ciphertext) <= 18000)
);

CREATE TABLE "core"."identity_generations" (
    "project_id" text NOT NULL,
    "generation" bigint NOT NULL,
    "published_at" timestamp with time zone NOT NULL,
    "erasure_mark" bigint NOT NULL,
    "inputs_fingerprint" text,
    "runtime" text,
    "state" bytea,
    CONSTRAINT "identity_generations_pk" PRIMARY KEY ("project_id", "generation"),
    CONSTRAINT "identity_generations_generation_chk" CHECK (generation >= 1),
    CONSTRAINT "identity_generations_erasure_mark_chk" CHECK (erasure_mark >= 0),
    CONSTRAINT "identity_generations_digests_chk" CHECK ((inputs_fingerprint IS NULL OR inputs_fingerprint ~ '^[0-9a-f]{64}$') AND (runtime IS NULL OR runtime ~ '^[0-9a-f]{64}$')),
    CONSTRAINT "identity_generations_state_chk" CHECK (state IS NULL OR ((pg_catalog.octet_length(state) - 29) >= 64 AND CASE WHEN (pg_catalog.octet_length(state) - 29) <= 65536 THEN ((pg_catalog.octet_length(state) - 29) & ((pg_catalog.octet_length(state) - 29) - 1)) = 0 ELSE (pg_catalog.octet_length(state) - 29) % 65536 = 0 END))
);

CREATE TABLE "core"."identity_judgments" (
    "project_id" text NOT NULL,
    "key" text NOT NULL,
    "sealed" bytea NOT NULL,
    CONSTRAINT "identity_judgments_pk" PRIMARY KEY ("project_id", "key"),
    CONSTRAINT "identity_judgments_key_chk" CHECK (key ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "identity_judgments_sealed_chk" CHECK ((pg_catalog.octet_length(sealed) - 29) >= 64 AND CASE WHEN (pg_catalog.octet_length(sealed) - 29) <= 65536 THEN ((pg_catalog.octet_length(sealed) - 29) & ((pg_catalog.octet_length(sealed) - 29) - 1)) = 0 ELSE (pg_catalog.octet_length(sealed) - 29) % 65536 = 0 END)
);

CREATE TABLE "core"."identity_keys" (
    "project_id" text NOT NULL,
    "key" text NOT NULL,
    "sealed" bytea NOT NULL,
    CONSTRAINT "identity_keys_pk" PRIMARY KEY ("project_id", "key"),
    CONSTRAINT "identity_keys_key_chk" CHECK (key ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "identity_keys_sealed_chk" CHECK ((pg_catalog.octet_length(sealed) - 29) >= 64 AND CASE WHEN (pg_catalog.octet_length(sealed) - 29) <= 65536 THEN ((pg_catalog.octet_length(sealed) - 29) & ((pg_catalog.octet_length(sealed) - 29) - 1)) = 0 ELSE (pg_catalog.octet_length(sealed) - 29) % 65536 = 0 END)
);

CREATE TABLE "core"."identity_links" (
    "project_id" text NOT NULL,
    "entity_id" text NOT NULL,
    "other_id" text NOT NULL,
    "class_type" text,
    "linked_by" text NOT NULL,
    "linked_at" timestamp with time zone NOT NULL,
    "input_version" bigint NOT NULL,
    CONSTRAINT "identity_links_pk" PRIMARY KEY ("project_id", "entity_id", "other_id"),
    CONSTRAINT "identity_links_pair_chk" CHECK (entity_id < other_id),
    CONSTRAINT "identity_links_class_type_chk" CHECK (class_type IS NULL OR class_type IN ('PERSON','ORGANIZATION','LOCATION','EMAIL','PHONE','IDENTIFIER','DOMAIN')),
    CONSTRAINT "identity_links_linked_by_chk" CHECK (linked_by ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "identity_links_input_version_chk" CHECK (input_version >= 1)
);

CREATE TABLE "core"."identity_names" (
    "project_id" text NOT NULL,
    "generation" bigint NOT NULL,
    "key" text NOT NULL,
    "entity_id" text NOT NULL,
    CONSTRAINT "identity_names_pk" PRIMARY KEY ("project_id", "generation", "key"),
    CONSTRAINT "identity_names_key_chk" CHECK (key ~ '^nk1_[0-9a-f]{64}$')
);

CREATE TABLE "core"."identity_operations" (
    "project_id" text NOT NULL,
    "said_by" text NOT NULL,
    "idempotency_key_digest" text NOT NULL,
    "request_fingerprint" text NOT NULL,
    "outcome" jsonb NOT NULL,
    "recorded_at" timestamp with time zone NOT NULL,
    CONSTRAINT "identity_operations_pk" PRIMARY KEY ("project_id", "said_by", "idempotency_key_digest"),
    CONSTRAINT "identity_operations_said_by_chk" CHECK (said_by ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "identity_operations_digests_chk" CHECK (idempotency_key_digest ~ '^[0-9a-f]{64}$' AND request_fingerprint ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "identity_operations_outcome_chk" CHECK (pg_catalog.jsonb_typeof(outcome) = 'object')
);

CREATE TABLE "core"."identity_proposals" (
    "project_id" text NOT NULL,
    "key" text NOT NULL,
    "sealed" bytea NOT NULL,
    CONSTRAINT "identity_proposals_pk" PRIMARY KEY ("project_id", "key"),
    CONSTRAINT "identity_proposals_key_chk" CHECK (key ~ '^[0-9a-f]{64}$'),
    CONSTRAINT "identity_proposals_sealed_chk" CHECK ((pg_catalog.octet_length(sealed) - 29) >= 64 AND CASE WHEN (pg_catalog.octet_length(sealed) - 29) <= 65536 THEN ((pg_catalog.octet_length(sealed) - 29) & ((pg_catalog.octet_length(sealed) - 29) - 1)) = 0 ELSE (pg_catalog.octet_length(sealed) - 29) % 65536 = 0 END)
);

CREATE TABLE "core"."identity_roots" (
    "project_id" text NOT NULL,
    "generation" bigint NOT NULL,
    "entity_id" text NOT NULL,
    "root_id" text NOT NULL,
    CONSTRAINT "identity_roots_pk" PRIMARY KEY ("project_id", "generation", "entity_id"),
    CONSTRAINT "identity_roots_not_its_own_chk" CHECK (entity_id <> root_id)
);

CREATE TABLE "core"."identity_steps" (
    "project_id" text NOT NULL,
    "requested" bigint NOT NULL DEFAULT 1,
    "served" bigint NOT NULL DEFAULT 0,
    "available_at" timestamp with time zone NOT NULL,
    "attempts" integer NOT NULL DEFAULT 0,
    "last_failure" text,
    "lease_id" uuid,
    "lease_expires_at" timestamp with time zone,
    "reading_ticket" bigint,
    "reading_documents" text,
    "deletion_ask" bigint,
    "deletions" bigint NOT NULL DEFAULT 0,
    "kept_checked" bigint DEFAULT 0,
    "kept_attempts" integer NOT NULL DEFAULT 0,
    "kept_available_at" timestamp with time zone,
    "kept_owed" boolean NOT NULL GENERATED ALWAYS AS (coalesce(kept_checked < deletions, false)) STORED,
    "retire_due_at" timestamp with time zone,
    "retire_attempts" integer NOT NULL DEFAULT 0,
    "retire_available_at" timestamp with time zone,
    CONSTRAINT "identity_steps_pk" PRIMARY KEY ("project_id"),
    CONSTRAINT "identity_steps_counts_chk" CHECK (served >= 0 AND requested >= served),
    CONSTRAINT "identity_steps_attempts_chk" CHECK (attempts >= 0),
    CONSTRAINT "identity_steps_deletion_chk" CHECK (deletion_ask IS NULL OR deletion_ask BETWEEN 1 AND requested),
    CONSTRAINT "identity_steps_deletions_chk" CHECK (deletions >= 0),
    CONSTRAINT "identity_steps_kept_chk" CHECK ((kept_checked IS NULL OR kept_checked >= 0) AND kept_attempts >= 0),
    CONSTRAINT "identity_steps_retiring_chk" CHECK (retire_attempts >= 0),
    CONSTRAINT "identity_steps_failure_chk" CHECK (last_failure IS NULL OR last_failure IN ('statement','masker_unavailable','masker_refused','judge_unavailable','too_large','lease_lost','unknown')),
    CONSTRAINT "identity_steps_lease_chk" CHECK ((lease_id IS NULL) = (lease_expires_at IS NULL)),
    CONSTRAINT "identity_steps_reading_chk" CHECK ((reading_ticket IS NULL) = (reading_documents IS NULL) AND (reading_documents IS NULL OR reading_documents ~ '^[0-9a-f]{64}$'))
);

CREATE TABLE "core"."identity_vetoes" (
    "project_id" text NOT NULL,
    "entity_id" text NOT NULL,
    "other_id" text NOT NULL,
    "vetoed_by" text NOT NULL,
    "vetoed_at" timestamp with time zone NOT NULL,
    "input_version" bigint NOT NULL,
    "unmerge" boolean NOT NULL DEFAULT false,
    CONSTRAINT "identity_vetoes_pk" PRIMARY KEY ("project_id", "entity_id", "other_id"),
    CONSTRAINT "identity_vetoes_pair_chk" CHECK (entity_id < other_id),
    CONSTRAINT "identity_vetoes_vetoed_by_chk" CHECK (vetoed_by ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "identity_vetoes_input_version_chk" CHECK (input_version >= 1)
);

CREATE TABLE "core"."ingest_jobs" (
    "job_id" text NOT NULL,
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "memory_id" text NOT NULL,
    "actor_kind" text NOT NULL,
    "actor_id" text NOT NULL,
    "key_id" text,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "idempotency_key_digest" text NOT NULL,
    "request_fingerprint" text NOT NULL,
    "project_incarnation_id" uuid NOT NULL,
    "request" jsonb,
    "type_map" jsonb,
    "tier3_ns" text,
    "sealed" jsonb,
    "version_order" integer,
    "receipt_ticket" bigint,
    "state" text NOT NULL,
    "attempts" integer NOT NULL DEFAULT 0,
    "deferrals" integer NOT NULL DEFAULT 0,
    "busy_deferrals" integer NOT NULL DEFAULT 0,
    "available_at" timestamp with time zone NOT NULL,
    "waiting_since" timestamp with time zone,
    "lease_id" uuid,
    "lease_expires_at" timestamp with time zone,
    "enqueued_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "finished_at" timestamp with time zone,
    "outcome" jsonb,
    "kind" text NOT NULL DEFAULT 'page',
    "document_id" text,
    "document_version" integer,
    "stage" integer,
    "erasure_mark" bigint,
    "registry_generation" bigint,
    "page_number" integer,
    "speaker" text,
    "source" text,
    "host" text,
    "replaces_document" text,
    "replaces_version" integer,
    "replaces_because" text,
    "administered" boolean NOT NULL DEFAULT false,
    CONSTRAINT "ingest_jobs_pk" PRIMARY KEY ("job_id"),
    CONSTRAINT "ingest_jobs_job_id_format_chk" CHECK (job_id ~ '^job_[a-f0-9]{32}$'),
    CONSTRAINT "ingest_jobs_memory_id_format_chk" CHECK (memory_id ~ '^[a-f0-9]{32}$'),
    CONSTRAINT "ingest_jobs_actor_kind_chk" CHECK (actor_kind IN ('subject','api_key')),
    CONSTRAINT "ingest_jobs_actor_chk" CHECK ((actor_kind = 'api_key') = (key_id IS NOT NULL) AND (actor_kind <> 'subject' OR (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' AND owner_kind = 'subject' AND owner_id = actor_id)) AND (actor_kind <> 'api_key' OR (owner_kind IN ('app','app_end_user') AND actor_id ~ '^key_[a-f0-9]{24}$' AND key_id ~ '^key_[a-f0-9]{24}$'))),
    CONSTRAINT "ingest_jobs_owner_kind_chk" CHECK (owner_kind IN ('subject','app','app_end_user')),
    CONSTRAINT "ingest_jobs_owner_id_format_chk" CHECK ((owner_kind <> 'app' OR owner_id ~ '^app_[a-f0-9]{24}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^app_[a-f0-9]{24}/.')),
    CONSTRAINT "ingest_jobs_idempotency_key_digest_chk" CHECK (idempotency_key_digest ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "ingest_jobs_request_fingerprint_chk" CHECK (request_fingerprint ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "ingest_jobs_state_chk" CHECK (state IN ('queued','running','held','succeeded','refused','failed','abandoned')),
    CONSTRAINT "ingest_jobs_attempts_chk" CHECK (attempts BETWEEN 0 AND 3 AND (state IN ('queued','held') OR attempts >= 1 OR (kind = 'page' AND document_id IS NOT NULL)) AND (state <> 'held' OR attempts = 0)),
    CONSTRAINT "ingest_jobs_deferrals_chk" CHECK (deferrals >= 0 AND busy_deferrals BETWEEN 0 AND deferrals),
    CONSTRAINT "ingest_jobs_lease_chk" CHECK ((state = 'running') = (lease_id IS NOT NULL) AND (lease_id IS NULL) = (lease_expires_at IS NULL)),
    CONSTRAINT "ingest_jobs_request_chk" CHECK ((kind <> 'page' OR (state IN ('queued','running','held')) = (request IS NOT NULL)) AND (request IS NULL OR pg_catalog.jsonb_typeof(request) = 'object')),
    CONSTRAINT "ingest_jobs_sealed_chk" CHECK ((kind <> 'page' OR (state IN ('queued','running','held')) = (type_map IS NOT NULL)) AND (type_map IS NULL) = (sealed IS NULL) AND (sealed IS NULL) = (tier3_ns IS NULL) AND (tier3_ns IS NULL OR tier3_ns ~ '^[0-9a-f]{16}$') AND (type_map IS NULL OR (pg_catalog.jsonb_typeof(type_map) = 'object' AND pg_catalog.jsonb_typeof(sealed) = 'object'))),
    CONSTRAINT "ingest_jobs_kind_chk" CHECK (kind IN ('page','stage')),
    CONSTRAINT "ingest_jobs_stage_chk" CHECK ((kind <> 'stage' OR (document_id IS NOT NULL AND document_version IS NOT NULL AND stage IS NOT NULL AND erasure_mark IS NULL AND page_number IS NULL AND request IS NULL AND type_map IS NULL AND state <> 'held')) AND (kind <> 'page' OR ((document_id IS NULL) = (document_version IS NULL) AND (document_id IS NULL) = (page_number IS NULL) AND (document_id IS NULL) = (erasure_mark IS NULL) AND stage IS NULL)) AND (document_id IS NULL OR document_id ~ '^doc_[a-f0-9]{32}$') AND (document_version IS NULL OR document_version >= 1 OR (kind = 'page' AND document_version = 0 AND version_order = 0 AND state = 'succeeded')) AND (stage IS NULL OR stage BETWEEN 1 AND 3) AND (erasure_mark IS NULL OR erasure_mark >= 0) AND (page_number IS NULL OR page_number >= 1)),
    CONSTRAINT "ingest_jobs_version_order_chk" CHECK (version_order IS NULL OR version_order >= 0),
    CONSTRAINT "ingest_jobs_writing_chk" CHECK ((speaker IS NULL OR speaker IN ('person','agent')) AND (source IS NULL OR source IN ('document','said'))
        AND (host IS NULL OR host ~ '^[a-f0-9]{64}$') AND (kind <> 'stage' OR (speaker IS NULL AND source IS NULL AND host IS NULL))),
    CONSTRAINT "ingest_jobs_replaces_chk" CHECK ((replaces_document IS NULL) = (replaces_version IS NULL) AND (replaces_document IS NULL OR replaces_because IS NOT NULL) AND (replaces_because IS NULL OR (kind = 'page' AND replaces_because IN ('changed','wrong'))) AND (replaces_document IS NULL OR (replaces_document ~ '^doc_[a-f0-9]{32}$' AND replaces_document IS DISTINCT FROM document_id AND replaces_version >= 1))),
    CONSTRAINT "ingest_jobs_administered_chk" CHECK (NOT administered OR (kind = 'page' AND owner_kind = 'subject')),
    CONSTRAINT "ingest_jobs_registry_generation_chk" CHECK ((kind <> 'stage' OR registry_generation IS NULL) AND (registry_generation IS NULL OR registry_generation >= 0)),
    CONSTRAINT "ingest_jobs_receipt_ticket_chk" CHECK ((kind <> 'page' OR (document_id IS NULL) = (receipt_ticket IS NULL)) AND (kind <> 'stage' OR (stage = 1) = (receipt_ticket IS NOT NULL)) AND (receipt_ticket IS NULL OR receipt_ticket >= 1)),
    CONSTRAINT "ingest_jobs_finished_chk" CHECK ((state IN ('succeeded','refused','failed','abandoned')) = (finished_at IS NOT NULL) AND (finished_at IS NULL) = (outcome IS NULL) AND (outcome IS NULL OR pg_catalog.jsonb_typeof(outcome) = 'object'))
);

CREATE TABLE "core"."logout_clock" (
    "clock_id" boolean NOT NULL,
    "value" bigint NOT NULL,
    CONSTRAINT "logout_clock_pk" PRIMARY KEY ("clock_id"),
    CONSTRAINT "logout_clock_one_row_chk" CHECK (clock_id),
    CONSTRAINT "logout_clock_value_chk" CHECK (value > 0)
);

CREATE TABLE "core"."logout_epochs" (
    "subject" text NOT NULL,
    "epoch" bigint NOT NULL,
    CONSTRAINT "logout_epochs_pk" PRIMARY KEY ("subject"),
    CONSTRAINT "logout_epochs_subject_chk" CHECK (subject ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "logout_epochs_epoch_chk" CHECK (epoch >= 0)
);

CREATE TABLE "core"."memories" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "memory_id" text NOT NULL,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "memory_type" text,
    "content" text,
    "entity_anchors" text[],
    "space_publication" jsonb,
    "source" text,
    "tier3_ns" text NOT NULL,
    "extracted_fields" jsonb NOT NULL DEFAULT ('{}'::jsonb),
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "deleted_at" timestamp with time zone,
    "deleted_by" text,
    "expire_at" timestamp with time zone,
    "deletion_claim" text,
    "withheld_at" timestamp with time zone,
    "space_key" text NOT NULL GENERATED ALWAYS AS (pg_catalog.md5(project_id || '/' || cluster_id)) STORED,
    "type_version" integer,
    "type_id" text,
    "document_id" text,
    "document_version" integer,
    "source_fingerprint" text,
    "passage_ordinal" integer,
    "evidence" text,
    "evidence_span" int4range,
    "event_period" daterange,
    "event_period_label" text,
    "unit_key" jsonb,
    "value_subjects" jsonb,
    "tags" text[] NOT NULL DEFAULT ('{}'::text[]),
    "erasure_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "piece_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "erasure_mark" bigint,
    "asserts" text NOT NULL DEFAULT 'states',
    "record_mac" text,
    "mark_fields" jsonb,
    CONSTRAINT "memories_pk" PRIMARY KEY ("project_id", "cluster_id", "memory_id"),
    CONSTRAINT "memories_document_chk" CHECK (pg_catalog.num_nulls(document_id, document_version, source_fingerprint, passage_ordinal, erasure_mark) IN (0, 5) AND (document_id IS NULL OR (document_id ~ '^doc_[a-f0-9]{32}$' AND document_version >= 1 AND source_fingerprint ~ '^[a-f0-9]{64}$' AND passage_ordinal >= 1 AND erasure_mark >= 0 AND type_version IS NOT NULL))),
    CONSTRAINT "memories_evidence_chk" CHECK ((evidence IS NULL OR (passage_ordinal IS NOT NULL AND pg_catalog.char_length(pg_catalog.replace(evidence, '[REDACTED]', '_')) BETWEEN 1 AND 2000)) AND (evidence_span IS NULL OR (evidence IS NOT NULL AND NOT pg_catalog.isempty(evidence_span) AND NOT pg_catalog.lower_inf(evidence_span) AND NOT pg_catalog.upper_inf(evidence_span) AND pg_catalog.lower(evidence_span) >= 0 AND pg_catalog.upper(evidence_span) - pg_catalog.lower(evidence_span) = pg_catalog.char_length(evidence)))),
    CONSTRAINT "memories_event_period_chk" CHECK ((event_period IS NULL) = (event_period_label IS NULL) AND (event_period IS NULL OR (NOT pg_catalog.isempty(event_period) AND pg_catalog.isfinite(pg_catalog.lower(event_period)) IS NOT FALSE AND pg_catalog.isfinite(pg_catalog.upper(event_period)) IS NOT FALSE)) AND (event_period_label IS NULL OR pg_catalog.char_length(pg_catalog.replace(event_period_label, '[REDACTED]', '_')) BETWEEN 1 AND 200)),
    CONSTRAINT "memories_record_mac_chk" CHECK (record_mac IS NULL OR (type_version IS NOT NULL AND record_mac ~ '^(0|[1-9][0-9]{0,2}):([A-Za-z0-9_-]{43})?$')),
    CONSTRAINT "memories_type_version_chk" CHECK ((type_version IS NULL OR type_version >= 1) AND (type_version IS NULL OR document_id IS NOT NULL) AND (type_id IS NULL OR (type_version IS NOT NULL AND type_id ~ '^typ_[a-f0-9]{24}$'))),
    CONSTRAINT "memories_source_chk" CHECK (source IS NULL OR source IN ('document','said')),
    CONSTRAINT "memories_mark_chk" CHECK (asserts IN ('states','changes','ends','corrects','proposes') AND (asserts IN ('ends', 'corrects')) = (mark_fields IS NOT NULL) AND (mark_fields IS NULL OR CASE WHEN pg_catalog.jsonb_typeof(mark_fields) <> 'object' THEN false ELSE NOT pg_catalog.jsonb_path_exists(mark_fields, 'strict $.keyvalue() ? (!(@.key like_regex "^[a-z][a-z0-9_]{0,62}$") || (@.value.type() != "string" && @.value.type() != "null"))') END)),
    CONSTRAINT "memories_unit_key_chk" CHECK (unit_key IS NULL OR (type_version IS NOT NULL AND CASE WHEN pg_catalog.jsonb_typeof(unit_key) <> 'array' THEN false WHEN pg_catalog.jsonb_array_length(unit_key) <> 3 THEN false WHEN pg_catalog.jsonb_typeof(unit_key -> 0) <> 'string' OR pg_catalog.jsonb_typeof(unit_key -> 1) <> 'array' OR pg_catalog.jsonb_typeof(unit_key -> 2) <> 'object' THEN false ELSE (unit_key ->> 0) IS NOT DISTINCT FROM memory_type AND (unit_key -> 1) <@ pg_catalog.to_jsonb(pg_catalog.array_cat(tags, erasure_keys)) AND core.ascending_set(unit_key -> 1) AND pg_catalog.jsonb_array_length(pg_catalog.jsonb_path_query_array(unit_key -> 2, 'strict $.keyvalue()')) <= 64 AND NOT pg_catalog.jsonb_path_exists(unit_key -> 2, 'strict $.keyvalue() ? (!(@.key like_regex "^[a-z][a-z0-9_]{0,62}$"))') AND pg_catalog.octet_length(pg_catalog.replace((unit_key -> 1)::text || pg_catalog.jsonb_path_query_array(unit_key -> 2, 'strict $.*')::text, '[REDACTED]', '_')) <= 2048 END)),
    CONSTRAINT "memories_handles_chk" CHECK ((CASE WHEN pg_catalog.cardinality(tags) = 0 THEN true ELSE core.all_distinct(tags) AND core.all_match(tags, '^\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]$', '[24,31]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(erasure_keys) = 0 THEN true ELSE core.all_distinct(erasure_keys) AND core.all_match(erasure_keys, '^ek1_[a-f0-9]+$', '[68,68]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(piece_keys) = 0 THEN true ELSE core.all_distinct(piece_keys) AND core.all_match(piece_keys, '^ec1_[a-f0-9]+$', '[68,68]'::int4range) END)),
    CONSTRAINT "memories_value_subjects_chk" CHECK ((CASE WHEN value_subjects IS NULL THEN true ELSE core.value_subjects_ok(value_subjects, pg_catalog.array_cat(tags, erasure_keys)) END)),
    CONSTRAINT "memories_tags_hold_chk" CHECK ((CASE WHEN document_id IS NULL THEN true ELSE core.tags_hold(tags, ARRAY[content, evidence, event_period_label, extracted_fields::text, unit_key::text, mark_fields::text], '\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]') END)),
    CONSTRAINT "memories_memory_id_hex32" CHECK (memory_id ~ '^[a-f0-9]{32}$'),
    CONSTRAINT "memories_owner_kind_chk" CHECK (owner_kind IN ('subject','app','app_end_user')),
    CONSTRAINT "memories_owner_id_format_chk" CHECK ((owner_kind <> 'app' OR owner_id ~ '^app_[a-f0-9]{24}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^app_[a-f0-9]{24}/.')),
    CONSTRAINT "memories_live_row_identified" CHECK (deleted_at IS NOT NULL OR (created_at IS NOT NULL AND memory_type IS NOT NULL)),
    CONSTRAINT "memories_claim_requires_tombstone" CHECK (deletion_claim IS NULL OR deleted_at IS NOT NULL),
    CONSTRAINT "memories_expire_requires_tombstone" CHECK (expire_at IS NULL OR deleted_at IS NOT NULL),
    CONSTRAINT "memories_entity_anchors_list_ck" CHECK (pg_catalog.cardinality("entity_anchors") = 0 OR (pg_catalog.array_ndims("entity_anchors") = 1 AND pg_catalog.array_lower("entity_anchors", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "entity_anchors") = 0)),
    CONSTRAINT "memories_tags_list_ck" CHECK (pg_catalog.cardinality("tags") = 0 OR (pg_catalog.array_ndims("tags") = 1 AND pg_catalog.array_lower("tags", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "tags") = 0)),
    CONSTRAINT "memories_erasure_keys_list_ck" CHECK (pg_catalog.cardinality("erasure_keys") = 0 OR (pg_catalog.array_ndims("erasure_keys") = 1 AND pg_catalog.array_lower("erasure_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "erasure_keys") = 0)),
    CONSTRAINT "memories_piece_keys_list_ck" CHECK (pg_catalog.cardinality("piece_keys") = 0 OR (pg_catalog.array_ndims("piece_keys") = 1 AND pg_catalog.array_lower("piece_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "piece_keys") = 0))
);

CREATE TABLE "core"."memory_ids" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "memory_id" text NOT NULL,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "slot_kind" text NOT NULL,
    "admitted_order" integer NOT NULL,
    "request_digest" text,
    "conversation_id" text,
    "turn_message" text,
    "published_from" text,
    "published_by_kind" text,
    "published_by_id" text,
    CONSTRAINT "memory_ids_pk" PRIMARY KEY ("project_id", "cluster_id", "memory_id"),
    CONSTRAINT "memory_ids_owner_kind_chk" CHECK (owner_kind IN ('subject','app','app_end_user')),
    CONSTRAINT "memory_ids_owner_id_format_chk" CHECK ((owner_kind <> 'app' OR owner_id ~ '^app_[a-f0-9]{24}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^app_[a-f0-9]{24}/.')),
    CONSTRAINT "memory_ids_memory_id_chk" CHECK (memory_id ~ '^[a-f0-9]{32}$'),
    CONSTRAINT "memory_ids_order_chk" CHECK (slot_kind IN ('memory','page','item') AND admitted_order >= 1 AND (slot_kind = 'memory' OR admitted_order = 1)),
    CONSTRAINT "memory_ids_request_chk" CHECK (request_digest IS NULL OR request_digest ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "memory_ids_fact_chk" CHECK ((conversation_id IS NULL) = (turn_message IS NULL) AND (conversation_id IS NULL OR (conversation_id ~ '^conv_[a-f0-9]{24}$'
        AND turn_message ~ '^[0-7][a-f0-9]{31}$' AND memory_id ~ '^[89a-f]' AND slot_kind = 'memory'))),
    CONSTRAINT "memory_ids_published_chk" CHECK ((published_from IS NULL) = (published_by_kind IS NULL) AND (published_from IS NULL) = (published_by_id IS NULL)
        AND (published_from IS NULL OR (conversation_id IS NOT NULL AND published_from ~ '^[89a-f][0-9a-f]{31}$' AND published_from <> memory_id))),
    CONSTRAINT "memory_ids_published_by_kind_chk" CHECK (published_by_kind IN ('subject','api_key')),
    CONSTRAINT "memory_ids_published_by_chk" CHECK (published_by_kind IS NULL OR (published_by_kind <> 'subject' OR published_by_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]') AND (published_by_kind <> 'api_key' OR published_by_id ~ '^key_[a-f0-9]{24}$'))
);

CREATE TABLE "core"."oauth_authorizations" (
    "authorization_id" uuid NOT NULL DEFAULT (pg_catalog.gen_random_uuid()),
    "state_hash" text NOT NULL,
    "client_id" text NOT NULL,
    "client_name" text NOT NULL,
    "redirect_uri" text NOT NULL,
    "redirect_class" text NOT NULL,
    "resource" text NOT NULL,
    "scope" text NOT NULL,
    "code_challenge" text NOT NULL,
    "provider_code_verifier" text NOT NULL,
    "provider_nonce" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "returned_at" timestamp with time zone,
    "subject" text,
    "signed_in_at" timestamp with time zone,
    "consent_token_hash" text,
    "consent_cookie_hash" text,
    "decided_at" timestamp with time zone,
    "logout_order" bigint NOT NULL,
    CONSTRAINT "oauth_authorizations_pk" PRIMARY KEY ("authorization_id"),
    CONSTRAINT "oauth_authorizations_digest_chk" CHECK (state_hash ~ '^[a-f0-9]{64}$' AND (consent_token_hash IS NULL OR consent_token_hash ~ '^[a-f0-9]{64}$') AND (consent_cookie_hash IS NULL OR consent_cookie_hash ~ '^[a-f0-9]{64}$')),
    CONSTRAINT "oauth_authorizations_pkce_chk" CHECK (code_challenge ~ '^[A-Za-z0-9_-]{43}$' AND provider_code_verifier ~ '^[A-Za-z0-9_-]{43}$' AND provider_nonce ~ '^[A-Za-z0-9_-]{43}$'),
    CONSTRAINT "oauth_authorizations_client_id_chk" CHECK (client_id ~ '^https://[!-~]+$' AND pg_catalog.char_length(client_id) <= 2048),
    CONSTRAINT "oauth_authorizations_client_name_chk" CHECK (pg_catalog.char_length(client_name) BETWEEN 1 AND 200 AND client_name !~ '[[:cntrl:]]'),
    CONSTRAINT "oauth_authorizations_redirect_chk" CHECK (redirect_uri ~ '^https?://[!-~]+$' AND pg_catalog.char_length(redirect_uri) <= 2048 AND redirect_class IN ('https', 'loopback') AND (redirect_class = 'https') = (redirect_uri ~ '^https://')),
    CONSTRAINT "oauth_authorizations_resource_chk" CHECK (resource ~ '^https://[!-~]+$' AND scope ~ '^[!-~]+( [!-~]+)*$'),
    CONSTRAINT "oauth_authorizations_subject_chk" CHECK (subject ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "oauth_authorizations_lifetime_chk" CHECK (expires_at > created_at AND expires_at <= created_at + interval '600 seconds'),
    CONSTRAINT "oauth_authorizations_logout_order_chk" CHECK (logout_order >= 0),
    CONSTRAINT "oauth_authorizations_steps_chk" CHECK ((signed_in_at IS NULL) = (subject IS NULL) AND (signed_in_at IS NULL) = (consent_token_hash IS NULL) AND (signed_in_at IS NULL) = (consent_cookie_hash IS NULL)
        AND (returned_at IS NULL OR returned_at >= created_at) AND (signed_in_at IS NULL OR (returned_at IS NOT NULL AND signed_in_at >= returned_at))
        AND (decided_at IS NULL OR (signed_in_at IS NOT NULL AND decided_at >= signed_in_at)))
);

CREATE TABLE "core"."oauth_codes" (
    "code_hash" text NOT NULL,
    "subject" text NOT NULL,
    "client_id" text NOT NULL,
    "redirect_uri" text NOT NULL,
    "redirect_class" text NOT NULL,
    "resource" text NOT NULL,
    "scope" text NOT NULL,
    "code_challenge" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "consumed_at" timestamp with time zone,
    "refresh_family_id" uuid,
    "logout_order" bigint NOT NULL,
    CONSTRAINT "oauth_codes_pk" PRIMARY KEY ("code_hash"),
    CONSTRAINT "oauth_codes_code_hash_chk" CHECK (code_hash ~ '^[a-f0-9]{64}$' AND code_challenge ~ '^[A-Za-z0-9_-]{43}$'),
    CONSTRAINT "oauth_codes_subject_chk" CHECK (subject ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "oauth_codes_client_chk" CHECK (client_id ~ '^https://[!-~]+$' AND pg_catalog.char_length(client_id) <= 2048 AND redirect_uri ~ '^https?://[!-~]+$' AND pg_catalog.char_length(redirect_uri) <= 2048 AND redirect_class IN ('https', 'loopback') AND (redirect_class = 'https') = (redirect_uri ~ '^https://') AND resource ~ '^https://[!-~]+$'),
    CONSTRAINT "oauth_codes_lifetime_chk" CHECK (expires_at > created_at AND expires_at <= created_at + interval '60 seconds'),
    CONSTRAINT "oauth_codes_consumed_chk" CHECK ((consumed_at IS NULL) = (refresh_family_id IS NULL) AND (consumed_at IS NULL OR consumed_at >= created_at)),
    CONSTRAINT "oauth_codes_logout_order_chk" CHECK (logout_order >= 0)
);

CREATE TABLE "core"."oauth_refresh_families" (
    "refresh_family_id" uuid NOT NULL DEFAULT (pg_catalog.gen_random_uuid()),
    "subject" text NOT NULL,
    "client_id" text NOT NULL,
    "redirect_class" text NOT NULL,
    "resource" text NOT NULL,
    "scope" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL,
    "renewed_at" timestamp with time zone NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "closed_at" timestamp with time zone,
    "closed_reason" text,
    CONSTRAINT "oauth_refresh_families_pk" PRIMARY KEY ("refresh_family_id"),
    CONSTRAINT "oauth_refresh_families_subject_chk" CHECK (subject ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "oauth_refresh_families_client_id_chk" CHECK (client_id ~ '^https://[!-~]+$' AND pg_catalog.char_length(client_id) <= 2048),
    CONSTRAINT "oauth_refresh_families_redirect_class_chk" CHECK (redirect_class IN ('https', 'loopback')),
    CONSTRAINT "oauth_refresh_families_resource_chk" CHECK (resource ~ '^https://[!-~]+$'),
    CONSTRAINT "oauth_refresh_families_lifetime_chk" CHECK (renewed_at >= created_at AND expires_at > created_at AND expires_at <= created_at + interval '604800 seconds'),
    CONSTRAINT "oauth_refresh_families_closed_chk" CHECK ((closed_at IS NULL) = (closed_reason IS NULL) AND (closed_reason IS NULL OR closed_reason IN ('reuse', 'revoked', 'barred', 'compromise', 'inactive', 'expired')) AND (closed_at IS NULL OR closed_at >= created_at))
);

CREATE TABLE "core"."oauth_refresh_tokens" (
    "refresh_token_hash" text NOT NULL,
    "refresh_family_id" uuid NOT NULL,
    "created_at" timestamp with time zone NOT NULL,
    "consumed_at" timestamp with time zone,
    CONSTRAINT "oauth_refresh_tokens_pk" PRIMARY KEY ("refresh_token_hash"),
    CONSTRAINT "oauth_refresh_tokens_hash_chk" CHECK (refresh_token_hash ~ '^[a-f0-9]{64}$'),
    CONSTRAINT "oauth_refresh_tokens_consumed_chk" CHECK (consumed_at IS NULL OR consumed_at >= created_at)
);

CREATE TABLE "core"."overtaken_versions" (
    "project_id" text NOT NULL,
    "document_id" text NOT NULL,
    "version_id" text NOT NULL,
    CONSTRAINT "overtaken_versions_pk" PRIMARY KEY ("project_id", "document_id", "version_id"),
    CONSTRAINT "overtaken_versions_version_id_chk" CHECK (version_id ~ '^[a-f0-9]{32}$')
);

CREATE TABLE "core"."passage_lexicon" (
    "space_key" text NOT NULL,
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "document_id" text NOT NULL,
    "ordinal" integer NOT NULL,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "space_publication" jsonb,
    "lexicon" text NOT NULL,
    "embedding_model" text,
    "embedding" extensions.vector(1536),
    "source" text,
    "withheld_at" timestamp with time zone,
    CONSTRAINT "passage_lexicon_pk" PRIMARY KEY ("space_key", "project_id", "document_id", "ordinal"),
    CONSTRAINT "passage_lexicon_vector_chk" CHECK ((embedding IS NULL) = (embedding_model IS NULL)),
    CONSTRAINT "passage_lexicon_source_chk" CHECK (source IS NULL OR source IN ('document','said')),
    CONSTRAINT "passage_lexicon_space_key_chk" CHECK (space_key = pg_catalog.md5(project_id || '/' || cluster_id)),
    CONSTRAINT "passage_lexicon_owner_kind_chk" CHECK (owner_kind IN ('subject','app','app_end_user')),
    CONSTRAINT "passage_lexicon_owner_id_format_chk" CHECK ((owner_kind <> 'app' OR owner_id ~ '^app_[a-f0-9]{24}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^app_[a-f0-9]{24}/.'))
) PARTITION BY LIST (space_key);

CREATE TABLE "core"."passages" (
    "project_id" text NOT NULL,
    "document_id" text NOT NULL,
    "version" integer NOT NULL,
    "ordinal" integer NOT NULL,
    "page" integer NOT NULL,
    "text" text NOT NULL,
    "is_table" boolean NOT NULL,
    "tags" text[] NOT NULL DEFAULT ('{}'::text[]),
    "erasure_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "piece_keys" text[] NOT NULL DEFAULT ('{}'::text[]),
    "value_subjects" jsonb,
    "mention_lookup" jsonb NOT NULL DEFAULT ('[]'::jsonb),
    "personal_tags" text[] NOT NULL DEFAULT ('{}'::text[]),
    "copied_from" text[] NOT NULL DEFAULT ('{}'::text[]),
    "copied_as" text[] NOT NULL DEFAULT ('{}'::text[]),
    "tier3_ns" text,
    "space_key" text NOT NULL,
    CONSTRAINT "passages_pk" PRIMARY KEY ("project_id", "document_id", "ordinal"),
    CONSTRAINT "passages_place_chk" CHECK (version >= 1 AND ordinal >= 1 AND page >= 1),
    CONSTRAINT "passages_text_chk" CHECK (pg_catalog.char_length(pg_catalog.replace(text, '[REDACTED]', '_')) BETWEEN 1 AND 20000),
    CONSTRAINT "passages_handles_chk" CHECK ((CASE WHEN pg_catalog.cardinality(tags) = 0 THEN true ELSE core.all_distinct(tags) AND core.all_match(tags, '^\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]$', '[24,31]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(erasure_keys) = 0 THEN true ELSE core.all_distinct(erasure_keys) AND core.all_match(erasure_keys, '^ek1_[a-f0-9]+$', '[68,68]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(piece_keys) = 0 THEN true ELSE core.all_distinct(piece_keys) AND core.all_match(piece_keys, '^ec1_[a-f0-9]+$', '[68,68]'::int4range) END)),
    CONSTRAINT "passages_value_subjects_chk" CHECK ((CASE WHEN value_subjects IS NULL THEN true ELSE core.value_subjects_ok(value_subjects, pg_catalog.array_cat(tags, erasure_keys)) END)),
    CONSTRAINT "passages_mention_lookup_chk" CHECK (core.mention_lookup_ok(mention_lookup, tags)),
    CONSTRAINT "passages_personal_tags_chk" CHECK ((CASE WHEN pg_catalog.cardinality(personal_tags) = 0 THEN true ELSE core.all_distinct(personal_tags) AND core.all_match(personal_tags, '^\[(AMOUNT|ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}\]$', '[24,33]'::int4range) END)),
    CONSTRAINT "passages_copies_chk" CHECK ((CASE WHEN pg_catalog.cardinality(copied_from) = 0 THEN true ELSE core.all_distinct(copied_from) AND core.all_match(copied_from, '^\[(AMOUNT|ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}\]$', '[24,33]'::int4range) END) AND (CASE WHEN pg_catalog.cardinality(copied_as) = 0 THEN true ELSE core.all_distinct(copied_as) AND core.all_match(copied_as, '^\[(AMOUNT|ADDRESS|DOB)_[0-9a-f]{16}_[1-9][0-9]{0,5}\]$', '[24,33]'::int4range) END) AND pg_catalog.cardinality(copied_from) = pg_catalog.cardinality(copied_as)),
    CONSTRAINT "passages_tier3_ns_chk" CHECK (tier3_ns IS NULL OR tier3_ns ~ '^[0-9a-f]{16}$'),
    CONSTRAINT "passages_tags_hold_chk" CHECK (core.tags_hold(tags, ARRAY[text], '\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]')),
    CONSTRAINT "passages_tags_list_ck" CHECK (pg_catalog.cardinality("tags") = 0 OR (pg_catalog.array_ndims("tags") = 1 AND pg_catalog.array_lower("tags", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "tags") = 0)),
    CONSTRAINT "passages_erasure_keys_list_ck" CHECK (pg_catalog.cardinality("erasure_keys") = 0 OR (pg_catalog.array_ndims("erasure_keys") = 1 AND pg_catalog.array_lower("erasure_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "erasure_keys") = 0)),
    CONSTRAINT "passages_piece_keys_list_ck" CHECK (pg_catalog.cardinality("piece_keys") = 0 OR (pg_catalog.array_ndims("piece_keys") = 1 AND pg_catalog.array_lower("piece_keys", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "piece_keys") = 0)),
    CONSTRAINT "passages_personal_tags_list_ck" CHECK (pg_catalog.cardinality("personal_tags") = 0 OR (pg_catalog.array_ndims("personal_tags") = 1 AND pg_catalog.array_lower("personal_tags", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "personal_tags") = 0)),
    CONSTRAINT "passages_copied_from_list_ck" CHECK (pg_catalog.cardinality("copied_from") = 0 OR (pg_catalog.array_ndims("copied_from") = 1 AND pg_catalog.array_lower("copied_from", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "copied_from") = 0)),
    CONSTRAINT "passages_copied_as_list_ck" CHECK (pg_catalog.cardinality("copied_as") = 0 OR (pg_catalog.array_ndims("copied_as") = 1 AND pg_catalog.array_lower("copied_as", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "copied_as") = 0))
);

CREATE TABLE "core"."person_erasures" (
    "project_id" text NOT NULL,
    "erasure_id" text NOT NULL,
    "generation" bigint NOT NULL,
    "identity" text,
    "identities" jsonb,
    "account" text,
    "account_closed_at" timestamp with time zone,
    "account_epoch" bigint,
    "account_documents" integer NOT NULL DEFAULT 0,
    "handles" jsonb,
    "report" jsonb,
    "progress" jsonb,
    "found" jsonb,
    "outcome" jsonb,
    "recipients" jsonb,
    "step" smallint NOT NULL DEFAULT 0,
    "confirmed_by" text NOT NULL,
    "confirmed_at" timestamp with time zone NOT NULL,
    "idempotency_key_digest" text NOT NULL,
    "request_fingerprint" text,
    "available_at" timestamp with time zone NOT NULL,
    "attempts" integer NOT NULL DEFAULT 0,
    "last_failure" text,
    "lease_id" uuid,
    "lease_expires_at" timestamp with time zone,
    "finished_at" timestamp with time zone,
    CONSTRAINT "person_erasures_pk" PRIMARY KEY ("project_id", "erasure_id"),
    CONSTRAINT "person_erasures_erasure_id_chk" CHECK (erasure_id ~ '^era_[a-f0-9]{32}$'),
    CONSTRAINT "person_erasures_generation_chk" CHECK (generation >= 0),
    CONSTRAINT "person_erasures_step_chk" CHECK (step BETWEEN 0 AND 9),
    CONSTRAINT "person_erasures_ended_chk" CHECK ((step = 9) = (finished_at IS NOT NULL) AND (finished_at IS NULL) = (outcome IS NULL)
        AND (finished_at IS NULL) = (identity IS NOT NULL OR account IS NOT NULL) AND (identity IS NULL) = (identities IS NULL) AND (finished_at IS NULL) = (request_fingerprint IS NOT NULL)
        AND (handles IS NULL OR (step >= 1 AND finished_at IS NULL)) AND (report IS NULL OR (step >= 1 AND finished_at IS NULL))
        AND (finished_at IS NULL OR (progress IS NULL AND found IS NULL))),
    CONSTRAINT "person_erasures_account_chk" CHECK ((finished_at IS NOT NULL OR identity IS NOT NULL OR step >= 5) AND (account IS NOT NULL OR account_closed_at IS NULL)
        AND (account_closed_at IS NOT NULL OR account_epoch IS NULL) AND (account_epoch IS NULL OR account_epoch >= 1) AND account_documents >= 0),
    CONSTRAINT "person_erasures_account_subject_chk" CHECK (account ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'),
    CONSTRAINT "person_erasures_identities_chk" CHECK (identities IS NULL OR (pg_catalog.jsonb_typeof(identities) = 'array' AND pg_catalog.jsonb_array_length(identities) BETWEEN 1 AND 257)),
    CONSTRAINT "person_erasures_failure_chk" CHECK (last_failure IS NULL OR last_failure IN ('statement','masker_unavailable','masker_refused','handles_missing','rows_meanwhile','lease_lost','upkeep_pending','requests_in_flight','unknown')),
    CONSTRAINT "person_erasures_lease_chk" CHECK ((lease_id IS NULL) = (lease_expires_at IS NULL) AND attempts >= 0),
    CONSTRAINT "person_erasures_recipients_chk" CHECK (recipients IS NULL OR pg_catalog.jsonb_typeof(recipients) = 'array'),
    CONSTRAINT "person_erasures_digests_chk" CHECK (idempotency_key_digest ~ '^[0-9a-f]{64}$' AND (request_fingerprint IS NULL OR request_fingerprint ~ '^[0-9a-f]{64}$'))
);

CREATE TABLE "core"."person_requests" (
    "project_id" text NOT NULL,
    "request_id" text NOT NULL,
    "kind" text NOT NULL,
    "identity" text,
    "other" text,
    "owner_kind" text NOT NULL,
    "owner_id" text,
    "asked_digest" text,
    "asked_at" timestamp with time zone NOT NULL,
    "state" text NOT NULL DEFAULT 'open',
    "closed_by" text,
    "closed_at" timestamp with time zone,
    CONSTRAINT "person_requests_pk" PRIMARY KEY ("project_id", "request_id"),
    CONSTRAINT "person_requests_owner_kind_chk" CHECK (owner_kind IN ('subject','app','app_end_user')),
    CONSTRAINT "person_requests_owner_id_format_chk" CHECK ((owner_kind <> 'app' OR owner_id ~ '^app_[a-f0-9]{24}$') AND (owner_kind <> 'app_end_user' OR owner_id ~ '^app_[a-f0-9]{24}/.')),
    CONSTRAINT "person_requests_owner_chk" CHECK (owner_kind <> 'app'),
    CONSTRAINT "person_requests_request_id_chk" CHECK (request_id ~ '^req_[a-f0-9]{24}$'),
    CONSTRAINT "person_requests_kind_chk" CHECK (kind IN ('erasure','veto','account') AND (kind = 'veto' OR other IS NULL) AND (kind <> 'account' OR identity IS NULL)),
    CONSTRAINT "person_requests_identities_chk" CHECK ((identity IS NULL OR identity ~ '^[0-9a-f]{16}$') AND (other IS NULL OR other ~ '^[0-9a-f]{16}$') AND (identity IS NULL OR other IS NULL OR identity < other)),
    CONSTRAINT "person_requests_asked_chk" CHECK (asked_digest IS NULL OR (asked_digest ~ '^[0-9a-f]{64}$' AND owner_id IS NOT NULL)),
    CONSTRAINT "person_requests_state_chk" CHECK (state IN ('open','done','refused') AND (state = 'open') = (closed_by IS NULL) AND (closed_by IS NULL) = (closed_at IS NULL) AND (closed_at IS NULL OR closed_at >= asked_at))
);

CREATE TABLE "core"."project_admins" (
    "project_id" text NOT NULL,
    "subject" text NOT NULL,
    "granted_by" text NOT NULL,
    "granted_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "revoked_at" timestamp with time zone,
    "revoked_by" text,
    CONSTRAINT "project_admins_pk" PRIMARY KEY ("project_id", "subject"),
    CONSTRAINT "project_admins_tombstone_chk" CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
    CONSTRAINT "project_admins_revoked_after_grant_chk" CHECK (revoked_at IS NULL OR revoked_at >= granted_at)
);

CREATE TABLE "core"."projects" (
    "project_id" text NOT NULL,
    "incarnation_id" uuid NOT NULL DEFAULT (pg_catalog.gen_random_uuid()),
    "owner_id" text NOT NULL,
    "project_name" text NOT NULL,
    "status" text NOT NULL DEFAULT 'active',
    "state" text NOT NULL DEFAULT 'active',
    "record_extraction" boolean NOT NULL DEFAULT true,
    "masking_off" text[] NOT NULL DEFAULT ('{}'::text[]),
    "masking_version" integer NOT NULL DEFAULT 0,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "deleted_at" timestamp with time zone,
    "created_by" text,
    "creation_key_digest" text,
    "creation_fingerprint" text,
    "purge_attempts" integer NOT NULL DEFAULT 0,
    "purge_failure" text,
    "purge_available_at" timestamp with time zone,
    "purge_owed" boolean NOT NULL DEFAULT false,
    CONSTRAINT "projects_pk" PRIMARY KEY ("project_id"),
    CONSTRAINT "projects_project_id_format" CHECK (project_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,114}$'),
    CONSTRAINT "projects_creation_chk" CHECK ((created_by IS NULL) = (creation_key_digest IS NULL) AND (created_by IS NULL) = (creation_fingerprint IS NULL) AND (creation_key_digest IS NULL OR creation_key_digest ~ '^[a-f0-9]{64}$') AND (creation_fingerprint IS NULL OR creation_fingerprint ~ '^[a-f0-9]{64}$')),
    CONSTRAINT "projects_project_name_min" CHECK ((pg_catalog.char_length(project_name) >= 3 OR pg_catalog.char_length(project_name) + pg_catalog.char_length(pg_catalog.regexp_replace(project_name, '[^\U00010000-\U0010ffff]', '', 'g')) >= 3)),
    CONSTRAINT "projects_status_enum" CHECK (status IN ('active','inactive','suspended')),
    CONSTRAINT "projects_state_enum" CHECK (state IN ('active','frozen')),
    CONSTRAINT "projects_masking_off_chk" CHECK (masking_off <@ ARRAY['person','username','organization','country','region','city','site','street','postcode','email','phone','domain','ip_address','dob','personal_date','age','amount','case_number','invoice_number','customer_number','cheque_number','other_reference']::text[] AND core.all_distinct(masking_off)),
    CONSTRAINT "projects_masking_version_chk" CHECK (masking_version >= 0 AND (masking_version > 0 OR pg_catalog.cardinality(masking_off) = 0)),
    CONSTRAINT "projects_masking_off_list_ck" CHECK (pg_catalog.cardinality("masking_off") = 0 OR (pg_catalog.array_ndims("masking_off") = 1 AND pg_catalog.array_lower("masking_off", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "masking_off") = 0)),
    CONSTRAINT "projects_purge_chk" CHECK (purge_attempts >= 0 AND (purge_attempts = 0) = (purge_failure IS NULL) AND (purge_failure IS NULL) = (purge_available_at IS NULL) AND (purge_attempts = 0 OR deleted_at IS NOT NULL) AND (purge_failure IS NULL OR purge_failure IN ('statement_bound','lock_held','statement','masker_unavailable','masker_refused')))
);

CREATE TABLE "core"."received_pages" (
    "project_id" text NOT NULL,
    "document_id" text NOT NULL,
    "page_number" integer NOT NULL,
    "version" integer NOT NULL,
    "write_version" integer,
    "write_ticket" bigint,
    CONSTRAINT "received_pages_pk" PRIMARY KEY ("project_id", "document_id", "page_number"),
    CONSTRAINT "received_pages_chk" CHECK (page_number >= 1 AND version >= 0 AND (write_version IS NULL) = (write_ticket IS NULL) AND (write_version IS NULL OR (write_version >= 1 AND write_ticket >= 1)) AND (version >= 1 OR write_version IS NOT NULL))
);

CREATE TABLE "core"."record_participants" (
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "memory_id" text NOT NULL,
    "ordinal" integer NOT NULL,
    "participant" text NOT NULL,
    "role" text NOT NULL,
    "role_period" daterange,
    "role_period_label" text,
    CONSTRAINT "record_participants_pk" PRIMARY KEY ("project_id", "cluster_id", "memory_id", "ordinal"),
    CONSTRAINT "record_participants_participant_chk" CHECK ((participant ~ '^\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]$' AND pg_catalog.char_length(participant) <@ '[24,31]'::int4range) OR (participant ~ '^ek1_[a-f0-9]+$' AND pg_catalog.char_length(participant) <@ '[68,68]'::int4range)),
    CONSTRAINT "record_participants_ordinal_chk" CHECK (ordinal >= 1),
    CONSTRAINT "record_participants_role_chk" CHECK (pg_catalog.char_length(pg_catalog.replace(role, '[REDACTED]', '_')) BETWEEN 1 AND 200),
    CONSTRAINT "record_participants_period_chk" CHECK ((role_period IS NULL) = (role_period_label IS NULL) AND (role_period IS NULL OR (NOT pg_catalog.isempty(role_period) AND pg_catalog.isfinite(pg_catalog.lower(role_period)) IS NOT FALSE AND pg_catalog.isfinite(pg_catalog.upper(role_period)) IS NOT FALSE)) AND (role_period_label IS NULL OR pg_catalog.char_length(pg_catalog.replace(role_period_label, '[REDACTED]', '_')) BETWEEN 1 AND 200))
);

CREATE TABLE "core"."record_types" (
    "project_id" text NOT NULL,
    "type_name" text NOT NULL,
    "version" integer NOT NULL,
    "type_id" text NOT NULL DEFAULT ('typ_' || pg_catalog.substr(pg_catalog.md5(pg_catalog.gen_random_uuid()::pg_catalog.text), 1, 24)),
    "origin" text NOT NULL,
    "standard" text,
    "description" text NOT NULL,
    "fields" jsonb NOT NULL,
    "unit_key" jsonb NOT NULL,
    "personal_values" jsonb NOT NULL DEFAULT ('[]'::jsonb),
    "period" jsonb,
    "succession" text NOT NULL,
    "subject" jsonb NOT NULL,
    "reference" text,
    "common_order" boolean NOT NULL DEFAULT false,
    "state" text NOT NULL DEFAULT 'open',
    "created_by_kind" text,
    "created_by" text,
    "created_by_document" text,
    "created_by_class" text,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "typed_writes_only" boolean NOT NULL DEFAULT false,
    CONSTRAINT "record_types_pk" PRIMARY KEY ("project_id", "type_name", "version"),
    CONSTRAINT "record_types_type_id_chk" CHECK (type_id ~ '^typ_[a-f0-9]{24}$'),
    CONSTRAINT "record_types_created_by_chk" CHECK ((origin = 'auto') = (created_by_kind IS NOT NULL) AND (created_by_kind IS NULL) = (created_by_document IS NULL) AND (created_by_kind IS NULL) = (created_by_class IS NULL) AND (created_by IS NULL OR created_by_kind IS NOT NULL) AND (created_by_kind IS NULL OR created_by_kind IN ('subject','app','app_end_user')) AND (created_by_kind IS DISTINCT FROM 'app' OR created_by IS NULL OR created_by ~ '^app_[a-f0-9]{24}$') AND (created_by_kind IS DISTINCT FROM 'app_end_user' OR created_by IS NULL OR created_by ~ '^app_[a-f0-9]{24}/.') AND (created_by_document IS NULL OR created_by_document ~ '^doc_[a-f0-9]{32}$') AND (created_by_class IS NULL OR created_by_class ~ '^(person|person_agent|host_[a-f0-9]{6}|app_[a-f0-9]{24})$')),
    CONSTRAINT "record_types_type_name_format_chk" CHECK (type_name ~ '^[a-z][a-z0-9_]{2,62}$'),
    CONSTRAINT "record_types_type_name_reserved_chk" CHECK (type_name <> 'table_line'),
    CONSTRAINT "record_types_version_chk" CHECK (version >= 1),
    CONSTRAINT "record_types_origin_chk" CHECK (origin IN ('standard','auto','declared')),
    CONSTRAINT "record_types_state_chk" CHECK (state IN ('open','closed')),
    CONSTRAINT "record_types_typed_writes_only_chk" CHECK (NOT typed_writes_only OR origin <> 'standard'),
    CONSTRAINT "record_types_standard_chk" CHECK (standard IS NULL OR standard ~ '^schema\.org/[A-Z][A-Za-z]{1,63}$'),
    CONSTRAINT "record_types_description_chk" CHECK (pg_catalog.char_length(pg_catalog.replace(description, '[REDACTED]', '_')) BETWEEN 1 AND 2000),
    CONSTRAINT "record_types_contract_chk" CHECK (core.type_contract_ok(fields, unit_key, personal_values, period, succession, subject, reference)),
    CONSTRAINT "record_types_no_tag_or_key_chk" CHECK (type_name !~ '\[[A-Z][A-Z0-9]*_[^]]*\]|(ml1|ek1|ec1)_[a-f0-9]{64}' AND pg_catalog.replace(description, '[REDACTED]', ' ') !~ '\[[A-Z][A-Z0-9]*_[^]]*\]|(ml1|ek1|ec1)_[a-f0-9]{64}' AND pg_catalog.replace(fields::text, '[REDACTED]', ' ') !~ '\[[A-Z][A-Z0-9]*_[^]]*\]|(ml1|ek1|ec1)_[a-f0-9]{64}')
);

CREATE TABLE "core"."record_vectors" (
    "space_key" text NOT NULL,
    "project_id" text NOT NULL,
    "cluster_id" text NOT NULL,
    "memory_id" text NOT NULL,
    "embedding_model" text,
    "embedding" extensions.vector(1536),
    CONSTRAINT "record_vectors_pk" PRIMARY KEY ("space_key", "project_id", "cluster_id", "memory_id"),
    CONSTRAINT "record_vectors_space_key_chk" CHECK (space_key = pg_catalog.md5(project_id || '/' || cluster_id)),
    CONSTRAINT "record_vectors_vector_chk" CHECK ((embedding IS NULL) = (embedding_model IS NULL))
) PARTITION BY LIST (space_key);

CREATE TABLE "core"."release_audits" (
    "id" uuid NOT NULL DEFAULT (pg_catalog.gen_random_uuid()),
    "project_ref" text NOT NULL,
    "project_incarnation_id" uuid NOT NULL,
    "actor_kind" text NOT NULL,
    "actor_id" text NOT NULL,
    "released_to" text NOT NULL,
    "tags" text[] NOT NULL,
    "destination" text NOT NULL,
    "occurred_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "expires_at" timestamp with time zone NOT NULL,
    CONSTRAINT "release_audits_pk" PRIMARY KEY ("id"),
    CONSTRAINT "release_audits_actor_kind_chk" CHECK (actor_kind IN ('subject','api_key')),
    CONSTRAINT "release_audits_actor_id_chk" CHECK (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$')),
    CONSTRAINT "release_audits_tags_list_ck" CHECK (pg_catalog.cardinality("tags") = 0 OR (pg_catalog.array_ndims("tags") = 1 AND pg_catalog.array_lower("tags", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "tags") = 0)),
    CONSTRAINT "release_audits_tags_chk" CHECK (pg_catalog.cardinality(tags) BETWEEN 1 AND 24 AND core.all_distinct(tags) AND core.all_match(tags, '^\[(PERSON_[0-9a-f]{16}|ORGANIZATION_[0-9a-f]{16}|LOCATION_[0-9a-f]{16}|REDACTED)\]$', '[10,31]'::int4range)),
    CONSTRAINT "release_audits_destination_chk" CHECK (destination ~ '^[a-z][a-z0-9._-]{0,63}$'),
    CONSTRAINT "release_audits_expiry_chk" CHECK (expires_at > occurred_at)
);

CREATE TABLE "core"."retiring_identities" (
    "project_id" text NOT NULL,
    "identity_id" text NOT NULL,
    "addition" bigint NOT NULL,
    CONSTRAINT "retiring_identities_pk" PRIMARY KEY ("project_id", "identity_id"),
    CONSTRAINT "retiring_identities_identity_chk" CHECK (identity_id ~ '^[0-9a-f]{16}$'),
    CONSTRAINT "retiring_identities_addition_chk" CHECK (addition >= 1)
);

CREATE TABLE "core"."seen_together" (
    "project_id" text NOT NULL,
    "ns" text NOT NULL,
    "entity_id" text NOT NULL,
    CONSTRAINT "seen_together_pk" PRIMARY KEY ("project_id", "ns", "entity_id"),
    CONSTRAINT "seen_together_entity_id_chk" CHECK (entity_id ~ '^[0-9a-f]{16}$')
);

CREATE TABLE "core"."table_lines" (
    "project_id" text NOT NULL,
    "document_id" text NOT NULL,
    "table_no" integer NOT NULL,
    "line_no" integer NOT NULL,
    "page" integer NOT NULL,
    "ordinal" integer NOT NULL,
    "cells" text[] NOT NULL,
    CONSTRAINT "table_lines_pk" PRIMARY KEY ("project_id", "document_id", "table_no", "line_no"),
    CONSTRAINT "table_lines_place_chk" CHECK (table_no >= 1 AND line_no >= 1 AND page >= 1 AND ordinal >= 1),
    CONSTRAINT "table_lines_cells_chk" CHECK (pg_catalog.cardinality(cells) BETWEEN 1 AND 200),
    CONSTRAINT "table_lines_cells_list_ck" CHECK (pg_catalog.cardinality("cells") = 0 OR (pg_catalog.array_ndims("cells") = 1 AND pg_catalog.array_lower("cells", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "cells") = 0))
);

CREATE TABLE "core"."tier3_namespaces" (
    "project_id" text NOT NULL,
    "ns" text NOT NULL,
    "owner_kind" text NOT NULL,
    "cluster_id" text NOT NULL,
    "memory_id" text NOT NULL,
    "job_id" text,
    "masked_by" text NOT NULL,
    "sources" text[] NOT NULL DEFAULT ('{}'::text[]),
    "generating_call" text,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    CONSTRAINT "tier3_namespaces_pk" PRIMARY KEY ("project_id", "ns"),
    CONSTRAINT "tier3_namespaces_ns_format_chk" CHECK (ns ~ '^[0-9a-f]{16}$'),
    CONSTRAINT "tier3_namespaces_owner_chk" CHECK (owner_kind IN ('family','message') AND memory_id ~ '^[a-f0-9]{32}$'),
    CONSTRAINT "tier3_namespaces_masked_by_chk" CHECK (pg_catalog.octet_length(masked_by) BETWEEN 1 AND 4096),
    CONSTRAINT "tier3_namespaces_sources_chk" CHECK ((CASE WHEN pg_catalog.cardinality(sources) = 0 THEN true ELSE core.all_distinct(sources) AND core.all_match(sources, '^[0-9a-f]+$', '[16,16]'::int4range) END) AND NOT (ns = ANY (sources))),
    CONSTRAINT "tier3_namespaces_provenance_chk" CHECK ((pg_catalog.cardinality(sources) = 0) = (generating_call IS NULL) AND (generating_call IS NULL OR generating_call ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$')),
    CONSTRAINT "tier3_namespaces_sources_list_ck" CHECK (pg_catalog.cardinality("sources") = 0 OR (pg_catalog.array_ndims("sources") = 1 AND pg_catalog.array_lower("sources", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "sources") = 0))
);

CREATE TABLE "core"."upkeep_asks" (
    "kind" text NOT NULL,
    "target" text NOT NULL,
    "asked" bigint NOT NULL DEFAULT 1,
    "served" bigint NOT NULL DEFAULT 0,
    "made_id" uuid NOT NULL DEFAULT (pg_catalog.gen_random_uuid()),
    "horizon" bigint NOT NULL,
    "run_asked" bigint,
    "run_horizon" bigint,
    "available_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    "attempts" integer NOT NULL DEFAULT 0,
    "last_failure" text,
    "lease_id" uuid,
    "lease_expires_at" timestamp with time zone,
    CONSTRAINT "upkeep_asks_pk" PRIMARY KEY ("kind", "target"),
    CONSTRAINT "upkeep_asks_kind_enum" CHECK (kind IN ('root','table','space','index','round')),
    CONSTRAINT "upkeep_asks_target_chk" CHECK ((kind <> 'space' AND target ~ '^[a-z][a-z0-9_]{0,62}$') OR (kind = 'space' AND target ~ '^[a-f0-9]{32}$')),
    CONSTRAINT "upkeep_asks_round_chk" CHECK (kind NOT IN ('index', 'round') OR served = asked),
    CONSTRAINT "upkeep_asks_counts_chk" CHECK (served >= 0 AND served <= asked AND attempts >= 0),
    CONSTRAINT "upkeep_asks_run_chk" CHECK ((run_asked IS NULL) = (run_horizon IS NULL) AND (run_asked IS NULL OR (run_asked > served AND run_asked <= asked))),
    CONSTRAINT "upkeep_asks_failure_chk" CHECK (last_failure IS NULL OR last_failure IN ('snapshot_held','statement_bound','lock_held','statement')),
    CONSTRAINT "upkeep_asks_lease_chk" CHECK ((lease_id IS NULL) = (lease_expires_at IS NULL))
);

CREATE TABLE "core"."url_writings" (
    "project_id" text NOT NULL,
    "ns" text NOT NULL,
    "writing_id" text NOT NULL,
    "stands_for" text NOT NULL,
    CONSTRAINT "url_writings_pk" PRIMARY KEY ("project_id", "ns", "writing_id", "stands_for"),
    CONSTRAINT "url_writings_pair_chk" CHECK (writing_id ~ '^[0-9a-f]{16}$' AND stands_for ~ '^[0-9a-f]{16}$' AND writing_id <> stands_for)
);

CREATE TABLE "core"."users" (
    "subject" text NOT NULL,
    "created_at" timestamp with time zone NOT NULL DEFAULT (pg_catalog.now()),
    CONSTRAINT "users_pk" PRIMARY KEY ("subject")
);

CREATE TABLE "core"."vocabulary_counts" (
    "project_id" text NOT NULL,
    "kind" text NOT NULL,
    "space_id" text NOT NULL,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "value" text NOT NULL,
    "units" integer NOT NULL,
    CONSTRAINT "vocabulary_counts_pk" PRIMARY KEY ("project_id", "kind", "space_id", "owner_kind", "owner_id", "value"),
    CONSTRAINT "vocabulary_counts_value_chk" CHECK (value ~ '^([1-3][A-Za-z0-9_-]{20}|[0-9a-f]{16})$'),
    CONSTRAINT "vocabulary_counts_units_chk" CHECK (units >= 1)
);

CREATE TABLE "core"."vocabulary_parts" (
    "project_id" text NOT NULL,
    "kind" text NOT NULL,
    "space_id" text NOT NULL,
    "owner_kind" text NOT NULL,
    "owner_id" text NOT NULL,
    "generation" bigint NOT NULL,
    CONSTRAINT "vocabulary_parts_pk" PRIMARY KEY ("project_id", "kind", "space_id", "owner_kind", "owner_id"),
    CONSTRAINT "vocabulary_parts_kind_chk" CHECK (kind IN ('catalog','space','published','unpublished') AND (kind = 'catalog') = (space_id = '') AND (kind IN ('catalog', 'space')) = (owner_kind = '' AND owner_id = '')),
    CONSTRAINT "vocabulary_parts_owner_kind_chk" CHECK (owner_kind IN ('', 'subject', 'app', 'app_end_user')),
    CONSTRAINT "vocabulary_parts_generation_chk" CHECK (generation >= 1)
);

CREATE TABLE "core"."vocabulary_units" (
    "project_id" text NOT NULL,
    "document_id" text,
    "page" integer,
    "cluster_id" text,
    "memory_id" text,
    "type_name" text,
    "type_version" integer,
    "entries" text[] NOT NULL DEFAULT ('{}'::text[]),
    "ids" text[] NOT NULL DEFAULT ('{}'::text[]),
    "uncounted" text[] NOT NULL DEFAULT ('{}'::text[]),
    "audience_space" text,
    "audience_owner_kind" text,
    "audience_owner_id" text,
    "audience_published" boolean,
    CONSTRAINT "vocabulary_units_owner_chk" CHECK (pg_catalog.num_nulls(document_id, memory_id, type_name) = 2 AND pg_catalog.num_nulls(document_id, page) IN (0, 2) AND pg_catalog.num_nulls(cluster_id, memory_id) IN (0, 2) AND pg_catalog.num_nulls(type_name, type_version) IN (0, 2) AND (page IS NULL OR page >= 0) AND (type_version IS NULL OR type_version >= 1)),
    CONSTRAINT "vocabulary_units_entries_chk" CHECK ((CASE WHEN pg_catalog.cardinality(entries) = 0 THEN true ELSE core.all_distinct(entries) AND core.all_match(entries, '^[1-3][A-Za-z0-9_-]+$', '[21,21]'::int4range) END) AND pg_catalog.cardinality(entries) <= 30000),
    CONSTRAINT "vocabulary_units_ids_chk" CHECK ((CASE WHEN pg_catalog.cardinality(ids) = 0 THEN true ELSE core.all_distinct(ids) AND core.all_match(ids, '^[0-9a-f]+$', '[16,16]'::int4range) END) AND pg_catalog.cardinality(ids) <= 512),
    CONSTRAINT "vocabulary_units_uncounted_chk" CHECK ((CASE WHEN pg_catalog.cardinality(uncounted) = 0 THEN true ELSE core.all_distinct(uncounted) AND core.all_match(uncounted, '^[1-3][A-Za-z0-9_-]+$', '[21,21]'::int4range) END) AND pg_catalog.cardinality(uncounted) <= 30000),
    CONSTRAINT "vocabulary_units_entries_list_ck" CHECK (pg_catalog.cardinality("entries") = 0 OR (pg_catalog.array_ndims("entries") = 1 AND pg_catalog.array_lower("entries", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "entries") = 0)),
    CONSTRAINT "vocabulary_units_ids_list_ck" CHECK (pg_catalog.cardinality("ids") = 0 OR (pg_catalog.array_ndims("ids") = 1 AND pg_catalog.array_lower("ids", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "ids") = 0)),
    CONSTRAINT "vocabulary_units_uncounted_list_ck" CHECK (pg_catalog.cardinality("uncounted") = 0 OR (pg_catalog.array_ndims("uncounted") = 1 AND pg_catalog.array_lower("uncounted", 1) = 1 AND pg_catalog.num_nulls(VARIADIC "uncounted") = 0)),
    CONSTRAINT "vocabulary_units_audience_chk" CHECK ((type_name IS NULL) = (audience_space IS NOT NULL) AND pg_catalog.num_nulls(audience_space, audience_owner_kind, audience_owner_id, audience_published) IN (0, 4) AND (memory_id IS NULL OR audience_space = cluster_id)),
    CONSTRAINT "vocabulary_units_audience_owner_kind_chk" CHECK (audience_owner_kind IN ('subject','app','app_end_user'))
);

CREATE TABLE "core"."written_as_one" (
    "project_id" text NOT NULL,
    "document_id" text NOT NULL,
    "version" integer NOT NULL,
    "long_form" text NOT NULL,
    "short_form" text NOT NULL,
    CONSTRAINT "written_as_one_pk" PRIMARY KEY ("project_id", "document_id", "long_form", "short_form"),
    CONSTRAINT "written_as_one_forms_chk" CHECK (version >= 1 AND long_form ~ '^\[(PERSON|ORGANIZATION|LOCATION)_[0-9a-f]{16}\]$' AND CASE WHEN short_form ~ '^\[(PERSON|ORGANIZATION|LOCATION)_[0-9a-f]{16}\]$' THEN pg_catalog.left(short_form, -18) = pg_catalog.left(long_form, -18) ELSE pg_catalog.char_length(short_form) BETWEEN 2 AND 10 AND short_form !~ '[\[\]\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff\u0000-\u001f\u007f-\u009f\u00ad\u034f\u0600-\u0605\u061c\u06dd\u070f\u0890\u0891\u08e2\u115f-\u1160\u17b4-\u17b5\u180b-\u180f\u200b-\u200f\u202a-\u202e\u2060-\u206f\u3164\ufe00-\ufe0f\uffa0\ufff0-\ufffb\U000110bd\U000110cd\U00013430-\U0001343f\U0001bca0-\U0001bca3\U0001d173-\U0001d17a\U000e0000-\U000e0fff]' END AND long_form <> short_form)
);

-- Indexes. An index enters with the query of this repository it serves and a test that pins its plan. A partial index
-- declared beside its leading column's own index leaves that index as it is.
CREATE UNIQUE INDEX "api_keys_token_hash_uk" ON "core"."api_keys" ("token_hash");
CREATE UNIQUE INDEX "api_keys_app_key_uk" ON "core"."api_keys" ("project_id", "app_id", "key_id");
CREATE UNIQUE INDEX "api_keys_app_key_lineage_uk" ON "core"."api_keys" ("project_id", "app_id", "key_id", "lineage_id");
CREATE UNIQUE INDEX "api_keys_replaces_uq" ON "core"."api_keys" ("replaces") WHERE replaces IS NOT NULL;
CREATE UNIQUE INDEX "api_keys_operation_uq" ON "core"."api_keys" ("held_by", "idempotency_key_digest");
CREATE INDEX "api_keys_project_held_by_idx" ON "core"."api_keys" ("project_id", "held_by", "created_at");
CREATE INDEX "api_keys_held_by_idx" ON "core"."api_keys" ("held_by");
CREATE INDEX "api_keys_lineage_idx" ON "core"."api_keys" ("project_id", "app_id", "lineage_id");
CREATE INDEX "api_keys_replaces_idx" ON "core"."api_keys" ("project_id", "app_id", "replaces") WHERE replaces IS NOT NULL;
CREATE UNIQUE INDEX "apps_project_app_uk" ON "core"."apps" ("project_id", "app_id");
CREATE UNIQUE INDEX "apps_operation_uq" ON "core"."apps" ("created_by", "idempotency_key_digest");
CREATE INDEX "audit_logs_action_idx" ON "core"."audit_logs" ("action");
CREATE INDEX "audit_logs_actor_id_idx" ON "core"."audit_logs" ("actor_id");
CREATE INDEX "audit_logs_occurred_at_idx" ON "core"."audit_logs" ("occurred_at");
CREATE INDEX "audit_logs_project_id_idx" ON "core"."audit_logs" ("project_id");
CREATE INDEX "audit_logs_target_collection_idx" ON "core"."audit_logs" ("target_collection");
CREATE INDEX "audit_logs_expires_at_idx" ON "core"."audit_logs" ("expires_at");
CREATE UNIQUE INDEX "authentication_sessions_token_hash_uk" ON "core"."authentication_sessions" ("token_hash");
CREATE INDEX "authentication_sessions_subject_idx" ON "core"."authentication_sessions" ("subject");
CREATE INDEX "authentication_sessions_expires_at_idx" ON "core"."authentication_sessions" ("expires_at");
CREATE INDEX "authentication_sessions_parent_idx" ON "core"."authentication_sessions" ("parent_session_id");
CREATE INDEX "authentication_sessions_refresh_family_idx" ON "core"."authentication_sessions" ("refresh_family_id");
CREATE INDEX "closing_grants_cluster_idx" ON "core"."closing_grants" ("project_id", "cluster_id");
CREATE UNIQUE INDEX "closing_grants_operation_uq" ON "core"."closing_grants" ("granted_by", "idempotency_key_digest");
CREATE INDEX "cluster_members_subject_idx" ON "core"."cluster_members" ("subject", "project_id", "cluster_id", "deleted_at");
CREATE INDEX "clusters_project_id_idx" ON "core"."clusters" ("project_id");
CREATE INDEX "clusters_deleted_idx" ON "core"."clusters" ("project_id") WHERE "deleted_at" IS NOT NULL;
CREATE UNIQUE INDEX "clusters_creation_uq" ON "core"."clusters" ("created_by", "creation_key_digest") WHERE "creation_key_digest" IS NOT NULL;
CREATE UNIQUE INDEX "conversation_messages_family_uq" ON "core"."conversation_messages" ("project_id", "cluster_id", "conversation_id", "family_id");
CREATE UNIQUE INDEX "conversation_messages_operation_uq" ON "core"."conversation_messages" ("actor_kind", "actor_id", "idempotency_key_digest") WHERE role = 'turn';
CREATE INDEX "conversation_messages_tier3_ns_idx" ON "core"."conversation_messages" ("project_id", "tier3_ns");
CREATE INDEX "conversation_messages_tags_idx" ON "core"."conversation_messages" USING gin ("tags") WHERE pg_catalog.cardinality("tags") > 0;
CREATE INDEX "conversation_messages_erasure_keys_idx" ON "core"."conversation_messages" USING gin ("erasure_keys") WHERE pg_catalog.cardinality("erasure_keys") > 0;
CREATE INDEX "conversation_messages_piece_keys_idx" ON "core"."conversation_messages" USING gin ("piece_keys") WHERE pg_catalog.cardinality("piece_keys") > 0;
CREATE INDEX "conversation_messages_source_writes_idx" ON "core"."conversation_messages" USING gin ("source_writes") WHERE pg_catalog.cardinality("source_writes") > 0;
CREATE INDEX "conversation_messages_source_versions_idx" ON "core"."conversation_messages" USING gin ("source_versions") WHERE pg_catalog.cardinality("source_versions") > 0;
CREATE INDEX "conversation_messages_source_facts_idx" ON "core"."conversation_messages" USING gin ("source_facts") WHERE pg_catalog.cardinality("source_facts") > 0;
CREATE INDEX "conversation_messages_source_types_idx" ON "core"."conversation_messages" USING gin ("source_types") WHERE pg_catalog.cardinality("source_types") > 0;
CREATE UNIQUE INDEX "conversations_operation_uq" ON "core"."conversations" ("actor_kind", "actor_id", "creation_key_digest");
CREATE INDEX "conversations_owner_idx" ON "core"."conversations" ("project_id", "owner_kind", "owner_id");
CREATE INDEX "deletion_audits_expires_at_idx" ON "core"."deletion_audits" ("expires_at");
CREATE INDEX "document_changes_window_idx" ON "core"."document_changes" ("project_id", "cluster_id", "ticket");
CREATE INDEX "document_changes_tombstone_idx" ON "core"."document_changes" ("changed_at") WHERE change = 'deleted';
CREATE UNIQUE INDEX "document_receipts_version_id_uq" ON "core"."document_receipts" ("project_id", "document_id", "version_id") WHERE "version_id" IS NOT NULL;
CREATE INDEX "documents_cluster_idx" ON "core"."documents" ("project_id", "cluster_id");
CREATE UNIQUE INDEX "documents_source_uq" ON "core"."documents" ("project_id", "cluster_id", "owner_kind", "owner_id", "source_doc");
CREATE UNIQUE INDEX "documents_version_uq" ON "core"."documents" ("project_id", "document_id", "version");
CREATE UNIQUE INDEX "documents_space_uq" ON "core"."documents" ("project_id", "document_id", "version", "space_key");
CREATE UNIQUE INDEX "documents_net_uq" ON "core"."documents" ("project_id", "cluster_id", "owner_kind", "owner_id", "document_id", "version", "source_fingerprint", "records_mark");
CREATE INDEX "documents_tags_idx" ON "core"."documents" USING gin ("tags") WHERE pg_catalog.cardinality("tags") > 0;
CREATE INDEX "documents_erasure_keys_idx" ON "core"."documents" USING gin ("erasure_keys") WHERE pg_catalog.cardinality("erasure_keys") > 0;
CREATE INDEX "documents_piece_keys_idx" ON "core"."documents" USING gin ("piece_keys") WHERE pg_catalog.cardinality("piece_keys") > 0;
CREATE INDEX "documents_brief_ns_idx" ON "core"."documents" ("project_id", "brief_ns");
CREATE INDEX "documents_masked_off_idx" ON "core"."documents" ("project_id") WHERE pg_catalog.cardinality(masked_off) > 0 AND withheld_at IS NULL;
CREATE INDEX "documents_replaces_idx" ON "core"."documents" ("project_id", "replaces_document") WHERE replaces_document IS NOT NULL;
CREATE INDEX "documents_not_read_whole_idx" ON "core"."documents" ("project_id", "cluster_id") WHERE CASE WHEN "records_residue" @> '{"unread": 0, "saturated": 0}'::pg_catalog.jsonb THEN 'whole' WHEN "records_residue" -> 'unread' <> "records_residue" -> 'sections' OR "records_residue" -> 'typesRefused' <> '{}'::pg_catalog.jsonb THEN 'short' END = 'short';
CREATE UNIQUE INDEX "enclave_wraps_root_in_service_uq" ON "core"."enclave_wraps" ("project_id", "key_id") WHERE "purpose" = 1;
CREATE UNIQUE INDEX "enclave_wraps_epoch_in_service_uq" ON "core"."enclave_wraps" ("project_id", "scope", "key_id") WHERE "purpose" = 2;
CREATE INDEX "enclave_wraps_key_id_idx" ON "core"."enclave_wraps" ("key_id", "project_id", "scope", "counter");
CREATE UNIQUE INDEX "end_users_operation_uq" ON "core"."end_users" ("project_id", "app_id", "idempotency_key_digest");
CREATE INDEX "end_users_deleted_idx" ON "core"."end_users" ("deleted_at", "end_user_id") WHERE deleted_at IS NOT NULL;
CREATE INDEX "entity_canonicals_kept_idx" ON "core"."entity_canonicals" ("project_id") WHERE sealed IS NOT NULL;
CREATE INDEX "entity_identity_known_idx" ON "core"."entity_identity" ("project_id", "created_at") WHERE entity_class = 'name' AND NOT parts_only;
CREATE INDEX "entity_values_identity_idx" ON "core"."entity_values" ("project_id", "entity_id");
CREATE INDEX "family_tier3_dictionaries_family_idx" ON "core"."family_tier3_dictionaries" ("project_id", "cluster_id", "memory_id");
CREATE INDEX "identity_links_other_idx" ON "core"."identity_links" ("project_id", "other_id");
CREATE INDEX "identity_operations_recorded_idx" ON "core"."identity_operations" ("project_id", "recorded_at");
CREATE INDEX "identity_roots_root_idx" ON "core"."identity_roots" ("project_id", "generation", "root_id");
CREATE INDEX "identity_steps_due_idx" ON "core"."identity_steps" ("available_at") WHERE requested > served;
CREATE INDEX "identity_steps_retiring_idx" ON "core"."identity_steps" ("project_id") WHERE deletion_ask IS NOT NULL;
CREATE INDEX "identity_steps_kept_owed_idx" ON "core"."identity_steps" ("project_id") WHERE kept_owed;
CREATE INDEX "identity_steps_retiring_due_idx" ON "core"."identity_steps" ("retire_due_at") WHERE retire_due_at IS NOT NULL;
CREATE INDEX "identity_vetoes_other_idx" ON "core"."identity_vetoes" ("project_id", "other_id");
CREATE INDEX "ingest_jobs_family_idx" ON "core"."ingest_jobs" ("project_id", "cluster_id", "memory_id", "enqueued_at");
CREATE INDEX "ingest_jobs_queued_idx" ON "core"."ingest_jobs" ("available_at", "enqueued_at", "job_id") WHERE state = 'queued';
CREATE INDEX "ingest_jobs_turn_idx" ON "core"."ingest_jobs" ("project_id", "available_at", "enqueued_at", "job_id") WHERE state = 'queued' AND kind = 'stage';
CREATE INDEX "ingest_jobs_first_turn_idx" ON "core"."ingest_jobs" ("project_id", "available_at", "enqueued_at", "job_id") WHERE state = 'queued' AND kind = 'stage' AND stage = 1;
CREATE INDEX "ingest_jobs_first_queued_idx" ON "core"."ingest_jobs" ("available_at", "enqueued_at", "job_id") WHERE state = 'queued' AND kind = 'stage' AND stage = 1;
CREATE INDEX "ingest_jobs_running_idx" ON "core"."ingest_jobs" ("lease_expires_at") WHERE state = 'running';
CREATE INDEX "ingest_jobs_finished_idx" ON "core"."ingest_jobs" ("finished_at") WHERE finished_at IS NOT NULL;
CREATE UNIQUE INDEX "ingest_jobs_operation_uq" ON "core"."ingest_jobs" ("actor_kind", "actor_id", "idempotency_key_digest");
CREATE INDEX "ingest_jobs_held_idx" ON "core"."ingest_jobs" ("project_id", "document_id", "available_at") WHERE state = 'held';
CREATE INDEX "ingest_jobs_document_idx" ON "core"."ingest_jobs" ("project_id", "document_id", "document_version") WHERE document_id IS NOT NULL;
CREATE INDEX "ingest_jobs_requests_idx" ON "core"."ingest_jobs" ("project_id", "job_id") WHERE request IS NOT NULL;
CREATE INDEX "ingest_jobs_writer_idx" ON "core"."ingest_jobs" ("project_id", "owner_kind", "owner_id");
CREATE INDEX "ingest_jobs_replaces_idx" ON "core"."ingest_jobs" ("project_id", "replaces_document") WHERE replaces_document IS NOT NULL;
CREATE UNIQUE INDEX "memories_space_uq" ON "core"."memories" ("space_key", "project_id", "cluster_id", "memory_id");
CREATE INDEX "memories_document_idx" ON "core"."memories" ("project_id", "document_id", "passage_ordinal") WHERE "document_id" IS NOT NULL;
CREATE INDEX "memories_tags_idx" ON "core"."memories" USING gin ("tags") WHERE pg_catalog.cardinality("tags") > 0;
CREATE INDEX "memories_erasure_keys_idx" ON "core"."memories" USING gin ("erasure_keys") WHERE pg_catalog.cardinality("erasure_keys") > 0;
CREATE INDEX "memories_piece_keys_idx" ON "core"."memories" USING gin ("piece_keys") WHERE pg_catalog.cardinality("piece_keys") > 0;
CREATE INDEX "memories_unit_words_idx" ON "core"."memories" ("project_id", "type_id", pg_catalog.md5(pg_catalog.regexp_replace((("unit_key") -> 2)::pg_catalog.text, '\[(PERSON|ORGANIZATION|LOCATION|EMAIL|PHONE|IDENTIFIER|DOMAIN)_[0-9a-f]{16}\]', '[]', 'g'))) WHERE "unit_key" IS NOT NULL;
CREATE INDEX "memories_tier3_ns_idx" ON "core"."memories" ("project_id", "tier3_ns");
CREATE INDEX "memories_cluster_id_idx" ON "core"."memories" ("cluster_id");
CREATE INDEX "memories_created_at_idx" ON "core"."memories" ("created_at");
CREATE INDEX "memories_deleted_at_idx" ON "core"."memories" ("deleted_at");
CREATE INDEX "memories_memory_id_idx" ON "core"."memories" ("memory_id");
CREATE INDEX "memories_memory_type_idx" ON "core"."memories" ("memory_type");
CREATE INDEX "memories_project_id_idx" ON "core"."memories" ("project_id");
CREATE INDEX "memories_space_publication_idx" ON "core"."memories" ("space_publication");
CREATE INDEX "memories_owner_id_idx" ON "core"."memories" ("owner_id");
CREATE INDEX "memory_ids_writer_idx" ON "core"."memory_ids" ("project_id", "owner_kind", "owner_id");
CREATE UNIQUE INDEX "memory_ids_published_from_uq" ON "core"."memory_ids" ("project_id", "cluster_id", "published_from") WHERE published_from IS NOT NULL;
CREATE INDEX "memory_ids_fact_idx" ON "core"."memory_ids" ("project_id", "cluster_id", "conversation_id", "turn_message") WHERE conversation_id IS NOT NULL;
CREATE UNIQUE INDEX "oauth_authorizations_state_uk" ON "core"."oauth_authorizations" ("state_hash");
CREATE UNIQUE INDEX "oauth_authorizations_consent_uk" ON "core"."oauth_authorizations" ("consent_token_hash");
CREATE INDEX "oauth_authorizations_expires_at_idx" ON "core"."oauth_authorizations" ("expires_at");
CREATE INDEX "oauth_codes_refresh_family_idx" ON "core"."oauth_codes" ("refresh_family_id");
CREATE INDEX "oauth_codes_unconsumed_subject_idx" ON "core"."oauth_codes" ("subject") WHERE "consumed_at" IS NULL;
CREATE INDEX "oauth_codes_unconsumed_expires_at_idx" ON "core"."oauth_codes" ("expires_at") WHERE "consumed_at" IS NULL;
CREATE INDEX "oauth_refresh_families_subject_idx" ON "core"."oauth_refresh_families" ("subject");
CREATE INDEX "oauth_refresh_families_expires_at_idx" ON "core"."oauth_refresh_families" ("expires_at");
CREATE INDEX "oauth_refresh_tokens_family_idx" ON "core"."oauth_refresh_tokens" ("refresh_family_id");
CREATE INDEX "passage_lexicon_embedding_hnsw" ON "core"."passage_lexicon" USING hnsw (("embedding"::extensions.halfvec(1536)) extensions.halfvec_cosine_ops) WHERE "embedding" IS NOT NULL;
CREATE UNIQUE INDEX "passages_space_uq" ON "core"."passages" ("space_key", "project_id", "document_id", "ordinal");
CREATE INDEX "passages_version_idx" ON "core"."passages" ("project_id", "document_id", "version");
CREATE INDEX "passages_tier3_ns_idx" ON "core"."passages" ("project_id", "tier3_ns");
CREATE INDEX "passages_tags_idx" ON "core"."passages" USING gin ("tags") WHERE pg_catalog.cardinality("tags") > 0;
CREATE INDEX "passages_erasure_keys_idx" ON "core"."passages" USING gin ("erasure_keys") WHERE pg_catalog.cardinality("erasure_keys") > 0;
CREATE INDEX "passages_piece_keys_idx" ON "core"."passages" USING gin ("piece_keys") WHERE pg_catalog.cardinality("piece_keys") > 0;
CREATE INDEX "passages_copied_from_idx" ON "core"."passages" USING gin ("copied_from") WHERE pg_catalog.cardinality("copied_from") > 0;
CREATE UNIQUE INDEX "person_erasures_operation_uq" ON "core"."person_erasures" ("project_id", "confirmed_by", "idempotency_key_digest");
CREATE INDEX "person_erasures_pending_idx" ON "core"."person_erasures" ("project_id", "confirmed_at", "erasure_id") WHERE finished_at IS NULL;
CREATE UNIQUE INDEX "person_requests_asked_uq" ON "core"."person_requests" ("project_id", "asked_digest");
CREATE INDEX "person_requests_open_idx" ON "core"."person_requests" ("project_id", "asked_at", "request_id") WHERE state = 'open';
CREATE INDEX "person_requests_writer_idx" ON "core"."person_requests" ("project_id", "owner_kind", "owner_id");
CREATE INDEX "project_admins_project_id_idx" ON "core"."project_admins" ("project_id");
CREATE INDEX "project_admins_subject_idx" ON "core"."project_admins" ("subject");
CREATE UNIQUE INDEX "projects_incarnation_uk" ON "core"."projects" ("incarnation_id");
CREATE INDEX "projects_created_at_idx" ON "core"."projects" ("created_at");
CREATE INDEX "projects_owner_id_idx" ON "core"."projects" ("owner_id");
CREATE INDEX "projects_status_idx" ON "core"."projects" ("status");
CREATE UNIQUE INDEX "projects_creation_uq" ON "core"."projects" ("created_by", "creation_key_digest") WHERE "creation_key_digest" IS NOT NULL;
CREATE INDEX "record_participants_participant_idx" ON "core"."record_participants" ("project_id", "participant");
CREATE UNIQUE INDEX "record_types_id_uq" ON "core"."record_types" ("project_id", "type_id", "version");
CREATE INDEX "record_types_created_by_idx" ON "core"."record_types" ("project_id", "created_by_kind", "created_by") WHERE "created_by" IS NOT NULL;
CREATE INDEX "record_vectors_embedding_hnsw" ON "core"."record_vectors" USING hnsw (("embedding"::extensions.halfvec(1536)) extensions.halfvec_cosine_ops) WHERE "embedding" IS NOT NULL;
CREATE INDEX "release_audits_expires_at_idx" ON "core"."release_audits" ("expires_at");
CREATE INDEX "release_audits_project_ref_idx" ON "core"."release_audits" ("project_ref");
CREATE INDEX "seen_together_entity_idx" ON "core"."seen_together" ("project_id", "entity_id");
CREATE INDEX "table_lines_passage_idx" ON "core"."table_lines" ("project_id", "document_id", "ordinal");
CREATE INDEX "tier3_namespaces_family_idx" ON "core"."tier3_namespaces" ("project_id", "cluster_id", "memory_id");
CREATE INDEX "tier3_namespaces_sources_idx" ON "core"."tier3_namespaces" USING gin ("sources") WHERE pg_catalog.cardinality("sources") > 0;
CREATE INDEX "upkeep_asks_due_idx" ON "core"."upkeep_asks" ("available_at") WHERE asked > served OR kind = 'index';
CREATE INDEX "url_writings_writing_idx" ON "core"."url_writings" ("project_id", "writing_id");
CREATE INDEX "url_writings_stands_for_idx" ON "core"."url_writings" ("project_id", "stands_for");
CREATE UNIQUE INDEX "vocabulary_units_document_uq" ON "core"."vocabulary_units" ("project_id", "document_id", "page") WHERE "document_id" IS NOT NULL;
CREATE UNIQUE INDEX "vocabulary_units_record_uq" ON "core"."vocabulary_units" ("project_id", "cluster_id", "memory_id") WHERE "memory_id" IS NOT NULL;
CREATE UNIQUE INDEX "vocabulary_units_type_uq" ON "core"."vocabulary_units" ("project_id", "type_name", "type_version") WHERE "type_name" IS NOT NULL;
CREATE INDEX "vocabulary_units_project_idx" ON "core"."vocabulary_units" ("project_id");
CREATE INDEX "written_as_one_version_idx" ON "core"."written_as_one" ("project_id", "document_id", "version");
CREATE INDEX "written_as_one_long_idx" ON "core"."written_as_one" ("project_id", "long_form");
CREATE INDEX "written_as_one_short_idx" ON "core"."written_as_one" ("project_id", "short_form");

-- Statistics. ANALYZE keeps a sample of a column's values in pg_statistic, past their rows' deletion and for every reader of
-- the table: a column whose values no sample may hold (services/core/src/schema/columns.ts, SAMPLED_KINDS) has its target 0,
-- and so has an index's key that reads one; a Space's leaves take their parents' (services/core/db/space_lexicon.sql).
ALTER TABLE "core"."api_keys" ALTER COLUMN "client_key_jwk" SET STATISTICS 0, ALTER COLUMN "name" SET STATISTICS 0, ALTER COLUMN "held_by" SET STATISTICS 0;
ALTER TABLE "core"."apps" ALTER COLUMN "name" SET STATISTICS 0, ALTER COLUMN "mcp_client_id" SET STATISTICS 0, ALTER COLUMN "created_by" SET STATISTICS 0, ALTER COLUMN "deleted_by" SET STATISTICS 0;
ALTER TABLE "core"."audit_logs" ALTER COLUMN "actor_id" SET STATISTICS 0, ALTER COLUMN "target_doc_path" SET STATISTICS 0;
ALTER TABLE "core"."authentication_barriers" ALTER COLUMN "subject" SET STATISTICS 0;
ALTER TABLE "core"."authentication_sessions" ALTER COLUMN "subject" SET STATISTICS 0, ALTER COLUMN "client_key_jwk" SET STATISTICS 0, ALTER COLUMN "previous_key_jwk" SET STATISTICS 0;
ALTER TABLE "core"."closing_grants" ALTER COLUMN "granted_by" SET STATISTICS 0;
ALTER TABLE "core"."cluster_members" ALTER COLUMN "subject" SET STATISTICS 0, ALTER COLUMN "added_by" SET STATISTICS 0, ALTER COLUMN "deleted_by" SET STATISTICS 0;
ALTER TABLE "core"."clusters" ALTER COLUMN "cluster_name" SET STATISTICS 0, ALTER COLUMN "description" SET STATISTICS 0, ALTER COLUMN "created_by" SET STATISTICS 0;
ALTER TABLE "core"."conversation_messages" ALTER COLUMN "actor_id" SET STATISTICS 0, ALTER COLUMN "text" SET STATISTICS 0, ALTER COLUMN "entries" SET STATISTICS 0, ALTER COLUMN "tags" SET STATISTICS 0, ALTER COLUMN "erasure_keys" SET STATISTICS 0, ALTER COLUMN "piece_keys" SET STATISTICS 0, ALTER COLUMN "mention_lookup" SET STATISTICS 0, ALTER COLUMN "value_subjects" SET STATISTICS 0, ALTER COLUMN "answer" SET STATISTICS 0, ALTER COLUMN "results" SET STATISTICS 0, ALTER COLUMN "released" SET STATISTICS 0;
ALTER TABLE "core"."conversations" ALTER COLUMN "actor_id" SET STATISTICS 0, ALTER COLUMN "owner_id" SET STATISTICS 0;
ALTER TABLE "core"."creation_receipts" ALTER COLUMN "created_by" SET STATISTICS 0;
ALTER TABLE "core"."deletion_audits" ALTER COLUMN "actor_id" SET STATISTICS 0;
ALTER TABLE "core"."document_changes" ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "space_publication" SET STATISTICS 0;
ALTER TABLE "core"."documents" ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "session_known" SET STATISTICS 0, ALTER COLUMN "space_publication" SET STATISTICS 0, ALTER COLUMN "brief" SET STATISTICS 0, ALTER COLUMN "typed_records" SET STATISTICS 0, ALTER COLUMN "document_period" SET STATISTICS 0, ALTER COLUMN "document_period_label" SET STATISTICS 0, ALTER COLUMN "issued" SET STATISTICS 0, ALTER COLUMN "tags" SET STATISTICS 0, ALTER COLUMN "erasure_keys" SET STATISTICS 0, ALTER COLUMN "piece_keys" SET STATISTICS 0, ALTER COLUMN "value_subjects" SET STATISTICS 0, ALTER COLUMN "personal_tags" SET STATISTICS 0, ALTER COLUMN "stated_day" SET STATISTICS 0;
ALTER TABLE "core"."enclave_wraps" ALTER COLUMN "ciphertext" SET STATISTICS 0;
ALTER TABLE "core"."end_users" ALTER COLUMN "end_user_id" SET STATISTICS 0;
ALTER TABLE "core"."entity_canonicals" ALTER COLUMN "entity_id" SET STATISTICS 0, ALTER COLUMN "sealed" SET STATISTICS 0;
ALTER TABLE "core"."entity_identity" ALTER COLUMN "entity_id" SET STATISTICS 0, ALTER COLUMN "commitment" SET STATISTICS 0, ALTER COLUMN "word_keys" SET STATISTICS 0;
ALTER TABLE "core"."entity_values" ALTER COLUMN "entity_id" SET STATISTICS 0, ALTER COLUMN "ciphertext" SET STATISTICS 0;
ALTER TABLE "core"."family_tier3_dictionaries" ALTER COLUMN "ciphertext" SET STATISTICS 0;
ALTER TABLE "core"."identity_generations" ALTER COLUMN "inputs_fingerprint" SET STATISTICS 0, ALTER COLUMN "state" SET STATISTICS 0;
ALTER TABLE "core"."identity_judgments" ALTER COLUMN "key" SET STATISTICS 0, ALTER COLUMN "sealed" SET STATISTICS 0;
ALTER TABLE "core"."identity_keys" ALTER COLUMN "key" SET STATISTICS 0, ALTER COLUMN "sealed" SET STATISTICS 0;
ALTER TABLE "core"."identity_links" ALTER COLUMN "entity_id" SET STATISTICS 0, ALTER COLUMN "other_id" SET STATISTICS 0, ALTER COLUMN "linked_by" SET STATISTICS 0;
ALTER TABLE "core"."identity_names" ALTER COLUMN "key" SET STATISTICS 0, ALTER COLUMN "entity_id" SET STATISTICS 0;
ALTER TABLE "core"."identity_operations" ALTER COLUMN "said_by" SET STATISTICS 0, ALTER COLUMN "request_fingerprint" SET STATISTICS 0, ALTER COLUMN "outcome" SET STATISTICS 0;
ALTER TABLE "core"."identity_proposals" ALTER COLUMN "key" SET STATISTICS 0, ALTER COLUMN "sealed" SET STATISTICS 0;
ALTER TABLE "core"."identity_roots" ALTER COLUMN "entity_id" SET STATISTICS 0, ALTER COLUMN "root_id" SET STATISTICS 0;
ALTER TABLE "core"."identity_vetoes" ALTER COLUMN "entity_id" SET STATISTICS 0, ALTER COLUMN "other_id" SET STATISTICS 0, ALTER COLUMN "vetoed_by" SET STATISTICS 0;
ALTER TABLE "core"."ingest_jobs" ALTER COLUMN "actor_id" SET STATISTICS 0, ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "request" SET STATISTICS 0, ALTER COLUMN "type_map" SET STATISTICS 0, ALTER COLUMN "sealed" SET STATISTICS 0;
ALTER TABLE "core"."logout_epochs" ALTER COLUMN "subject" SET STATISTICS 0;
ALTER TABLE "core"."memories" ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "memory_type" SET STATISTICS 0, ALTER COLUMN "content" SET STATISTICS 0, ALTER COLUMN "entity_anchors" SET STATISTICS 0, ALTER COLUMN "space_publication" SET STATISTICS 0, ALTER COLUMN "extracted_fields" SET STATISTICS 0, ALTER COLUMN "deleted_by" SET STATISTICS 0, ALTER COLUMN "evidence" SET STATISTICS 0, ALTER COLUMN "event_period" SET STATISTICS 0, ALTER COLUMN "event_period_label" SET STATISTICS 0, ALTER COLUMN "unit_key" SET STATISTICS 0, ALTER COLUMN "value_subjects" SET STATISTICS 0, ALTER COLUMN "tags" SET STATISTICS 0, ALTER COLUMN "erasure_keys" SET STATISTICS 0, ALTER COLUMN "piece_keys" SET STATISTICS 0, ALTER COLUMN "mark_fields" SET STATISTICS 0;
ALTER INDEX "core"."memories_unit_words_idx" ALTER COLUMN 3 SET STATISTICS 0;
ALTER TABLE "core"."memory_ids" ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "published_by_id" SET STATISTICS 0;
ALTER TABLE "core"."oauth_authorizations" ALTER COLUMN "client_id" SET STATISTICS 0, ALTER COLUMN "client_name" SET STATISTICS 0, ALTER COLUMN "redirect_uri" SET STATISTICS 0, ALTER COLUMN "provider_code_verifier" SET STATISTICS 0, ALTER COLUMN "provider_nonce" SET STATISTICS 0, ALTER COLUMN "subject" SET STATISTICS 0;
ALTER TABLE "core"."oauth_codes" ALTER COLUMN "subject" SET STATISTICS 0, ALTER COLUMN "client_id" SET STATISTICS 0, ALTER COLUMN "redirect_uri" SET STATISTICS 0;
ALTER TABLE "core"."oauth_refresh_families" ALTER COLUMN "subject" SET STATISTICS 0, ALTER COLUMN "client_id" SET STATISTICS 0;
ALTER TABLE "core"."passage_lexicon" ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "space_publication" SET STATISTICS 0, ALTER COLUMN "lexicon" SET STATISTICS 0, ALTER COLUMN "embedding" SET STATISTICS 0;
ALTER INDEX "core"."passage_lexicon_embedding_hnsw" ALTER COLUMN 1 SET STATISTICS 0;
ALTER TABLE "core"."passages" ALTER COLUMN "text" SET STATISTICS 0, ALTER COLUMN "tags" SET STATISTICS 0, ALTER COLUMN "erasure_keys" SET STATISTICS 0, ALTER COLUMN "piece_keys" SET STATISTICS 0, ALTER COLUMN "value_subjects" SET STATISTICS 0, ALTER COLUMN "mention_lookup" SET STATISTICS 0, ALTER COLUMN "personal_tags" SET STATISTICS 0, ALTER COLUMN "copied_from" SET STATISTICS 0, ALTER COLUMN "copied_as" SET STATISTICS 0;
ALTER TABLE "core"."person_erasures" ALTER COLUMN "identity" SET STATISTICS 0, ALTER COLUMN "identities" SET STATISTICS 0, ALTER COLUMN "account" SET STATISTICS 0, ALTER COLUMN "handles" SET STATISTICS 0, ALTER COLUMN "report" SET STATISTICS 0, ALTER COLUMN "confirmed_by" SET STATISTICS 0, ALTER COLUMN "request_fingerprint" SET STATISTICS 0;
ALTER TABLE "core"."person_requests" ALTER COLUMN "identity" SET STATISTICS 0, ALTER COLUMN "other" SET STATISTICS 0, ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "asked_digest" SET STATISTICS 0, ALTER COLUMN "closed_by" SET STATISTICS 0;
ALTER TABLE "core"."project_admins" ALTER COLUMN "subject" SET STATISTICS 0, ALTER COLUMN "granted_by" SET STATISTICS 0, ALTER COLUMN "revoked_by" SET STATISTICS 0;
ALTER TABLE "core"."projects" ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "project_name" SET STATISTICS 0, ALTER COLUMN "created_by" SET STATISTICS 0;
ALTER TABLE "core"."record_participants" ALTER COLUMN "participant" SET STATISTICS 0, ALTER COLUMN "role" SET STATISTICS 0, ALTER COLUMN "role_period" SET STATISTICS 0, ALTER COLUMN "role_period_label" SET STATISTICS 0;
ALTER TABLE "core"."record_types" ALTER COLUMN "type_name" SET STATISTICS 0, ALTER COLUMN "standard" SET STATISTICS 0, ALTER COLUMN "description" SET STATISTICS 0, ALTER COLUMN "fields" SET STATISTICS 0, ALTER COLUMN "unit_key" SET STATISTICS 0, ALTER COLUMN "personal_values" SET STATISTICS 0, ALTER COLUMN "period" SET STATISTICS 0, ALTER COLUMN "subject" SET STATISTICS 0, ALTER COLUMN "reference" SET STATISTICS 0, ALTER COLUMN "created_by" SET STATISTICS 0;
ALTER TABLE "core"."record_vectors" ALTER COLUMN "embedding" SET STATISTICS 0;
ALTER INDEX "core"."record_vectors_embedding_hnsw" ALTER COLUMN 1 SET STATISTICS 0;
ALTER TABLE "core"."release_audits" ALTER COLUMN "actor_id" SET STATISTICS 0, ALTER COLUMN "released_to" SET STATISTICS 0, ALTER COLUMN "tags" SET STATISTICS 0;
ALTER TABLE "core"."retiring_identities" ALTER COLUMN "identity_id" SET STATISTICS 0;
ALTER TABLE "core"."seen_together" ALTER COLUMN "entity_id" SET STATISTICS 0;
ALTER TABLE "core"."table_lines" ALTER COLUMN "cells" SET STATISTICS 0;
ALTER TABLE "core"."url_writings" ALTER COLUMN "writing_id" SET STATISTICS 0, ALTER COLUMN "stands_for" SET STATISTICS 0;
ALTER TABLE "core"."users" ALTER COLUMN "subject" SET STATISTICS 0;
ALTER TABLE "core"."vocabulary_counts" ALTER COLUMN "owner_id" SET STATISTICS 0, ALTER COLUMN "value" SET STATISTICS 0;
ALTER TABLE "core"."vocabulary_parts" ALTER COLUMN "owner_id" SET STATISTICS 0;
ALTER TABLE "core"."vocabulary_units" ALTER COLUMN "type_name" SET STATISTICS 0, ALTER COLUMN "entries" SET STATISTICS 0, ALTER COLUMN "ids" SET STATISTICS 0, ALTER COLUMN "uncounted" SET STATISTICS 0, ALTER COLUMN "audience_owner_id" SET STATISTICS 0;
ALTER TABLE "core"."written_as_one" ALTER COLUMN "long_form" SET STATISTICS 0, ALTER COLUMN "short_form" SET STATISTICS 0;

-- Foreign keys, applied after every table and index exists so load order is irrelevant.
ALTER TABLE "core"."api_keys" ADD CONSTRAINT "api_keys_app_fk"
    FOREIGN KEY ("project_id", "app_id")
    REFERENCES "core"."apps" ("project_id", "app_id") ON DELETE CASCADE;
ALTER TABLE "core"."api_keys" ADD CONSTRAINT "api_keys_held_by_fk"
    FOREIGN KEY ("held_by")
    REFERENCES "core"."users" ("subject") ON DELETE RESTRICT;
ALTER TABLE "core"."api_keys" ADD CONSTRAINT "api_keys_lineage_fk"
    FOREIGN KEY ("project_id", "app_id", "lineage_id")
    REFERENCES "core"."api_keys" ("project_id", "app_id", "key_id") ON DELETE CASCADE;
ALTER TABLE "core"."api_keys" ADD CONSTRAINT "api_keys_replaces_fk"
    FOREIGN KEY ("project_id", "app_id", "replaces", "lineage_id")
    REFERENCES "core"."api_keys" ("project_id", "app_id", "key_id", "lineage_id") ON DELETE CASCADE;
ALTER TABLE "core"."apps" ADD CONSTRAINT "apps_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."audit_logs" ADD CONSTRAINT "audit_logs_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."authentication_sessions" ADD CONSTRAINT "authentication_sessions_parent_fk"
    FOREIGN KEY ("parent_session_id")
    REFERENCES "core"."authentication_sessions" ("session_id") ON DELETE CASCADE;
ALTER TABLE "core"."authentication_sessions" ADD CONSTRAINT "authentication_sessions_refresh_family_fk"
    FOREIGN KEY ("refresh_family_id")
    REFERENCES "core"."oauth_refresh_families" ("refresh_family_id") ON DELETE CASCADE;
ALTER TABLE "core"."closing_grants" ADD CONSTRAINT "closing_grants_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."closing_grants" ADD CONSTRAINT "closing_grants_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."cluster_members" ADD CONSTRAINT "cluster_members_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."cluster_members" ADD CONSTRAINT "cluster_members_subject_fk"
    FOREIGN KEY ("subject")
    REFERENCES "core"."users" ("subject") ON DELETE RESTRICT;
ALTER TABLE "core"."clusters" ADD CONSTRAINT "clusters_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."conversation_messages" ADD CONSTRAINT "conversation_messages_conversation_fk"
    FOREIGN KEY ("project_id", "cluster_id", "conversation_id")
    REFERENCES "core"."conversations" ("project_id", "cluster_id", "conversation_id") ON DELETE CASCADE;
ALTER TABLE "core"."conversations" ADD CONSTRAINT "conversations_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."deletion_counters" ADD CONSTRAINT "deletion_counters_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."document_changes" ADD CONSTRAINT "document_changes_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."document_fences" ADD CONSTRAINT "document_fences_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."document_receipts" ADD CONSTRAINT "document_receipts_document_fk"
    FOREIGN KEY ("project_id", "document_id")
    REFERENCES "core"."documents" ("project_id", "document_id") ON DELETE CASCADE;
ALTER TABLE "core"."documents" ADD CONSTRAINT "documents_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."enclave_wraps" ADD CONSTRAINT "enclave_wraps_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."enclave_wraps" ADD CONSTRAINT "enclave_wraps_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."end_users" ADD CONSTRAINT "end_users_app_fk"
    FOREIGN KEY ("project_id", "app_id")
    REFERENCES "core"."apps" ("project_id", "app_id") ON DELETE CASCADE;
ALTER TABLE "core"."entity_canonicals" ADD CONSTRAINT "entity_canonicals_identity_fk"
    FOREIGN KEY ("project_id", "entity_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."entity_identity" ADD CONSTRAINT "entity_identity_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."entity_values" ADD CONSTRAINT "entity_values_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."entity_values" ADD CONSTRAINT "entity_values_identity_fk"
    FOREIGN KEY ("project_id", "entity_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."erasure_marks" ADD CONSTRAINT "erasure_marks_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."exit_switches" ADD CONSTRAINT "exit_switches_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."family_tier3_dictionaries" ADD CONSTRAINT "family_tier3_dictionaries_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."family_tier3_dictionaries" ADD CONSTRAINT "family_tier3_dictionaries_ns_fk"
    FOREIGN KEY ("project_id", "ns")
    REFERENCES "core"."tier3_namespaces" ("project_id", "ns") ON DELETE CASCADE;
ALTER TABLE "core"."identity_generations" ADD CONSTRAINT "identity_generations_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_judgments" ADD CONSTRAINT "identity_judgments_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_keys" ADD CONSTRAINT "identity_keys_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_links" ADD CONSTRAINT "identity_links_entity_fk"
    FOREIGN KEY ("project_id", "entity_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_links" ADD CONSTRAINT "identity_links_other_fk"
    FOREIGN KEY ("project_id", "other_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_names" ADD CONSTRAINT "identity_names_entity_fk"
    FOREIGN KEY ("project_id", "entity_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_names" ADD CONSTRAINT "identity_names_generation_fk"
    FOREIGN KEY ("project_id", "generation")
    REFERENCES "core"."identity_generations" ("project_id", "generation") ON DELETE CASCADE;
ALTER TABLE "core"."identity_operations" ADD CONSTRAINT "identity_operations_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_proposals" ADD CONSTRAINT "identity_proposals_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_roots" ADD CONSTRAINT "identity_roots_entity_fk"
    FOREIGN KEY ("project_id", "entity_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_roots" ADD CONSTRAINT "identity_roots_generation_fk"
    FOREIGN KEY ("project_id", "generation")
    REFERENCES "core"."identity_generations" ("project_id", "generation") ON DELETE CASCADE;
ALTER TABLE "core"."identity_roots" ADD CONSTRAINT "identity_roots_root_fk"
    FOREIGN KEY ("project_id", "root_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_steps" ADD CONSTRAINT "identity_steps_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_vetoes" ADD CONSTRAINT "identity_vetoes_entity_fk"
    FOREIGN KEY ("project_id", "entity_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."identity_vetoes" ADD CONSTRAINT "identity_vetoes_other_fk"
    FOREIGN KEY ("project_id", "other_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."ingest_jobs" ADD CONSTRAINT "ingest_jobs_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."memories" ADD CONSTRAINT "memories_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."memories" ADD CONSTRAINT "memories_passage_fk"
    FOREIGN KEY ("project_id", "document_id", "passage_ordinal")
    REFERENCES "core"."passages" ("project_id", "document_id", "ordinal") ON DELETE CASCADE;
ALTER TABLE "core"."memory_ids" ADD CONSTRAINT "memory_ids_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."oauth_codes" ADD CONSTRAINT "oauth_codes_refresh_family_fk"
    FOREIGN KEY ("refresh_family_id")
    REFERENCES "core"."oauth_refresh_families" ("refresh_family_id") ON DELETE CASCADE;
ALTER TABLE "core"."oauth_refresh_tokens" ADD CONSTRAINT "oauth_refresh_tokens_family_fk"
    FOREIGN KEY ("refresh_family_id")
    REFERENCES "core"."oauth_refresh_families" ("refresh_family_id") ON DELETE CASCADE;
ALTER TABLE "core"."overtaken_versions" ADD CONSTRAINT "overtaken_versions_document_fk"
    FOREIGN KEY ("project_id", "document_id")
    REFERENCES "core"."documents" ("project_id", "document_id") ON DELETE CASCADE;
ALTER TABLE "core"."passage_lexicon" ADD CONSTRAINT "passage_lexicon_passage_fk"
    FOREIGN KEY ("space_key", "project_id", "document_id", "ordinal")
    REFERENCES "core"."passages" ("space_key", "project_id", "document_id", "ordinal") ON DELETE CASCADE;
ALTER TABLE "core"."person_erasures" ADD CONSTRAINT "person_erasures_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."person_requests" ADD CONSTRAINT "person_requests_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."project_admins" ADD CONSTRAINT "project_admins_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."project_admins" ADD CONSTRAINT "project_admins_subject_fk"
    FOREIGN KEY ("subject")
    REFERENCES "core"."users" ("subject") ON DELETE RESTRICT;
ALTER TABLE "core"."projects" ADD CONSTRAINT "projects_owner_fk"
    FOREIGN KEY ("owner_id")
    REFERENCES "core"."users" ("subject") ON DELETE RESTRICT;
ALTER TABLE "core"."received_pages" ADD CONSTRAINT "received_pages_document_fk"
    FOREIGN KEY ("project_id", "document_id")
    REFERENCES "core"."documents" ("project_id", "document_id") ON DELETE CASCADE;
ALTER TABLE "core"."record_participants" ADD CONSTRAINT "record_participants_record_fk"
    FOREIGN KEY ("project_id", "cluster_id", "memory_id")
    REFERENCES "core"."memories" ("project_id", "cluster_id", "memory_id") ON DELETE CASCADE;
ALTER TABLE "core"."record_types" ADD CONSTRAINT "record_types_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."record_vectors" ADD CONSTRAINT "record_vectors_record_fk"
    FOREIGN KEY ("space_key", "project_id", "cluster_id", "memory_id")
    REFERENCES "core"."memories" ("space_key", "project_id", "cluster_id", "memory_id") ON DELETE CASCADE;
ALTER TABLE "core"."retiring_identities" ADD CONSTRAINT "retiring_identities_step_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."identity_steps" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."seen_together" ADD CONSTRAINT "seen_together_entity_fk"
    FOREIGN KEY ("project_id", "entity_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."seen_together" ADD CONSTRAINT "seen_together_ns_fk"
    FOREIGN KEY ("project_id", "ns")
    REFERENCES "core"."tier3_namespaces" ("project_id", "ns") ON DELETE CASCADE;
ALTER TABLE "core"."table_lines" ADD CONSTRAINT "table_lines_passage_fk"
    FOREIGN KEY ("project_id", "document_id", "ordinal")
    REFERENCES "core"."passages" ("project_id", "document_id", "ordinal") ON DELETE CASCADE;
ALTER TABLE "core"."tier3_namespaces" ADD CONSTRAINT "tier3_namespaces_cluster_fk"
    FOREIGN KEY ("project_id", "cluster_id")
    REFERENCES "core"."clusters" ("project_id", "cluster_id") ON DELETE CASCADE;
ALTER TABLE "core"."tier3_namespaces" ADD CONSTRAINT "tier3_namespaces_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."url_writings" ADD CONSTRAINT "url_writings_ns_fk"
    FOREIGN KEY ("project_id", "ns")
    REFERENCES "core"."tier3_namespaces" ("project_id", "ns") ON DELETE CASCADE;
ALTER TABLE "core"."url_writings" ADD CONSTRAINT "url_writings_stands_for_fk"
    FOREIGN KEY ("project_id", "stands_for")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."url_writings" ADD CONSTRAINT "url_writings_writing_fk"
    FOREIGN KEY ("project_id", "writing_id")
    REFERENCES "core"."entity_identity" ("project_id", "entity_id") ON DELETE CASCADE;
ALTER TABLE "core"."vocabulary_counts" ADD CONSTRAINT "vocabulary_counts_part_fk"
    FOREIGN KEY ("project_id", "kind", "space_id", "owner_kind", "owner_id")
    REFERENCES "core"."vocabulary_parts" ("project_id", "kind", "space_id", "owner_kind", "owner_id") ON DELETE CASCADE;
ALTER TABLE "core"."vocabulary_parts" ADD CONSTRAINT "vocabulary_parts_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."vocabulary_units" ADD CONSTRAINT "vocabulary_units_document_fk"
    FOREIGN KEY ("project_id", "document_id")
    REFERENCES "core"."documents" ("project_id", "document_id") ON DELETE CASCADE;
ALTER TABLE "core"."vocabulary_units" ADD CONSTRAINT "vocabulary_units_project_fk"
    FOREIGN KEY ("project_id")
    REFERENCES "core"."projects" ("project_id") ON DELETE CASCADE;
ALTER TABLE "core"."vocabulary_units" ADD CONSTRAINT "vocabulary_units_record_fk"
    FOREIGN KEY ("project_id", "cluster_id", "memory_id")
    REFERENCES "core"."memories" ("project_id", "cluster_id", "memory_id") ON DELETE CASCADE;
ALTER TABLE "core"."vocabulary_units" ADD CONSTRAINT "vocabulary_units_type_fk"
    FOREIGN KEY ("project_id", "type_name", "type_version")
    REFERENCES "core"."record_types" ("project_id", "type_name", "version") ON DELETE CASCADE;

-- Deferred foreign keys: checked at COMMIT, not per statement; each note says why.
-- DEFERRABLE: a message's write's namespace is not retired from under it, checked at COMMIT, as a memory's: a Space's or a project's cascade takes the namespaces and the messages in one statement, in an order nothing declares. NO ACTION: retiring a namespace a message still names fails at COMMIT.
ALTER TABLE "core"."conversation_messages" ADD CONSTRAINT "conversation_messages_tier3_ns_fk"
    FOREIGN KEY ("project_id", "tier3_ns")
    REFERENCES "core"."tier3_namespaces" ("project_id", "ns")
    DEFERRABLE INITIALLY DEFERRED;
-- DEFERRABLE, as memories_tier3_ns_fk: the derived write a brief names, whose dictionary holds its forms, is not retired from under it, checked at COMMIT, because a project's or a Space's row deleted with rows of it left takes the namespaces and the documents in one statement, through cascades whose triggers Postgres fires in an order nothing declared holds (tools/db/deletes.sql). A document of no brief names none, and MATCH SIMPLE checks nothing then. NO ACTION: retiring a namespace a brief still names fails at COMMIT; a retirement deletes only the namespaces no row names.
ALTER TABLE "core"."documents" ADD CONSTRAINT "documents_brief_ns_fk"
    FOREIGN KEY ("project_id", "brief_ns")
    REFERENCES "core"."tier3_namespaces" ("project_id", "ns")
    DEFERRABLE INITIALLY DEFERRED;
-- DEFERRABLE, the net of a document's commit: a record of a document is of its Space, its writer, the version a reader sees, the source that version's first stage stored, and that version's stage 3 under the erasure mark the stage named (documents.records_mark), checked at COMMIT, so a record of a replaced version, of another source or of no stage 3 cannot commit, nor one written in a stage 3's transaction whose transition the mark refused (sealedIngestFacts.ts, erasureMarkHeld); a record written later, by a transaction that moves no document, names a stage 3 already committed and is held by no mark: the writer writes none. A record of no document names none, and is not checked. ON DELETE CASCADE: the document's delete takes its records.
ALTER TABLE "core"."memories" ADD CONSTRAINT "memories_source_fk"
    FOREIGN KEY ("project_id", "cluster_id", "owner_kind", "owner_id", "document_id", "document_version", "source_fingerprint", "erasure_mark")
    REFERENCES "core"."documents" ("project_id", "cluster_id", "owner_kind", "owner_id", "document_id", "version", "source_fingerprint", "records_mark") ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED;
-- DEFERRABLE: a namespace a row names is not retired from under it, checked at COMMIT, because a project's row deleted with rows of it left takes the namespaces and the rows in one statement, through two cascades whose triggers Postgres fires in the order of their names: checked at the statement's end, the key would fail the deletion whenever the namespaces' cascade came first. NO ACTION: retiring a namespace a row still names fails at COMMIT; a stage's retirement deletes only the namespaces no row names (documentStages.ts, retireNamespaces).
ALTER TABLE "core"."memories" ADD CONSTRAINT "memories_tier3_ns_fk"
    FOREIGN KEY ("project_id", "tier3_ns")
    REFERENCES "core"."tier3_namespaces" ("project_id", "ns")
    DEFERRABLE INITIALLY DEFERRED;
-- DEFERRABLE: a record of the catalog names a version of a type the catalog holds, and a version a record names is not deleted under it -- checked at COMMIT, because a project's row deleted with rows of it left -- the worker's last step, or an operator's delete of the whole -- takes the catalog and the records in one statement, through two cascades whose triggers Postgres fires in the order of their names, which nothing declared holds: checked at the statement's end, the key would fail the deletion whenever the catalog's cascade came first. A record that names no version is not checked: MATCH SIMPLE checks nothing then. NO ACTION: deleting a version a record still names fails at COMMIT.
ALTER TABLE "core"."memories" ADD CONSTRAINT "memories_type_fk"
    FOREIGN KEY ("project_id", "memory_type", "type_version")
    REFERENCES "core"."record_types" ("project_id", "type_name", "version")
    DEFERRABLE INITIALLY DEFERRED;
-- DEFERRABLE: a record holds its type's id with its version, the catalog's row it was written under whatever names it later, and that version is not deleted under it -- checked at COMMIT, as memories_type_fk and for its reason: a project's row deleted with rows of it left takes the catalog and the records in one statement, through two cascades whose order nothing declared holds. A record of no document holds no id, and MATCH SIMPLE checks nothing then. NO ACTION: deleting a version a record still holds fails at COMMIT.
ALTER TABLE "core"."memories" ADD CONSTRAINT "memories_type_id_fk"
    FOREIGN KEY ("project_id", "type_id", "type_version")
    REFERENCES "core"."record_types" ("project_id", "type_id", "version")
    DEFERRABLE INITIALLY DEFERRED;
-- DEFERRABLE, as memories_tier3_ns_fk: the write a passage names, whose dictionary holds its forms, is not retired from under it, checked at COMMIT, because a project's or a Space's row deleted with rows of it left takes the namespaces and the passages in one statement, through cascades whose triggers Postgres fires in an order nothing declared holds (tools/db/deletes.sql). A passage of no write names none, and MATCH SIMPLE checks nothing then. NO ACTION: retiring a namespace a passage still names fails at COMMIT; a retirement deletes only the namespaces no row names.
ALTER TABLE "core"."passages" ADD CONSTRAINT "passages_tier3_ns_fk"
    FOREIGN KEY ("project_id", "tier3_ns")
    REFERENCES "core"."tier3_namespaces" ("project_id", "ns")
    DEFERRABLE INITIALLY DEFERRED;
-- DEFERRABLE: a passage is of the version a reader sees, and of its document's Space; a version's first stage moves the document's row to it and writes its passages in one transaction, and a passage of another version, or naming another Space's key, cannot commit: the key its words name it by, whose cascade plans and locks that Space's partition alone (passage_lexicon_passage_fk). ON DELETE CASCADE: the document's delete takes its passages.
ALTER TABLE "core"."passages" ADD CONSTRAINT "passages_version_fk"
    FOREIGN KEY ("project_id", "document_id", "version", "space_key")
    REFERENCES "core"."documents" ("project_id", "document_id", "version", "space_key") ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED;
-- DEFERRABLE: as passages_version_fk, the forms a document writes as one are of the version a reader sees. ON DELETE CASCADE: the document's delete takes them.
ALTER TABLE "core"."written_as_one" ADD CONSTRAINT "written_as_one_version_fk"
    FOREIGN KEY ("project_id", "document_id", "version")
    REFERENCES "core"."documents" ("project_id", "document_id", "version") ON DELETE CASCADE
    DEFERRABLE INITIALLY DEFERRED;

-- Deferred constraint triggers: a row checked at COMMIT against another table's row, which no key can hold.
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a Space made writes, at its commit, its row of the deletion counter at 0 (core.deletion_counter_born), so that every Space committed has the row a chat turn's write holds FOR SHARE NOWAIT and every deletion of its rows moves first; a Space deleted in the same transaction writes none.
CREATE CONSTRAINT TRIGGER "clusters_deletion_counter_born" AFTER INSERT ON "core"."clusters"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."deletion_counter_born"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a Space deleted, its partitions of core.passage_lexicon and core.record_vectors are dropped at the commit (core.space_lexicon_gone), by the schema's installer, once the cascade has taken their rows.
CREATE CONSTRAINT TRIGGER "clusters_lexicon_gone" AFTER DELETE ON "core"."clusters"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."space_lexicon_gone"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a Space made, its partitions of core.passage_lexicon and core.record_vectors and their indexes are made at the commit (core.space_lexicon_made), by the schema's installer, so that the Space's passages and records are ranked by its own statistics and found in its own graphs alone.
CREATE CONSTRAINT TRIGGER "clusters_lexicon_made" AFTER INSERT ON "core"."clusters"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."space_lexicon_made"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a document's change row written takes its ticket at the commit, the next value of core.vocabulary_generations under its project's advisory lock, the vocabulary's key (core.change_ticketed), so that a project's tickets follow the order of its commits.
CREATE CONSTRAINT TRIGGER "document_changes_ticketed_insert" AFTER INSERT ON "core"."document_changes"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.ticket IS NULL)
    EXECUTE FUNCTION "core"."change_ticketed"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a change row a later change moved -- a stage, an erasure's rewrite, a tombstone --, its ticket cleared by its writer, takes a new one at the commit as one written does (core.change_ticketed); the stamp's own update, which writes a ticket, takes none.
CREATE CONSTRAINT TRIGGER "document_changes_ticketed_update" AFTER UPDATE ON "core"."document_changes"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.ticket IS NULL)
    EXECUTE FUNCTION "core"."change_ticketed"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a document's row written at its first stage stores the fingerprint of the passages that stage cut, and the commit refuses it, GB011, where the fingerprint is not that of the passages the transaction commits (core.fingerprint_holds). A row written at a later stage, which no writer writes, names a fingerprint no stage of this transaction cut, and is not checked.
CREATE CONSTRAINT TRIGGER "documents_fingerprint_insert" AFTER INSERT ON "core"."documents"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.stage = 1)
    EXECUTE FUNCTION "core"."fingerprint_holds"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a first stage's transition of a document's row -- moved to stage 1, of a new version or from its receipt -- stores the fingerprint of the passages it cut, and the commit refuses it, GB011, where the fingerprint is not that of the passages the transaction commits (core.fingerprint_holds). A later stage and an erasure's rewrite of the passages change no fingerprint, and are not checked.
CREATE CONSTRAINT TRIGGER "documents_fingerprint_update" AFTER UPDATE ON "core"."documents"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.stage = 1 AND (OLD.version IS DISTINCT FROM NEW.version OR OLD.stage IS DISTINCT FROM NEW.stage))
    EXECUTE FUNCTION "core"."fingerprint_holds"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a document's row written at a stage is a transition, which the commit notes in the transaction's setting genesysbrain.transitions before the events of the rows written after it read it (core.transition_noted). A receipt, at stage 0, is no stage, and notes nothing.
CREATE CONSTRAINT TRIGGER "documents_transition_insert" AFTER INSERT ON "core"."documents"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.stage > 0)
    EXECUTE FUNCTION "core"."transition_noted"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a stage's transition of a document's row -- its version or its stage moved -- is noted at the commit in the transaction's setting genesysbrain.transitions, before the events of the rows written after it read it (core.transition_noted). An update that moves neither -- an erasure's rewrite of a brief, a receipt counted -- notes nothing.
CREATE CONSTRAINT TRIGGER "documents_transition_update" AFTER UPDATE ON "core"."documents"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.stage > 0 AND (OLD.version IS DISTINCT FROM NEW.version OR OLD.stage IS DISTINCT FROM NEW.stage))
    EXECUTE FUNCTION "core"."transition_noted"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a record of a document is written by its stage 3's transaction, which moved its document, and the commit refuses it, GB010, where the transaction moved no version nor stage of the document (core.written_in_a_transition). A record of no document is no row of a stage: the WHEN queues no event for it.
CREATE CONSTRAINT TRIGGER "memories_in_a_transition" AFTER INSERT ON "core"."memories"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (NEW.document_id IS NOT NULL)
    EXECUTE FUNCTION "core"."written_in_a_transition"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a passage is written by its version's first stage, in the transaction of its transition, and the commit refuses it, GB010, where the transaction moved no version nor stage of its document (core.written_in_a_transition). Every passage is of a document.
CREATE CONSTRAINT TRIGGER "passages_in_a_transition" AFTER INSERT ON "core"."passages"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."written_in_a_transition"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a project made writes, at its commit, its row of the erasure mark at 0 (core.erasure_mark_born), so that every project committed has the row its writers hold FOR SHARE; a project deleted in the same transaction writes none.
CREATE CONSTRAINT TRIGGER "projects_erasure_mark_born" AFTER INSERT ON "core"."projects"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."erasure_mark_born"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a participant of a record of a document is written with its record, in its stage 3's transaction, and the commit refuses it, GB010, where the transaction moved no version nor stage of the record's document (core.written_in_a_transition, which reads the record's). A participant of a record of no document, or of one deleted since, passes.
CREATE CONSTRAINT TRIGGER "record_participants_in_a_transition" AFTER INSERT ON "core"."record_participants"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."written_in_a_transition"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a line of a table is written with its passage, by its version's first stage, and the commit refuses it, GB010, where the transaction moved no version nor stage of its document (core.written_in_a_transition). Every line is of a document.
CREATE CONSTRAINT TRIGGER "table_lines_in_a_transition" AFTER INSERT ON "core"."table_lines"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."written_in_a_transition"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a unit deleted -- its owner's delete cascading, a version replaced, an erasure's -- counts each of its entries and ids once less in the parts its audience gives it at the commit, a count at 0 deleted, each part a new generation or, with no count left, deleted (core.vocabulary_counted), so that no count shows what no stored unit shows and no view kept before is read as current.
CREATE CONSTRAINT TRIGGER "vocabulary_units_counted_delete" AFTER DELETE ON "core"."vocabulary_units"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."vocabulary_counted"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a unit inserted by a stage counts each of its entries and ids once more in the parts its audience gives it at the commit, each part a new generation (core.vocabulary_counted). A project deleted in the transaction counts nothing.
CREATE CONSTRAINT TRIGGER "vocabulary_units_counted_insert" AFTER INSERT ON "core"."vocabulary_units"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."vocabulary_counted"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a unit whose entries, ids or audience changed counts the old ones once less in the old audience's parts and the new ones once more in the new's at the commit, each part a new generation (core.vocabulary_counted). An update that changes none of them counts nothing.
CREATE CONSTRAINT TRIGGER "vocabulary_units_counted_update" AFTER UPDATE ON "core"."vocabulary_units"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (OLD.entries IS DISTINCT FROM NEW.entries OR OLD.ids IS DISTINCT FROM NEW.ids OR OLD.project_id IS DISTINCT FROM NEW.project_id OR OLD.audience_space IS DISTINCT FROM NEW.audience_space OR OLD.audience_owner_kind IS DISTINCT FROM NEW.audience_owner_kind OR OLD.audience_owner_id IS DISTINCT FROM NEW.audience_owner_id OR OLD.audience_published IS DISTINCT FROM NEW.audience_published)
    EXECUTE FUNCTION "core"."vocabulary_counted"();
-- DEFERRABLE INITIALLY DEFERRED, a constraint trigger: a pair of forms a document writes as one is written by a stage of its version, in the transaction of its transition, and the commit refuses it, GB010, where the transaction moved no version nor stage of its document (core.written_in_a_transition). Every pair is of a document.
CREATE CONSTRAINT TRIGGER "written_as_one_in_a_transition" AFTER INSERT ON "core"."written_as_one"
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (true)
    EXECUTE FUNCTION "core"."written_in_a_transition"();

-- Everything is made: the session is left on the path every session of the database gets, for a
-- client that goes on in it after this file and names the extensions' types and functions.
SET search_path TO pg_catalog, extensions, pg_temp;

