-- Every list of the schema is a list as JavaScript holds one, and a key's two cones and its operations are sets: proved by writing them.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/lists.sql
-- Run by tools/db/check.ts against the schema it has just installed. EVERY ASSERTION HERE RAISES, as in verify.sql, each failure
-- collected first, so that one run names each case that disagrees, by the constraint's NAME; the array columns written are every one of
-- core, read off the catalog; and core.all_distinct and core.all_match are held alone, and as the catalog has them, with their twins.
-- @lesson -- JavaScript holds {{a,b}} and [0:1]={a,b} as no list of their shape, a CHECK's = ANY passes on a NULL element, and an
-- array column with no rule admits each; a set with none, an element twice, or one outside its grammar behind a comma in one element.
-- NO PARENT ROW IS WRITTEN: a row every CHECK admits is refused by a foreign key, 23503, which Postgres checks at the statement's end;
-- core.passages' one key is deferred to the commit and core.release_audits holds none, so their rows are admitted outright, each undone at once.

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone. A function of the same name and of an exact type,
-- made in a schema the database's path names, would be chosen over pg_catalog's, and this file counts
-- its cases with them (tools/db/ownPath.test.ts). The CHECKs it writes against were bound when the DDL
-- made them, and keep what they were bound to.
SET LOCAL search_path TO pg_catalog, pg_temp;

-- One row of `tbl` written from `base`, with the column `col` set to `list`, the text of a list read
-- as the column's own type. Returns 'past every CHECK', or the SQLSTATE and what refused it: the
-- constraint, the column of a NOT NULL, or the message.
CREATE FUNCTION pg_temp.try_list(tbl text, col text, base jsonb, list text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    rel constant regclass := to_regclass(format('core.%I', tbl));
    typ text;
    cols text;
    vals text;
    cname text;
    colname text;
    state text;
    msg text;
BEGIN
    IF rel IS NULL THEN
        RETURN format('core.%s is not installed', tbl);
    END IF;
    SELECT format_type(a.atttypid, a.atttypmod) INTO typ
      FROM pg_attribute a WHERE a.attrelid = rel AND a.attname = col AND a.attnum > 0 AND NOT a.attisdropped;
    IF typ IS NULL THEN
        RETURN format('core.%s has no column %s', tbl, col);
    END IF;
    SELECT string_agg(quote_ident(k), ', ' ORDER BY k), string_agg('r.' || quote_ident(k), ', ' ORDER BY k) INTO cols, vals
      FROM jsonb_object_keys(base - col) AS k;
    BEGIN
        EXECUTE format('INSERT INTO %s (%s, %I) SELECT %s, $2::%s FROM jsonb_populate_record(NULL::%s, $1) AS r', rel, cols, col, vals, typ, rel)
            USING base, list;
        RAISE SQLSTATE 'LS001';
    EXCEPTION WHEN SQLSTATE 'LS001' THEN
        RETURN 'past every CHECK';
    END;
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME, colname = COLUMN_NAME, state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    IF state = '23503' AND EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = rel AND k.conname = cname AND k.contype = 'f') THEN
        RETURN 'past every CHECK';
    END IF;
    RETURN state || ' ' || coalesce(nullif(cname, ''), nullif(colname, ''), msg);
END $f$;

