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
