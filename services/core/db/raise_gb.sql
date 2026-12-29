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