-- NULL when the row labelled `label` ends as `expected`; otherwise the line that goes into the report.
CREATE FUNCTION pg_temp.expect(label text, tbl text, col text, base jsonb, list text, expected text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    got text := pg_temp.try_list(tbl, col, base, list);
BEGIN
    IF got = expected THEN
        RETURN NULL;
    END IF;
    RETURN format('%s: expected %s, got %s', label, expected, got);
END $f$;

-- The array columns this file writes, by hand, never read from the catalog, the side under test: each with its element, whether
-- it is NOT NULL, and the verdicts the list rule does not decide alone -- `empty` the empty list's; `nested` and `with_null` the
-- column's own CHECK that refuses a nested list or a NULL element first by name, NULL where the list rule's is --; what its cases
-- add to the table's base row (`extra`, `none_extra` with no list); `list`, the elements of a list of several (an erasure mark).
CREATE TEMP TABLE written (tbl text, col text, element text, not_null boolean, empty text NOT NULL, nested text, with_null text, extra jsonb, none_extra jsonb,
                           list text);
-- A document's erasure mark is three numbers, its version's, its stage's and the mark's (documents_marks_chk, first by name
-- for the empty list, the list rule's first for the rest); a receipt, at stage 0, names none, nor a brief, its write or its residue.
INSERT INTO written VALUES
    ('documents', 'erasure_mark', NULL, false, '23514 documents_marks_chk', NULL, NULL, NULL,
        '{"version": 0, "stage": 0, "version_at": null, "version_ticket": null, "speaker": null, "source": null, "source_fingerprint": null, "brief": null, "brief_ns": null, "brief_residue": null}', '1,2,0');
-- A closing grant's writers, a set of two to twenty apps and keys by their grammar, two of them its list, whose CHECK comes before the list
-- rule's by name: the empty list, and a NULL beside a value, refused by it first.
INSERT INTO written VALUES
    ('closing_grants', 'writers', NULL, true, '23514 closing_grants_writers_chk', NULL, '23514 closing_grants_writers_chk', NULL, NULL,
        '"app_' || repeat('a', 24) || '","key_' || repeat('a', 24) || '"');
INSERT INTO written (tbl, col, element, not_null, empty, nested, with_null, extra, none_extra) VALUES
    -- A key's operations and Spaces are sets, of one to four and of one to fifty: the empty list, and a NULL beside a value,
    -- refused by the column's CHECK, first by name.
    ('api_keys', 'operations', 'search', true, '23514 api_keys_operations_chk', NULL, '23514 api_keys_operations_chk', NULL, NULL),
    ('api_keys', 'space_ids', 'space_probe', true, '23514 api_keys_space_ids_chk', NULL, '23514 api_keys_space_ids_chk', NULL, NULL),
    -- Its read cone, a set of none to fifty, whose CHECK comes before the list rule's; with the write cone, fifty at most.
    ('api_keys', 'read_space_ids', 'space_probe', true, 'past every CHECK', NULL, '23514 api_keys_read_space_ids_chk', NULL, NULL),
    -- A thread's message's entries, by their grammar, and the handles an erasure finds it by, held by its handles CHECK, which refuses a
    -- NULL beside a value first where its name comes before the list rule's -- the pieces' keys' and the tags' --, the list rule first after.
    ('conversation_messages', 'entries', '1' || repeat('A', 20), true, 'past every CHECK', NULL, NULL, NULL, NULL),
    ('conversation_messages', 'erasure_keys', 'ek1_' || repeat('a', 64), true, 'past every CHECK', NULL, NULL, NULL, NULL),
    ('conversation_messages', 'piece_keys', 'ec1_' || repeat('a', 64), true, 'past every CHECK', NULL, '23514 conversation_messages_handles_chk', NULL, NULL),
    ('conversation_messages', 'tags', '[PERSON_0123456789abcdef]', true, 'past every CHECK', NULL, '23514 conversation_messages_handles_chk', NULL, NULL),
    -- An answer's sources, of an answer's row alone (conversation_messages_sources_chk): a set of facts' ids, of the catalog's versions, of
    -- documents' versions and of namespaces.
    ('conversation_messages', 'source_facts', '8' || repeat('a', 31), true, 'past every CHECK', NULL, NULL, '{"role": "answer", "family_id": "88888888888888888888888888888888", "speaker": null, "actor_kind": null, "actor_id": null, "idempotency_key_digest": null, "request_fingerprint": null, "shown": null, "tier3_ns": null, "answer": {}}', '{"role": "answer", "family_id": "88888888888888888888888888888888", "speaker": null, "actor_kind": null, "actor_id": null, "idempotency_key_digest": null, "request_fingerprint": null, "shown": null, "tier3_ns": null, "answer": {}}'),
    ('conversation_messages', 'source_types', 'typ_' || repeat('a', 24) || ':1', true, 'past every CHECK', NULL, NULL, '{"role": "answer", "family_id": "88888888888888888888888888888888", "speaker": null, "actor_kind": null, "actor_id": null, "idempotency_key_digest": null, "request_fingerprint": null, "shown": null, "tier3_ns": null, "answer": {}}', '{"role": "answer", "family_id": "88888888888888888888888888888888", "speaker": null, "actor_kind": null, "actor_id": null, "idempotency_key_digest": null, "request_fingerprint": null, "shown": null, "tier3_ns": null, "answer": {}}'),
    ('conversation_messages', 'source_versions', 'doc_' || repeat('a', 32) || ':1', true, 'past every CHECK', NULL, NULL, '{"role": "answer", "family_id": "88888888888888888888888888888888", "speaker": null, "actor_kind": null, "actor_id": null, "idempotency_key_digest": null, "request_fingerprint": null, "shown": null, "tier3_ns": null, "answer": {}}', '{"role": "answer", "family_id": "88888888888888888888888888888888", "speaker": null, "actor_kind": null, "actor_id": null, "idempotency_key_digest": null, "request_fingerprint": null, "shown": null, "tier3_ns": null, "answer": {}}'),
    ('conversation_messages', 'source_writes', repeat('6', 16), true, 'past every CHECK', NULL, NULL, '{"role": "answer", "family_id": "88888888888888888888888888888888", "speaker": null, "actor_kind": null, "actor_id": null, "idempotency_key_digest": null, "request_fingerprint": null, "shown": null, "tier3_ns": null, "answer": {}}', '{"role": "answer", "family_id": "88888888888888888888888888888888", "speaker": null, "actor_kind": null, "actor_id": null, "idempotency_key_digest": null, "request_fingerprint": null, "shown": null, "tier3_ns": null, "answer": {}}'),
    -- The handles an erasure finds a row of the ingest by document by: each list a set of its own kind, held by the
    -- row's handles CHECK through core.all_distinct and core.all_match, which refuses a NULL beside a value first where its
    -- name comes before the list rule's -- the tags' and the pieces' keys' --, the list rule first where it comes after.
    ('documents', 'erasure_keys', 'ek1_' || repeat('a', 64), true, 'past every CHECK', NULL, NULL, NULL, NULL),
    -- The categories its version's masking left in clear, a set of the profile's, held by its CHECK, before the list rule by name.
    ('documents', 'masked_off', 'city', true, 'past every CHECK', NULL, '23514 documents_masked_off_chk', NULL, NULL),
    -- A person's name's word keys, a set of eight at most by their grammar, held by its CHECK, before the list rule by name.
    ('entity_identity', 'word_keys', 'mw1_' || repeat('a', 64), true, 'past every CHECK', NULL, '23514 entity_identity_word_keys_chk', NULL, NULL),
    -- The values the brief marked a person's, a set of Tier 3 tags by their grammar, whose CHECK comes before the list rule's.
    ('documents', 'personal_tags', '[DOB_0123456789abcdef_1]', true, 'past every CHECK', NULL, '23514 documents_personal_tags_chk', NULL, NULL),
    ('documents', 'piece_keys', 'ec1_' || repeat('a', 64), true, 'past every CHECK', NULL, '23514 documents_handles_chk', NULL, NULL),
    ('documents', 'tags', '[PERSON_0123456789abcdef]', true, 'past every CHECK', NULL, '23514 documents_handles_chk', NULL, NULL),
    -- A document's session's names, a set of identities' ids, held by the session's CHECK, before the list rule by name.
    ('documents', 'session_known', '0123456789abcdef', true, 'past every CHECK', NULL, '23514 documents_session_chk', NULL, NULL),
    -- A fence's open versions, versions' ids by their grammar, whose CHECK refuses a NULL beside a value before the list rule's by name.
    ('document_fences', 'open_versions', repeat('a', 32), true, 'past every CHECK', NULL, '23514 document_fences_open_versions_chk', NULL, NULL),
    -- A change row's type ids, now and ever, two sets of types' ids by their grammar, whose CHECK refuses a NULL beside a value before the list rules' by name;
    -- and the memories it ever replaced, a set of documents' ids by theirs, its own CHECK before its list rule's.
    ('document_changes', 'type_ids', 'typ_' || repeat('a', 24), true, 'past every CHECK', NULL, '23514 document_changes_type_ids_chk', NULL, NULL),
    ('document_changes', 'type_ids_ever', 'typ_' || repeat('a', 24), true, 'past every CHECK', NULL, '23514 document_changes_type_ids_chk', NULL, NULL),
    ('document_changes', 'replaced_ever', 'doc_' || repeat('a', 32), true, 'past every CHECK', NULL, '23514 document_changes_replaced_ever_chk', NULL, NULL),
    ('memories', 'entity_anchors', '[PERSON_1]', false, 'past every CHECK', NULL, NULL, NULL, NULL),
    ('memories', 'erasure_keys', 'ek1_' || repeat('a', 64), true, 'past every CHECK', NULL, NULL, NULL, NULL),
    ('memories', 'piece_keys', 'ec1_' || repeat('a', 64), true, 'past every CHECK', NULL, '23514 memories_handles_chk', NULL, NULL),
    ('memories', 'tags', '[PERSON_0123456789abcdef]', true, 'past every CHECK', NULL, '23514 memories_handles_chk', NULL, NULL),
    ('passages', 'erasure_keys', 'ek1_' || repeat('a', 64), true, 'past every CHECK', NULL, NULL, NULL, NULL),
    ('passages', 'piece_keys', 'ec1_' || repeat('a', 64), true, 'past every CHECK', NULL, '23514 passages_handles_chk', NULL, NULL),
    -- The values a passage's masker marked a person's, a set of Tier 3 tags by their grammar, whose CHECK comes before the list rule's.
    ('passages', 'personal_tags', '[DOB_0123456789abcdef_1]', true, 'past every CHECK', NULL, '23514 passages_personal_tags_chk', NULL, NULL),
    -- The values a passage copies of other writes and its copies, two sets of Tier 3 tags as many in each, whose CHECK comes after the list
    -- rules' by name: each written beside one of the other, so that the empty list is refused by it.
    ('passages', 'copied_as', '[DOB_0123456789abcdef_1]', true, '23514 passages_copies_chk', NULL, NULL, '{"copied_from": ["[DOB_fedcba9876543210_1]"]}', NULL),
    ('passages', 'copied_from', '[DOB_fedcba9876543210_1]', true, '23514 passages_copies_chk', NULL, NULL, '{"copied_as": ["[DOB_0123456789abcdef_1]"]}', NULL),
    ('passages', 'tags', '[PERSON_0123456789abcdef]', true, 'past every CHECK', NULL, '23514 passages_handles_chk', NULL, NULL),
    -- The tags a release showed, a set of one to twenty-four by their grammar, whose CHECK comes before the list rule's by name: the
    -- empty list, and a NULL beside a value, refused by it first.
    ('release_audits', 'tags', '[PERSON_0123456789abcdef]', true, '23514 release_audits_tags_chk', NULL, '23514 release_audits_tags_chk', NULL, NULL),
    -- A project's masking profile, a set of the categories it switches off, of a version past 0, whose CHECK refuses a NULL beside a value
    -- before the list rule's by name.
    ('projects', 'masking_off', 'city', true, 'past every CHECK', NULL, '23514 projects_masking_off_chk', '{"masking_version": 1}', NULL),
    -- A line has a cell or more: the empty list refused by its own CHECK.
    ('table_lines', 'cells', 'probe', true, '23514 table_lines_cells_chk', NULL, NULL, NULL, NULL),
    -- A derived write's sources, a set of namespaces by their grammar, through core.all_distinct and core.all_match, which refuses a
    -- NULL beside a value first by name; the base row a derived write's, which names its generating call, so that the empty list is
    -- a write of no source naming a call, refused by its provenance's CHECK, first by name.
    ('tier3_namespaces', 'sources', repeat('5', 16), true, '23514 tier3_namespaces_provenance_chk', NULL, '23514 tier3_namespaces_sources_chk', NULL, NULL),
    -- A unit's vocabulary, a set of entries and a set of ids by their grammars, whose CHECKs come before the list rule's by name.
    ('vocabulary_units', 'entries', '1' || repeat('A', 20), true, 'past every CHECK', NULL, '23514 vocabulary_units_entries_chk', NULL, NULL),
    ('vocabulary_units', 'ids', '0123456789abcdef', true, 'past every CHECK', NULL, '23514 vocabulary_units_ids_chk', NULL, NULL),
    ('vocabulary_units', 'uncounted', '2' || repeat('A', 20), true, 'past every CHECK', NULL, '23514 vocabulary_units_uncounted_chk', NULL, NULL);

-- The array columns of core the catalog holds and this file does not write, and the ones it writes
-- that core does not hold, one line each, in one order; none when the two agree.
CREATE FUNCTION pg_temp.unwritten() RETURNS text[] LANGUAGE sql STABLE AS $f$
    SELECT ARRAY(
        SELECT l FROM (
            SELECT format('core.%s.%s: an array column this file does not write', c.relname, a.attname) AS l
              FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_type t ON t.oid = a.atttypid
             WHERE c.relnamespace = 'core'::regnamespace AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
               AND t.typcategory = 'A'
               AND NOT EXISTS (SELECT 1 FROM written w WHERE w.tbl = c.relname AND w.col = a.attname)
            UNION ALL
            SELECT format('core.%s.%s: written here, and no array column of core', w.tbl, w.col)
              FROM written w
             WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_type t ON t.oid = a.atttypid
                               WHERE c.relnamespace = 'core'::regnamespace AND c.relkind = 'r' AND c.relname = w.tbl
                                 AND a.attname = w.col AND a.attnum > 0 AND NOT a.attisdropped
                                 AND t.typcategory = 'A')) u
        ORDER BY l COLLATE "C")
$f$;

-- Each call of core.all_distinct and core.all_match in a CHECK of core, and what it hands the function past what the function says of itself:
-- a list that may be NULL, which a CHECK passes, or of another collation than the database's, which is deterministic; a pattern unanchored, or of
-- more than ASCII's letters and classes, each of one UTF-16 unit and read alike under any collation; an argument that is no literal. NULL for none.
CREATE FUNCTION pg_temp.handed() RETURNS text[] LANGUAGE sql STABLE AS $f$
    WITH defs AS (
        SELECT k.conrelid, format('%s.%s', k.conrelid::regclass, k.conname) AS named, pg_get_constraintdef(k.oid) AS def
          FROM pg_constraint k WHERE k.connamespace = 'core'::regnamespace AND k.contype = 'c'),
    calls AS (
        SELECT d.conrelid, d.named, m[1] AS fn, m[2] AS col, m[3] AS pattern
          FROM defs d, regexp_matches(d.def, 'core\.(all_distinct|all_match)\(([a-z_]+)(?:, ''([^'']*)''::text, ''[^'']*''::int4range)?\)', 'g') AS m
         WHERE (m[1] = 'all_match') = (m[3] IS NOT NULL)),
    -- The pattern with each escaped bracket and each class of characters as one letter, and that with each group as one.
    read AS (
        SELECT c.*, p.plain, regexp_replace(p.plain, '\([^()]*\)', 'x', 'g') AS whole
          FROM calls c, LATERAL (SELECT regexp_replace(regexp_replace(c.pattern, '\\[][]', 'x', 'g'), '\[[^][^][^][]*\]', 'x', 'g') AS plain) AS p),
    faults AS (
        SELECT format('%s, core.%s(%s)', r.named, r.fn, r.col) AS call, nullif(concat_ws(', ',
                   CASE WHEN NOT a.attnotnull THEN 'a list that may be NULL' END,
                   CASE WHEN a.attcollation <> 'pg_catalog."default"'::regcollation THEN 'a list of another collation' END,
                   CASE WHEN r.whole !~ '^\^[^()|]+\$$' THEN 'an unanchored pattern' END,
                   CASE WHEN r.pattern !~ '^[ -~]*$' OR r.plain ~ '[].\\[]|\(\?' THEN 'a pattern of more than ASCII''s letters and classes' END), '') AS fault
          FROM read r JOIN pg_attribute a ON a.attrelid = r.conrelid AND a.attname = r.col
        UNION ALL
        SELECT d.named, 'an argument this reading does not take apart'
          FROM defs d
         WHERE regexp_count(d.def, 'core\.(all_distinct|all_match)\(') <> (SELECT count(*) FROM calls c WHERE c.named = d.named))
    SELECT ARRAY(SELECT f.call || ': ' || f.fault FROM faults f ORDER BY f.call COLLATE "C")
$f$;

DO $do$
DECLARE
    born constant timestamptz := 'epoch'::timestamptz + (1760000000000 || ' milliseconds')::interval;
    past constant text := 'past every CHECK';
    project constant text := 'lists_probe';
    space constant text := 'space_probe';
    subject constant text := 'lists-probe-subject';
    bases jsonb;
    base jsonb;
    w record;
    e text;
    elements integer;
    list_ck text;
    nested text;
    failures text[] := '{}';
    cases integer;
    unwritten text[];
    controls text[] := '{}';
    got text[];
    planted text[];
    handed integer;
BEGIN
    ----------------------------------------------------------- the base rows, one a table
    bases := jsonb_build_object(
        -- A P-256 key's coordinates and its RFC 7638 thumbprint, which api_keys_client_key_thumbprint_chk derives.
        'api_keys', jsonb_build_object('key_id', 'key_' || repeat('a', 24), 'project_id', project, 'app_id', 'app_' || repeat('a', 24),
            'token_hash', repeat('a', 64), 'client_key_jwk', jsonb_build_object('kty', 'EC', 'crv', 'P-256', 'x', repeat('A', 43), 'y', repeat('B', 43)),
            'client_key_thumbprint', '3X7yJP6IymVJFhWQxWH3o0jD90guycY158-lJ_ilXRA', 'space_ids', ARRAY[space], 'operations', ARRAY['search'],
            'held_by', subject, 'created_at', born, 'expires_at', born + interval '90 days', 'lineage_id', 'key_' || repeat('a', 24),
            'idempotency_key_digest', repeat('d', 64), 'request_fingerprint', repeat('e', 64)),
        -- A document of the ingest by document, at its brief's stage, which its handles need (documents_brief_chk), under the
        -- project's erasure mark its stage names (documents_marks_chk), its brief with the namespace of its derived write
        -- (documents_brief_ns_chk) and its residue (documents_brief_residue_chk), refused by its Space's key; a passage, admitted
        -- (its keys to the document and to a write are deferred to the commit) and undone; a table line, refused by its passage's key.
        'documents', jsonb_build_object('project_id', project, 'cluster_id', space, 'document_id', 'doc_' || repeat('a', 32),
            'owner_kind', 'subject', 'owner_id', subject, 'source_doc', 'pdf_' || repeat('a', 16), 'received_version', 1, 'version', 1,
            'stage', 2, 'version_at', born, 'version_ticket', 1, 'speaker', 'person', 'source', 'document',
            'source_fingerprint', repeat('f', 64), 'erasure_mark', jsonb_build_array(1, 2, 0), 'brief', jsonb_build_object('title', 'probe'),
            'brief_ns', repeat('6', 16), 'brief_residue', jsonb_build_object('unread', 0, 'dropped', 0, 'tooLong', 0, 'bare', 0, 'cut', 0, 'said', 0)),
        -- A project's identity step, refused by its project's key.
        'identity_steps', jsonb_build_object('project_id', project, 'available_at', born),
        -- A person's name's identity, its commitment opening with its id, refused by its project's key.
        'entity_identity', jsonb_build_object('project_id', project, 'entity_id', repeat('a', 16), 'entity_class', 'name', 'entity_type', 'PERSON',
            'commitment', repeat('a', 64)),
        -- A closing grant of a type, refused by its project's key.
        'closing_grants', jsonb_build_object('project_id', project, 'grant_id', 'grt_' || repeat('a', 24), 'type_id', 'typ_' || repeat('a', 24),
            'granted_by', subject, 'granted_at', born, 'idempotency_key_digest', repeat('d', 64), 'request_fingerprint', repeat('e', 64)),
        -- A turn of a thread, refused by its conversation's key.
        'conversation_messages', jsonb_build_object('project_id', project, 'cluster_id', space, 'conversation_id', 'conv_' || repeat('a', 24), 'position', 1,
            'role', 'turn', 'family_id', repeat('1', 32), 'speaker', 'person', 'actor_kind', 'subject', 'actor_id', subject,
            'idempotency_key_digest', repeat('d', 64), 'request_fingerprint', repeat('e', 64), 'shown', '[]'::jsonb, 'text', 'probe', 'tier3_ns', repeat('6', 16)),
        -- A deleted document's fence, refused by its Space's key.
        'document_fences', jsonb_build_object('project_id', project, 'cluster_id', space, 'source_key', repeat('a', 64), 'ticket', 1),
        -- A document's change row at its first stage, refused by its Space's key.
        'document_changes', jsonb_build_object('project_id', project, 'cluster_id', space, 'document_id', 'doc_' || repeat('a', 32), 'owner_kind', 'subject',
            'owner_id', subject, 'version', 1, 'stage', 1, 'change', 'version', 'changes', 1, 'source', 'document', 'speaker', 'person', 'version_at', born),
        -- A record naming the derived write below, as every record names a write.
        'memories', jsonb_build_object('project_id', project, 'cluster_id', space, 'memory_id', repeat('a', 32), 'owner_kind', 'subject',
            'owner_id', subject, 'memory_type', 'fact', 'tier3_ns', repeat('6', 16)),
        'passages', jsonb_build_object('project_id', project, 'document_id', 'doc_' || repeat('a', 32), 'version', 1, 'ordinal', 1,
            'page', 1, 'text', 'probe', 'is_table', false, 'space_key', md5(project || '/' || space)),
        'projects', jsonb_build_object('project_id', project, 'owner_id', subject, 'project_name', 'Lists probe'),
        -- A release's line, its project named by project_ref with no key, its term a year past its act.
        'release_audits', jsonb_build_object('project_ref', project, 'project_incarnation_id', '00000000-0000-4000-8000-0000000000a1',
            'actor_kind', 'subject', 'actor_id', subject, 'released_to', 'session:probe:answer', 'destination', 'probe', 'occurred_at', born,
            'expires_at', born + interval '365 days'),
        'table_lines', jsonb_build_object('project_id', project, 'document_id', 'doc_' || repeat('a', 32), 'table_no', 1, 'line_no', 1,
            'page', 1, 'ordinal', 1, 'cells', ARRAY['probe']),
        -- A page's vocabulary, its audience whole, refused by its document's key.
        'vocabulary_units', jsonb_build_object('project_id', project, 'document_id', 'doc_' || repeat('a', 32), 'page', 1, 'audience_space', space,
            'audience_owner_kind', 'subject', 'audience_owner_id', subject, 'audience_published', false),
        -- A derived write's namespace, its generating call named, refused by its project's key.
        'tier3_namespaces', jsonb_build_object('project_id', project, 'ns', repeat('6', 16), 'owner_kind', 'family', 'cluster_id', space,
            'memory_id', repeat('a', 32), 'masked_by', 'probe', 'generating_call', 'brief:probe'));

    ----------------------------------------------------------- every array column
    FOR w IN SELECT * FROM written ORDER BY tbl, col LOOP
        base := (bases -> w.tbl) || coalesce(w.extra, '{}');
        e := coalesce(w.list, '"' || w.element || '"');
        elements := cardinality(('{' || e || '}')::text[]);
        list_ck := format('23514 %s_%s_list_ck', w.tbl, w.col);
        nested := coalesce(w.nested, list_ck);
        failures := failures
            || pg_temp.expect(format('%s.%s, a list of its own values', w.tbl, w.col), w.tbl, w.col, base, '{' || e || '}', past)
            || pg_temp.expect(format('%s.%s, two dimensions', w.tbl, w.col), w.tbl, w.col, base, '{{' || e || '}}', nested)
            || pg_temp.expect(format('%s.%s, three dimensions', w.tbl, w.col), w.tbl, w.col, base, '{{{' || e || '}}}', nested)
            || pg_temp.expect(format('%s.%s, subscripts from 0', w.tbl, w.col), w.tbl, w.col, base, format('[0:%s]={%s}', elements - 1, e), list_ck)
            || pg_temp.expect(format('%s.%s, subscripts from 2', w.tbl, w.col), w.tbl, w.col, base, format('[2:%s]={%s}', elements + 1, e), list_ck)
            || pg_temp.expect(format('%s.%s, subscripts from -1', w.tbl, w.col), w.tbl, w.col, base, format('[-1:%s]={%s}', elements - 2, e), list_ck)
            || pg_temp.expect(format('%s.%s, a NULL element', w.tbl, w.col), w.tbl, w.col, base, '{' || e || ',NULL}', coalesce(w.with_null, list_ck))
            || pg_temp.expect(format('%s.%s, no list', w.tbl, w.col), w.tbl, w.col, base || coalesce(w.none_extra, '{}'), NULL,
                              CASE WHEN w.not_null THEN '23502 ' || w.col ELSE past END)
            || pg_temp.expect(format('%s.%s, the empty list', w.tbl, w.col), w.tbl, w.col, base, '{}', w.empty);
    END LOOP;
    ----------------------------------------------------------- every array column, and only those
    unwritten := pg_temp.unwritten();
    -- Seen red: a table planted with an array column, which no line of `written` names.
    BEGIN
        -- A list's type, and a domain over one, which has no subscript handler of its own and is a list all the same.
        CREATE DOMAIN core.lists_control_list AS text[];
        CREATE TABLE core.lists_control (planted text[], planted_domain core.lists_control_list);
        got := pg_temp.unwritten();
        RAISE SQLSTATE 'LS002';
    EXCEPTION
        WHEN SQLSTATE 'LS002' THEN NULL;
        WHEN OTHERS THEN
            IF cardinality(unwritten) = 0 THEN
                controls := controls || ('the control of the sweep could not run: ' || SQLERRM);
            END IF;
    END;
    IF got IS NOT NULL AND NOT (got @> ARRAY['core.lists_control.planted: an array column this file does not write',
                                             'core.lists_control.planted_domain: an array column this file does not write']
                                AND cardinality(got) = cardinality(unwritten) + 2) THEN
        controls := controls || format('the sweep was not seen red: with core.lists_control.planted and planted_domain installed it read %s', got);
    END IF;

    ----------------------------------------------------------- core.all_distinct(text[]) alone
    DECLARE
        fn constant regprocedure := to_regprocedure('core.all_distinct(text[])');
        p record;
        c record;
        shape text;
        shadowed text;
        pinned boolean;
        twin boolean;
    BEGIN
        IF fn IS NULL THEN
            failures := failures || 'core.all_distinct(text[]) is not installed'::text;
        ELSE
            SELECT l.lanname, f.provolatile, f.proisstrict, f.proparallel, f.proconfig, f.prosecdef, f.prosrc, pg_get_function_arguments(f.oid) AS args
              INTO p FROM pg_proc f JOIN pg_language l ON l.oid = f.prolang WHERE f.oid = fn;
            IF NOT (p.lanname = 'plpgsql' AND p.provolatile = 'i' AND p.proisstrict AND p.proparallel = 's'
                    AND p.proconfig IS NOT DISTINCT FROM '{"search_path=pg_catalog, pg_temp","plan_cache_mode=auto"}'::text[] AND NOT p.prosecdef) THEN
                shape := format('core.all_distinct(text[]) is %s, volatility %s, strict %s, parallel %s, settings %s, security definer %s, '
                    'where it is PL/pgSQL, IMMUTABLE, STRICT, PARALLEL SAFE, with search_path = pg_catalog, pg_temp and plan_cache_mode = auto, '
                    'and as its caller',
                    p.lanname, p.provolatile, p.proisstrict, p.proparallel, coalesce(p.proconfig::text, 'none'), p.prosecdef);
            END IF;
            -- What the pin is for, in the same case: a cardinality(text[]) answering 0, of the argument's exact
            -- type, which a path naming its schema has the body choose over pg_catalog's cardinality(anyarray).
            -- The function answers as itself under that path, and a twin of its body made without the pin, the
            -- control, answers what the shadow says. Undone at once: the cases below run under the file's path.
            IF p.lanname = 'plpgsql' THEN
                CREATE SCHEMA lists_shadow;
                CREATE FUNCTION lists_shadow.cardinality(text[]) RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 0';
                EXECUTE format('CREATE FUNCTION pg_temp.all_distinct_unpinned(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                               p.args, p.prosrc);
                PERFORM set_config('search_path', 'lists_shadow, pg_catalog, pg_temp', true);
                pinned := core.all_distinct('{a,b}'::text[]);
                twin := pg_temp.all_distinct_unpinned('{a,b}'::text[]);
                PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
                DROP FUNCTION pg_temp.all_distinct_unpinned(text[]);
                DROP FUNCTION lists_shadow.cardinality(text[]);
                DROP SCHEMA lists_shadow;
                IF pinned IS DISTINCT FROM true OR twin IS DISTINCT FROM false THEN
                    shadowed := format('under a path that names lists_shadow.cardinality(text[]), core.all_distinct({a,b}) is %s, where it is true, '
                        'and the twin of its body made without the pin is %s, where the shadow reaches it and it is false',
                        coalesce(pinned::text, 'NULL'), coalesce(twin::text, 'NULL'));
                END IF;
            END IF;
            failures := failures || nullif(concat_ws('; and ', shape, shadowed), '');
            FOR c IN SELECT * FROM (VALUES
                (NULL, NULL::boolean), ('{}', true), ('{a}', true), ('{a,b}', true), ('{a,a}', false), ('{a,b,a}', false),
                ('{a,NULL}', false), ('{NULL}', false), ('{NULL,NULL}', false), ('{a,A}', true), ('{a,"a "}', true),
                ('[0:1]={a,b}', true), ('[0:1]={a,a}', false), ('{{a,b}}', true), ('{{a},{a}}', false), ('{{{a,b}},{{c,a}}}', false)) AS v(list, want)
            LOOP
                IF (SELECT core.all_distinct(c.list::text[])) IS DISTINCT FROM c.want THEN
                    failures := failures || format('core.all_distinct(%s) is %s, where it is %s', coalesce(quote_literal(c.list), 'NULL'),
                        coalesce((SELECT core.all_distinct(c.list::text[]))::text, 'NULL'), coalesce(c.want::text, 'NULL'));
                ELSE
                    failures := failures || NULL::text;
                END IF;
            END LOOP;
        END IF;
    END;

    ----------------------------------------------------------- core.all_match(text[], text, int4range) alone
    DECLARE
        fn constant regprocedure := to_regprocedure('core.all_match(text[],text,int4range)');
        p record;
        c record;
        shape text;
        shadowed text;
        pinned_first boolean;
        twin_first boolean;
        pinned_after boolean;
        twin_after boolean;
        typed boolean;
        twin_typed text;
    BEGIN
        IF fn IS NULL THEN
            failures := failures || 'core.all_match(text[], text, int4range) is not installed'::text;
        ELSE
            SELECT l.lanname, f.provolatile, f.proisstrict, f.proparallel, f.proconfig, f.prosecdef, f.prosrc, pg_get_function_arguments(f.oid) AS args
              INTO p FROM pg_proc f JOIN pg_language l ON l.oid = f.prolang WHERE f.oid = fn;
            IF NOT (p.lanname = 'plpgsql' AND p.provolatile = 'i' AND p.proisstrict AND p.proparallel = 's'
                    AND p.proconfig IS NOT DISTINCT FROM '{"search_path=pg_catalog, pg_temp"}'::text[] AND NOT p.prosecdef) THEN
                shape := format('core.all_match(text[], text, int4range) is %s, volatility %s, strict %s, parallel %s, settings %s, security definer %s, '
                    'where it is PL/pgSQL, IMMUTABLE, STRICT, PARALLEL SAFE, with search_path = pg_catalog, pg_temp and as its caller',
                    p.lanname, p.provolatile, p.proisstrict, p.proparallel, coalesce(p.proconfig::text, 'none'), p.prosecdef);
            END IF;
            -- What the pin is for, in the same case: a schema of shadows, a char_length(text) answering 0 and an operator
            -- <@ (integer, int4range) answering false, named before pg_catalog or after it -- of the exact types, the operator
            -- outranks pg_catalog's polymorphic <@ wherever the path names it --, and a domain pg_temp.text, the body's element's
            -- type under a path without pg_temp. Each reaches a twin of the body made without the pin, the control, and never the
            -- function (`shadowed` below). Undone at once: every case runs under the file's path.
            IF p.lanname = 'plpgsql' THEN
                CREATE SCHEMA lists_shadow;
                CREATE FUNCTION lists_shadow.char_length(text) RETURNS integer LANGUAGE sql IMMUTABLE AS 'SELECT 0';
                CREATE FUNCTION lists_shadow.never(integer, int4range) RETURNS boolean LANGUAGE sql IMMUTABLE AS 'SELECT false';
                CREATE OPERATOR lists_shadow.<@ (LEFTARG = integer, RIGHTARG = int4range, FUNCTION = lists_shadow.never);
                EXECUTE format('CREATE FUNCTION pg_temp.all_match_unpinned(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                               p.args, p.prosrc);
                PERFORM set_config('search_path', 'lists_shadow, pg_catalog, pg_temp', true);
                pinned_first := core.all_match('{a}'::text[], '^a$', '[1,)'::int4range);
                twin_first := pg_temp.all_match_unpinned('{a}'::text[], '^a$', '[1,)'::int4range);
                PERFORM set_config('search_path', 'pg_catalog, lists_shadow, pg_temp', true);
                pinned_after := core.all_match('{a}'::text[], '^a$', '[1,)'::int4range);
                twin_after := pg_temp.all_match_unpinned('{a}'::text[], '^a$', '[1,)'::int4range);
                PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
                DROP FUNCTION pg_temp.all_match_unpinned(text[], text, int4range);
                DROP OPERATOR lists_shadow.<@ (integer, int4range);
                DROP FUNCTION lists_shadow.never(integer, int4range);
                DROP FUNCTION lists_shadow.char_length(text);
                DROP SCHEMA lists_shadow;
                CREATE DOMAIN pg_temp.text AS pg_catalog.text CHECK (VALUE = 'shadow');
                EXECUTE format('CREATE FUNCTION pg_temp.all_match_untyped(%s) RETURNS boolean LANGUAGE plpgsql IMMUTABLE STRICT AS %L',
                               p.args, p.prosrc);
                -- The function was compiled at its first call above, its element's type resolved then: a change
                -- to its row, which this one makes and leaves as it was, has it compiled again at the next.
                ALTER FUNCTION core.all_match(pg_catalog.text[], pg_catalog.text, int4range) COST 100;
                PERFORM set_config('search_path', 'pg_catalog', true);
                BEGIN
                    typed := core.all_match('{a}'::pg_catalog.text[], '^a$', '[1,)'::int4range);
                EXCEPTION WHEN check_violation THEN
                    typed := NULL;
                END;
                BEGIN
                    twin_typed := pg_temp.all_match_untyped('{a}'::pg_catalog.text[], '^a$', '[1,)'::int4range)::pg_catalog.text;
                EXCEPTION WHEN check_violation THEN
                    twin_typed := 'refused by the domain';
                END;
                PERFORM set_config('search_path', 'pg_catalog, pg_temp', true);
                DROP FUNCTION pg_temp.all_match_untyped(pg_catalog.text[], pg_catalog.text, int4range);
                DROP DOMAIN pg_temp.text;
                -- And compiled again at its next call, under the file's path: a function the domain reached, the pin
                -- gone, would otherwise keep the dropped type and fail every call below rather than answer it.
                ALTER FUNCTION core.all_match(text[], text, int4range) COST 100;
                IF pinned_first IS DISTINCT FROM true OR twin_first IS DISTINCT FROM false OR pinned_after IS DISTINCT FROM true
                   OR twin_after IS DISTINCT FROM false OR typed IS DISTINCT FROM true OR twin_typed IS DISTINCT FROM 'refused by the domain' THEN
                    shadowed := format('with lists_shadow named before pg_catalog, core.all_match({a}) is %s and the twin of its body made '
                        'without the pin %s; named after it, %s and %s; where the function is true and the twin, which the shadows reach, '
                        'false; and under a path that does not name pg_temp, with a domain pg_temp.text made, the function is %s, where '
                        'it is true, and the twin %s, where the domain is its element''s type and refuses',
                        coalesce(pinned_first::text, 'NULL'), coalesce(twin_first::text, 'NULL'), coalesce(pinned_after::text, 'NULL'),
                        coalesce(twin_after::text, 'NULL'), coalesce(typed::text, 'NULL'), coalesce(twin_typed, 'NULL'));
                END IF;
            END IF;
            failures := failures || nullif(concat_ws('; and ', shape, shadowed), '');
            FOR c IN SELECT * FROM (VALUES
                (NULL, '^a$', '[1,)', NULL::boolean), ('{a}', NULL, '[1,)', NULL), ('{a}', '^a$', NULL, NULL),
                ('{}', '^a$', '[1,)', true), ('{a}', '^a$', '[1,)', true), ('{a,a}', '^a$', '[1,)', true), ('{a,b}', '^a$', '[1,)', false),
                ('{b,a}', '^a$', '[1,)', false), ('{a,NULL}', '^a$', '[1,)', false), ('{NULL}', '^a$', '[1,)', false), ('{""}', '^a?$', '[1,)', false),
                ('{""}', '^a?$', '(,)', true), ('{aa}', '^a+$', '[1,1]', false), ('{aa}', '^a+$', '[1,2]', true),
                ('[0:1]={a,a}', '^a$', '[1,)', true), ('{{a,b}}', '^a$', '[1,)', false), ('{{a},{a}}', '^a$', '[1,)', true)) AS v(list, pattern, lengths, want)
            LOOP
                IF (SELECT core.all_match(c.list::text[], c.pattern, c.lengths::int4range)) IS DISTINCT FROM c.want THEN
                    failures := failures || format('core.all_match(%s, %s, %s) is %s, where it is %s', coalesce(quote_literal(c.list), 'NULL'),
                        coalesce(quote_literal(c.pattern), 'NULL'), coalesce(quote_literal(c.lengths), 'NULL'),
                        coalesce((SELECT core.all_match(c.list::text[], c.pattern, c.lengths::int4range))::text, 'NULL'), coalesce(c.want::text, 'NULL'));
                ELSE
                    failures := failures || NULL::text;
                END IF;
            END LOOP;
        END IF;
    END;

    ----------------------------------------------------------- what the CHECKs hand the two
    failures := failures || pg_temp.handed();
    handed := cardinality(array_positions(pg_temp.handed(), NULL));
    -- Seen red: a table planted with a CHECK for each fault, beside one with none, whose two calls are each read as right.
    BEGIN
        CREATE TABLE core.lists_handed (may_be_null text[], collated text[] COLLATE "C" NOT NULL, list text[] NOT NULL, pattern text NOT NULL, lengths int4range NOT NULL,
            CONSTRAINT right_chk CHECK (core.all_distinct(list) AND core.all_match(list, '^\[(a|b)[0-9]{2}[(]?\]$', '[1,2]'::int4range)),
            CONSTRAINT null_chk CHECK (core.all_distinct(may_be_null)),
            CONSTRAINT collated_chk CHECK (core.all_match(collated, '^a$', '[1,2]'::int4range)),
            CONSTRAINT open_first_chk CHECK (core.all_match(list, 'a$', '[1,2]'::int4range)),
            CONSTRAINT open_last_chk CHECK (core.all_match(list, '^a', '[1,2]'::int4range)),
            CONSTRAINT open_either_chk CHECK (core.all_match(list, '^a|b$', '[1,2]'::int4range)),
            CONSTRAINT open_parted_chk CHECK (core.all_match(list, '^[(]a|b[)]$', '[1,2]'::int4range)),
            CONSTRAINT class_negated_chk CHECK (core.all_match(list, '^[^a]$', '[1,2]'::int4range)),
            CONSTRAINT class_named_chk CHECK (core.all_match(list, '^[[:space:]]$', '[1,2]'::int4range)),
            CONSTRAINT class_equal_chk CHECK (core.all_match(list, '^[[=a=]]$', '[1,2]'::int4range)),
            CONSTRAINT class_any_chk CHECK (core.all_match(list, '^.$', '[1,2]'::int4range)),
            CONSTRAINT class_word_chk CHECK (core.all_match(list, '^\w$', '[1,2]'::int4range)),
            CONSTRAINT class_digit_chk CHECK (core.all_match(list, '^\d$', '[1,2]'::int4range)),
            CONSTRAINT class_folded_chk CHECK (core.all_match(list, '^(?i)a$', '[1,2]'::int4range)),
            CONSTRAINT class_accented_chk CHECK (core.all_match(list, '^é$', '[1,2]'::int4range)),
            CONSTRAINT argument_pattern_chk CHECK (core.all_match(list, pattern, '[1,2]'::int4range)),
            CONSTRAINT argument_no_pattern_chk CHECK (core.all_match(list, NULL, '[1,2]'::int4range)),
            CONSTRAINT argument_lengths_chk CHECK (core.all_match(list, '^a$', lengths)),
            CONSTRAINT argument_no_lengths_chk CHECK (core.all_match(list, '^a$', NULL)),
            CONSTRAINT argument_list_chk CHECK (core.all_distinct(array_remove(list, 'a'))));
        planted := ARRAY(SELECT split_part(regexp_replace(h, '^core\.lists_handed\.(.*?)_chk', '\1:'), ':', 1) || ', ' || split_part(h, ': ', 2)
                           FROM unnest(pg_temp.handed()) AS h WHERE h LIKE 'core.lists\_handed.%' ORDER BY h COLLATE "C");
        handed := cardinality(array_positions(pg_temp.handed(), NULL)) - handed;
        RAISE SQLSTATE 'LS003';
    EXCEPTION
        WHEN SQLSTATE 'LS003' THEN NULL;
        WHEN OTHERS THEN controls := controls || ('the control of what the CHECKs hand could not run: ' || SQLERRM);
    END;
    IF handed IS DISTINCT FROM 2 OR planted IS DISTINCT FROM ARRAY(
            SELECT n || ', an argument this reading does not take apart' FROM unnest('{argument_lengths,argument_list,argument_no_lengths,argument_no_pattern,argument_pattern}'::text[]) AS n)
            || ARRAY(SELECT n || ', a pattern of more than ASCII''s letters and classes'
                       FROM unnest('{class_accented,class_any,class_digit,class_equal,class_folded,class_named,class_negated,class_word}'::text[]) AS n)
            || ARRAY['collated, a list of another collation', 'null, a list that may be NULL']
            || ARRAY(SELECT n || ', an unanchored pattern' FROM unnest('{open_either,open_first,open_last,open_parted}'::text[]) AS n) THEN
        controls := controls || format('what the CHECKs hand was not seen red: %s calls read as right, and %s', handed, planted);
    END IF;

    ----------------------------------------------------------- a key's two sets
    -- Its Spaces, each a Space's id and at most fifty; its operations, whole in tools/db/actions.sql. One bad element hides at no place.
    DECLARE
        key_row constant jsonb := bases -> 'api_keys';
        refused_spaces constant text := '23514 api_keys_space_ids_chk';
        refused_read constant text := '23514 api_keys_read_space_ids_chk';
        refused_cones constant text := '23514 api_keys_spaces_within_chk';
        refused_operations constant text := '23514 api_keys_operations_chk';
        fifty constant text[] := ARRAY(SELECT 's' || i FROM generate_series(1, 50) i);
        one text[];
        c record;
        at integer;
    BEGIN
        failures := failures
            || pg_temp.expect('api_keys.space_ids, a Space twice', 'api_keys', 'space_ids', key_row, '{s1,s1}', refused_spaces)
            || pg_temp.expect('api_keys.space_ids, a Space twice, apart', 'api_keys', 'space_ids', key_row, '{s1,s2,s1}', refused_spaces)
            || pg_temp.expect('api_keys.space_ids, two Spaces', 'api_keys', 'space_ids', key_row, '{s1,s2}', past)
            || pg_temp.expect('api_keys.space_ids, two Spaces that differ in case alone', 'api_keys', 'space_ids', key_row, '{s1,S1}', past)
            || pg_temp.expect('api_keys.space_ids, fifty distinct', 'api_keys', 'space_ids', key_row, fifty::text, past)
            || pg_temp.expect('api_keys.space_ids, fifty-one', 'api_keys', 'space_ids', key_row, (fifty || 's51'::text)::text, refused_spaces)
            || pg_temp.expect('api_keys.space_ids, fifty, the last of them the first again', 'api_keys', 'space_ids', key_row,
                              (fifty[1:49] || 's1'::text)::text, refused_spaces)
            || pg_temp.expect('api_keys.read_space_ids, a Space twice', 'api_keys', 'read_space_ids', key_row, '{s1,s1}', refused_read)
            || pg_temp.expect('api_keys.read_space_ids, two Spaces', 'api_keys', 'read_space_ids', key_row, '{s1,s2}', past)
            || pg_temp.expect('api_keys.read_space_ids, the write cone''s Space, in both', 'api_keys', 'read_space_ids', key_row, ARRAY[space]::text, past)
            || pg_temp.expect('api_keys.read_space_ids, forty-nine beside the write cone''s one', 'api_keys', 'read_space_ids', key_row, fifty[1:49]::text, past)
            || pg_temp.expect('api_keys.read_space_ids, fifty beside the write cone''s one', 'api_keys', 'read_space_ids', key_row, fifty::text, refused_cones)
            || pg_temp.expect('api_keys.read_space_ids, fifty, the write cone''s one among them', 'api_keys', 'read_space_ids', key_row,
                              (fifty[1:49] || space)::text, past)
            || pg_temp.expect('api_keys.read_space_ids, fifty-one', 'api_keys', 'read_space_ids', key_row, (fifty || 's51'::text)::text, refused_read)
            || pg_temp.expect('api_keys.read_space_ids, beside a Space, one of another form', 'api_keys', 'read_space_ids', key_row, '{s1,"s 2"}', refused_read)
            || pg_temp.expect('api_keys.operations, the four', 'api_keys', 'operations', key_row, '{"ingest","search","chat","history"}', past)
            || pg_temp.expect('api_keys.operations, one twice', 'api_keys', 'operations', key_row, '{"search","search"}', refused_operations)
            || pg_temp.expect('api_keys.operations, an operation no key has', 'api_keys', 'operations', key_row, '{"admin"}', refused_operations)
            || pg_temp.expect('api_keys.operations, in another case', 'api_keys', 'operations', key_row, '{"Search"}', refused_operations);
        FOR c IN SELECT * FROM (VALUES
            ('the empty Space', '', false),
            ('spaces alone', '   ', false),
            ('a space first', ' s2', false),
            ('a space last', 's2 ', false),
            ('U+00A0 first', chr(160) || 's2', false),
            ('U+3000 first', chr(12288) || 's2', false),
            ('U+FEFF last', 's2' || chr(65279), false),
            ('a tab last', 's2' || chr(9), false),
            ('a line feed inside', 's' || chr(10) || '2', false),
            ('U+0001 first', chr(1) || 's2', false),
            ('U+0001 inside', 's' || chr(1) || '2', false),
            ('U+001F last', 's2' || chr(31), false),
            ('U+007F last', 's2' || chr(127), false),
            ('U+0080 inside', 's' || chr(128) || '2', false),
            ('U+0085 at both ends', chr(133) || 's2' || chr(133), false),
            ('U+009F last', 's2' || chr(159), false),
            ('a comma inside', 's,2', false),
            ('two Spaces and their comma', 's2,s3', false),
            ('a space inside', 's 2', false),
            ('a slash inside', 's/2', false),
            ('a letter outside ASCII', 's' || chr(233) || '2', false),
            ('a character outside the basic plane', 's' || chr(128512), false),
            ('letters of both cases, digits, _ and -', 'Sp_ace-2', true),
            ('one character', 't', true),
            ('128 characters', repeat('s', 128), true),
            ('129 characters', repeat('s', 129), false),
            ('1024 characters', repeat('s', 1024), false),
            ('1025 characters', repeat('s', 1025), false),
            ('100000 characters', repeat('s', 100000), false)) AS v(what, e, admitted)
        LOOP
            failures := failures || pg_temp.expect(format('api_keys.space_ids, beside a Space, %s', c.what), 'api_keys', 'space_ids', key_row,
                ARRAY['s1', c.e]::text, CASE WHEN c.admitted THEN past ELSE refused_spaces END);
        END LOOP;
        -- One bad element, first, in the middle and last of fifty: a space at its end.
        FOREACH at IN ARRAY ARRAY[1, 25, 50] LOOP
            one := fifty;
            one[at] := one[at] || ' ';
            failures := failures || pg_temp.expect(format('api_keys.space_ids, fifty Spaces, the one at %s untrimmed', at), 'api_keys', 'space_ids',
                key_row, one::text, refused_spaces);
        END LOOP;
    END;

    cases := cardinality(failures);
    failures := array_remove(failures, NULL);
    -- The sweep's own count, so a loop over nothing cannot pass: nine cases a column, for 41 columns; eighteen of core.all_distinct; nineteen of core.all_match; their sixty-eight calls; seven of a key's Spaces, twenty-nine elements, three places; eight of its read cone; four of its operations.
    IF cases <> 41 * 9 + 18 + 19 + 68 + 7 + 29 + 3 + 8 + 4 THEN
        failures := failures || format('the file wrote %s cases, where it holds %s', cases, 41 * 9 + 18 + 19 + 68 + 7 + 29 + 3 + 8 + 4);
    END IF;
    IF cardinality(failures) > 0 OR cardinality(unwritten) > 0 OR cardinality(controls) > 0 THEN
        RAISE EXCEPTION E'lists.sql: % of % case(s) disagree with the lists as this schema holds them%:\n  %',
            cardinality(failures), cases,
            concat(CASE WHEN cardinality(unwritten) > 0 THEN format(', %s array column(s) the file and core do not share', cardinality(unwritten)) END,
                   CASE WHEN cardinality(controls) > 0 THEN format(', and %s control(s) not seen red', cardinality(controls)) END),
            array_to_string(failures || unwritten || controls, E'\n  ');
    END IF;
    RAISE NOTICE 'lists.sql: % cases, each as the schema holds it, over % array columns, every one of core''s; and the sweep seen red', cases,
        (SELECT count(*) FROM written);
END $do$;

ROLLBACK;
