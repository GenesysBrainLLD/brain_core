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
