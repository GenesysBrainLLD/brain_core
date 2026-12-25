-- The actor kinds, held to a canon written apart from the schema that declares them.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/actors.sql
-- Run by tools/db/check.ts against the schema it has just installed, after principal.sql. EVERY ASSERTION HERE RAISES, each disagreement
-- collected first. Each table with an actor column or an identity column is written again below, by hand, as a TEMP table of its name: those
-- columns and the others their CHECKs read, and every such CHECK whole. Nothing is read off the installed catalog, so changing an actor
-- constraint is two edits, and a kind widened in the schema alone is red here. Complete both ways; and each actor column closed, as the
-- planner proves it from the column's own CHECKs. The guarantee is the convention's: a kind under a name that ends otherwise is no actor
-- column here. Each half is seen red in the run, in blocks rolled back, every planted change by its name and nothing else added.
-- @lesson -- no finite list of near misses closes a family of kinds, and a proof trusts the labels the catalog gives: so a second statement
-- of each constraint, the forms the list writes, and the planner's refutation of every other kind.

\set ON_ERROR_STOP on

BEGIN;

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an
-- exact type, made in a schema the database's path names, is chosen over pg_catalog's, and this file
-- counts and compares with them: such a cardinality(text[]) answering 0 passes a file that counts its
-- failures, though every case disagrees. pg_temp last: it is never searched for a function or an
-- operator, and listed, it is searched after the catalog for a type or a relation.
SET LOCAL search_path TO pg_catalog, pg_temp;

---------------------------------------------------------------------------------------- the canon

-- The subject, an API key or the deploy's operator: who acted, in the audit log. A key acts in nobody's name
-- but its own, by its id. The actor is named by trim()'s class, as the schema writes a subject not blank.
CREATE TEMP TABLE audit_logs (
    actor_kind text NOT NULL,
    actor_id text NOT NULL,
    CONSTRAINT audit_logs_actor_kind_chk CHECK (actor_kind IN ('subject', 'api_key', 'system')),
    CONSTRAINT audit_logs_actor_id_chk CHECK (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'
        AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$'))
);

-- Who asked a deletion through its route: an administrator's session, by its subject, or the key of an end user's app, by its lineage;
-- or the account service, through its port, a project alone.
CREATE TEMP TABLE deletion_audits (
    actor_kind text NOT NULL,
    actor_id text NOT NULL,
    kind text NOT NULL,
    CONSTRAINT deletion_audits_actor_of_kind_chk CHECK ((actor_kind = 'api_key') = (kind = 'end_user') AND (actor_kind <> 'system' OR kind = 'project')),
    CONSTRAINT deletion_audits_actor_kind_chk CHECK (actor_kind IN ('subject', 'api_key', 'system')),
    CONSTRAINT deletion_audits_actor_id_chk CHECK (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'
        AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$'))
);

-- Who a release of a request's marked names was served to: the subject of a session or of the edge, or an API key by its
-- lineage, never the operator; named as the audit log names an actor.
CREATE TEMP TABLE release_audits (
    actor_kind text NOT NULL,
    actor_id text NOT NULL,
    CONSTRAINT release_audits_actor_kind_chk CHECK (actor_kind IN ('subject', 'api_key')),
    CONSTRAINT release_audits_actor_id_chk CHECK (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]'
        AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$'))
);

-- Who enqueued an ingest's job: a subject, through its session, or an API key, through its lineage, and then the key
-- itself beside it, exactly for a key's job. A subject's job is its own and written in its own namespace; a key's
-- names the key and its lineage by a key's id and writes in its app's namespace, never a subject's. No DEFAULT: the
-- enqueue names the actor.
CREATE TEMP TABLE ingest_jobs (
    actor_kind text NOT NULL,
    actor_id text NOT NULL,
    key_id text,
    owner_kind text NOT NULL,
    owner_id text NOT NULL,
    CONSTRAINT ingest_jobs_actor_kind_chk CHECK (actor_kind IN ('subject', 'api_key')),
    CONSTRAINT ingest_jobs_actor_chk CHECK ((actor_kind = 'api_key') = (key_id IS NOT NULL)
        AND (actor_kind <> 'subject' OR (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' AND owner_kind = 'subject' AND owner_id = actor_id))
        AND (actor_kind <> 'api_key' OR (owner_kind IN ('app', 'app_end_user') AND actor_id ~ '^key_[a-f0-9]{24}$' AND key_id ~ '^key_[a-f0-9]{24}$')))
);

-- Who created a conversation: a subject, through its session, in its own namespace, or an API key, through its lineage, in its
-- app's or its end user's; named as an ingest's job names its actor. No DEFAULT: the creation names the actor.
CREATE TEMP TABLE conversations (
    actor_kind text NOT NULL,
    actor_id text NOT NULL,
    owner_kind text NOT NULL,
    owner_id text NOT NULL,
    CONSTRAINT conversations_actor_kind_chk CHECK (actor_kind IN ('subject', 'api_key')),
    CONSTRAINT conversations_actor_chk CHECK ((actor_kind <> 'subject' OR (actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]' AND owner_kind = 'subject' AND owner_id = actor_id))
        AND (actor_kind <> 'api_key' OR (owner_kind IN ('app', 'app_end_user') AND actor_id ~ '^key_[a-f0-9]{24}$')))
);

-- Who spoke a turn of a thread: a subject, through its session, or an API key, through its lineage, as its conversation's creator; none on
-- an answer, which the chat's model wrote, nor on a deleted turn's tombstone. A turn's actor, speaker, operation, F, rows shown and namespace
-- stand together; an answer's member; a tombstone's operation alone.
CREATE TEMP TABLE conversation_messages (
    role text NOT NULL,
    speaker text,
    actor_kind text,
    actor_id text,
    idempotency_key_digest text,
    tier3_ns text,
    answer jsonb,
    request_fingerprint text,
    shown jsonb,
    CONSTRAINT conversation_messages_turn_chk CHECK ((role = 'turn') = (speaker IS NOT NULL) AND (role = 'turn') = (actor_kind IS NOT NULL) AND (actor_kind IS NULL) = (actor_id IS NULL)
        AND (role = 'answer') = (idempotency_key_digest IS NULL) AND (role = 'turn') = (tier3_ns IS NOT NULL) AND (role <> 'answer' OR answer IS NOT NULL) AND (role <> 'gone' OR answer IS NULL)
        AND (role = 'turn') = (request_fingerprint IS NOT NULL) AND (role = 'turn') = (shown IS NOT NULL)),
    CONSTRAINT conversation_messages_actor_kind_chk CHECK (actor_kind IN ('subject', 'api_key')),
    CONSTRAINT conversation_messages_actor_chk CHECK (actor_kind IS NULL OR (actor_kind <> 'subject' OR actor_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]')
        AND (actor_kind <> 'api_key' OR actor_id ~ '^key_[a-f0-9]{24}$'))
);

-- Who published a fact its asker's gesture wrote again: a subject, through her session, or an API key, through its lineage, as a turn's
-- actor; with the private fact it copies, the three together, on a fact alone, and none on any other memory id.
CREATE TEMP TABLE memory_ids (
    memory_id text NOT NULL,
    conversation_id text,
    published_from text,
    published_by_kind text,
    published_by_id text,
    CONSTRAINT memory_ids_published_chk CHECK ((published_from IS NULL) = (published_by_kind IS NULL) AND (published_from IS NULL) = (published_by_id IS NULL)
        AND (published_from IS NULL OR (conversation_id IS NOT NULL AND published_from ~ '^[89a-f][0-9a-f]{31}$' AND published_from <> memory_id))),
    CONSTRAINT memory_ids_published_by_kind_chk CHECK (published_by_kind IN ('subject', 'api_key')),
    CONSTRAINT memory_ids_published_by_chk CHECK (published_by_kind IS NULL OR (published_by_kind <> 'subject' OR published_by_id ~ '[^\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]')
        AND (published_by_kind <> 'api_key' OR published_by_id ~ '^key_[a-f0-9]{24}$'))
);

------------------------------------------------------------------------------------ the comparison

-- A column as the comparison reads it: its type, NOT NULL, its DEFAULT as Postgres prints it, and its collation
-- when it is not the database's: a CHECK under a collation that folds case admits what its text refuses.
-- NULL for a column that does not exist.
CREATE FUNCTION pg_temp.collation_of(coll oid) RETURNS text LANGUAGE sql STABLE AS $f$
    SELECT quote_ident(n.nspname) || '.' || quote_ident(c.collname)
    FROM pg_collation c JOIN pg_namespace n ON n.oid = c.collnamespace
    WHERE c.oid = coll AND c.collname <> 'default'
$f$;
CREATE FUNCTION pg_temp.shape(rel oid, num smallint) RETURNS text LANGUAGE sql STABLE AS $f$
    SELECT format_type(a.atttypid, a.atttypmod)
        || coalesce(' COLLATE ' || pg_temp.collation_of(a.attcollation), '')
        || CASE WHEN a.attnotnull THEN ' NOT NULL' ELSE '' END
        || coalesce(' DEFAULT ' || pg_get_expr(d.adbin, d.adrelid), '')
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = rel AND a.attnum = num
$f$;

-- The columns the convention reaches that hold another kind than an actor's, by name, each with why.
CREATE FUNCTION pg_temp.other_kinds() RETURNS TABLE (col text, why text) LANGUAGE sql IMMUTABLE AS $f$
    VALUES ('owner_kind', 'a namespace''s kind, subject, app or app_end_user, beside owner_id the namespace a row is written in'),
           ('audience_owner_kind', 'a vocabulary''s unit''s owner''s row''s namespace''s kind, copied at its insert, beside audience_owner_id'),
           ('created_by_kind', 'the kind of the namespace whose write created a type, subject, app or app_end_user, beside created_by its id'),
           ('replace_kind', 'how an API key replaced the key before it: rotation or adoption'),
           ('slot_kind', 'what the first write admitted under a memory id named: its memory alone, a page or a connector item')
$f$;

-- A name in lower snake case, so that one written in camelCase, with a run of capitals, or in capitals meets the
-- convention as one in snake case does, as the schema's censuses read a name
-- (services/core/src/schema/bearerSecretColumns.test.ts, snakeCase).
CREATE FUNCTION pg_temp.snake_case(col text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
    SELECT regexp_replace(lower(regexp_replace(regexp_replace(col, '([A-Z]+)([A-Z][a-z])', '\1_\2', 'g'),
                                               '([a-z0-9])([A-Z])', '\1_\2', 'g')), '[^a-z0-9]+', '_', 'g')
$f$;

-- Whether a column is an actor column, by the schema's convention: its name, read in snake case, ends in _kind or
-- _kinds, and it is not another kind listed above -- by its name, on every table that has one.
CREATE FUNCTION pg_temp.is_actor_column(col text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
    SELECT pg_temp.snake_case(col) ~ '_kinds?$'
       AND NOT EXISTS (SELECT 1 FROM pg_temp.other_kinds() o WHERE o.col = pg_temp.snake_case(is_actor_column.col))
$f$;

-- And the names of the identity an actor carries: its own, and the subject it acts for.
CREATE FUNCTION pg_temp.identity_columns() RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
    SELECT ARRAY['actor_id', 'subject_id']
$f$;

-- Whether an expression names an actor kind: a kind written as a word anywhere inside one of its
-- strings, in any case -- a value, an array's element, a piece of a pattern. A word is what Postgres
-- reads as one, letters, digits and underscores: 'admin_api_key', an authentication source, is another word.
CREATE FUNCTION pg_temp.names_a_kind(e text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $f$
    SELECT EXISTS (SELECT 1 FROM regexp_matches(e, '''((?:[^'']|'''')*)''', 'g') AS m
                   WHERE m[1] ~* '\m(subject|api_key|system)\M')
$f$;

-- The CHECKs that name an actor kind for something other than an actor, each with the columns it reads: a row's owner, a namespace's kind,
-- 'subject' being a subject's own rows beside an app's and its end users' (packages/kernel-authorization/src/memoryRead.ts) -- a job's, a
-- memory id's, a memory's, a document's and its change row's, a conversation's, and a passage's words', which copy their document's; a vocabulary's unit's and its counts' part's;
-- who asked a person's request; a type's subject, a member of its contract a version's records' residue names a refusal by; the namespace
-- whose write created a type; a mandate, a document's and a job's, a subject's namespace's alone, and the key that wrote a document, none.
CREATE FUNCTION pg_temp.other_uses() RETURNS TABLE (rel text, con text, reads text[]) LANGUAGE sql IMMUTABLE AS $f$
    VALUES ('conversations', 'conversations_owner_kind_chk', ARRAY['owner_kind']),
           ('document_changes', 'document_changes_owner_kind_chk', ARRAY['owner_kind']),
           ('documents', 'documents_owner_kind_chk', ARRAY['owner_kind']),
           ('documents', 'documents_administered_chk', ARRAY['administered', 'owner_kind', 'stage']),
           ('documents', 'documents_writer_key_chk', ARRAY['owner_kind', 'stage', 'writer_key']),
           ('documents', 'documents_records_residue_chk', ARRAY['records_residue', 'stage']),
           ('record_types', 'record_types_created_by_chk', ARRAY['created_by', 'created_by_class', 'created_by_document', 'created_by_kind', 'origin']),
           ('ingest_jobs', 'ingest_jobs_owner_kind_chk', ARRAY['owner_kind']),
           ('ingest_jobs', 'ingest_jobs_administered_chk', ARRAY['administered', 'kind', 'owner_kind']),
           ('memories', 'memories_owner_kind_chk', ARRAY['owner_kind']),
           ('memory_ids', 'memory_ids_owner_kind_chk', ARRAY['owner_kind']),
           ('passage_lexicon', 'passage_lexicon_owner_kind_chk', ARRAY['owner_kind']),
           ('person_requests', 'person_requests_owner_kind_chk', ARRAY['owner_kind']),
           ('vocabulary_parts', 'vocabulary_parts_owner_kind_chk', ARRAY['owner_kind']),
           ('vocabulary_units', 'vocabulary_units_audience_owner_kind_chk', ARRAY['audience_owner_kind'])
$f$;

-- The columns a constraint reads, by name, in one order.
CREATE FUNCTION pg_temp.reads(con oid) RETURNS text[] LANGUAGE sql STABLE AS $f$
    SELECT ARRAY(SELECT a.attname::text FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
                 WHERE k.oid = con ORDER BY a.attname COLLATE "C")
$f$;

-- Every disagreement between the canon above and the schema installed in core, one line each, the
-- constraint or the column it is about first, then a colon, in one order whatever the catalog's;
-- none when they agree.
CREATE FUNCTION pg_temp.disagreements() RETURNS text[] LANGUAGE plpgsql AS $f$
DECLARE
    identity_columns constant text[] := pg_temp.identity_columns();
    canon constant oid := pg_my_temp_schema();
    core constant oid := 'core'::regnamespace;
    out text[] := '{}';
BEGIN
    -- 1. Everything in the canon is installed: each table, each column as declared, the actor and
    --    identity columns and the ones their CHECKs read, each CHECK as written.
    out := out || ARRAY(
        SELECT format('core.%s: the canon holds this table, and core does not', t.relname)
        FROM pg_class t
        WHERE t.relnamespace = canon AND t.relkind = 'r'
          AND NOT EXISTS (SELECT 1 FROM pg_class i WHERE i.relnamespace = core AND i.relname = t.relname AND i.relkind IN ('r', 'p')));
    out := out || ARRAY(
        SELECT format('core.%s.%s: installed %s, canon %s', t.relname, c.attname,
                      coalesce(pg_temp.shape(i.attrelid, i.attnum), 'no such column'), pg_temp.shape(c.attrelid, c.attnum))
        FROM pg_class t
        JOIN pg_attribute c ON c.attrelid = t.oid AND c.attnum > 0 AND NOT c.attisdropped
        JOIN pg_class it ON it.relnamespace = core AND it.relname = t.relname AND it.relkind IN ('r', 'p')
        LEFT JOIN pg_attribute i ON i.attrelid = it.oid AND i.attname = c.attname AND i.attnum > 0 AND NOT i.attisdropped
        WHERE t.relnamespace = canon AND t.relkind = 'r'
          AND pg_temp.shape(i.attrelid, i.attnum) IS DISTINCT FROM pg_temp.shape(c.attrelid, c.attnum));
    out := out || ARRAY(
        SELECT CASE WHEN i.oid IS NULL THEN format('%s: the canon holds it on core.%s, which does not have it', k.conname, t.relname)
                    ELSE format('%s: installed %s, canon %s', k.conname, pg_get_expr(i.conbin, i.conrelid), pg_get_expr(k.conbin, k.conrelid)) END
        FROM pg_class t
        JOIN pg_constraint k ON k.conrelid = t.oid AND k.contype = 'c'
        JOIN pg_class it ON it.relnamespace = core AND it.relname = t.relname AND it.relkind IN ('r', 'p')
        LEFT JOIN pg_constraint i ON i.conrelid = it.oid AND i.conname = k.conname AND i.contype = 'c'
        WHERE t.relnamespace = canon AND t.relkind = 'r'
          AND (i.oid IS NULL OR pg_get_expr(i.conbin, i.conrelid) <> pg_get_expr(k.conbin, k.conrelid)));

    -- 2. And everything of the kind in core is in the canon: every CHECK that reads an actor or an
    --    identity column,
    out := out || ARRAY(
        SELECT DISTINCT format('%s: reads the %s column core.%s.%s, and the canon does not hold it', k.conname,
                               CASE WHEN pg_temp.is_actor_column(a.attname) THEN 'actor' ELSE 'identity' END, t.relname, a.attname)
        FROM pg_constraint k
        JOIN pg_class t ON t.oid = k.conrelid
        JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey)
        WHERE t.relnamespace = core AND k.contype = 'c' AND (pg_temp.is_actor_column(a.attname) OR a.attname = ANY (identity_columns))
          AND NOT EXISTS (SELECT 1 FROM pg_class ct JOIN pg_constraint ck ON ck.conrelid = ct.oid AND ck.contype = 'c'
                          WHERE ct.relnamespace = canon AND ct.relname = t.relname AND ck.conname = k.conname));
    --    every CHECK that reads the whole row of a table holding one, which Postgres records as column 0
    --    and which reads that column too -- a listed other use is held to its columns in part 3 --,
    out := out || ARRAY(
        SELECT format('%s: reads the whole row of core.%s, and with it {%s}, and the canon does not hold it', k.conname, t.relname,
                      array_to_string(ARRAY(SELECT a.attname::text FROM pg_attribute a
                                            WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
                                              AND (pg_temp.is_actor_column(a.attname) OR a.attname = ANY (identity_columns))
                                            ORDER BY a.attname COLLATE "C"), ','))
        FROM pg_constraint k
        JOIN pg_class t ON t.oid = k.conrelid
        WHERE t.relnamespace = core AND k.contype = 'c' AND 0 = ANY (k.conkey)
          AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped
                      AND (pg_temp.is_actor_column(a.attname) OR a.attname = ANY (identity_columns)))
          AND NOT EXISTS (SELECT 1 FROM pg_temp.other_uses() u WHERE u.rel = t.relname AND u.con = k.conname)
          AND NOT EXISTS (SELECT 1 FROM pg_class ct JOIN pg_constraint ck ON ck.conrelid = ct.oid AND ck.contype = 'c'
                          WHERE ct.relnamespace = canon AND ct.relname = t.relname AND ck.conname = k.conname));
    --    every actor and identity column,
    out := out || ARRAY(
        SELECT format('core.%s.%s: an %s column the canon does not hold', t.relname, a.attname,
                      CASE WHEN pg_temp.is_actor_column(a.attname) THEN 'actor' ELSE 'identity' END)
        FROM pg_attribute a
        JOIN pg_class t ON t.oid = a.attrelid
        WHERE t.relnamespace = core AND t.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
          AND (pg_temp.is_actor_column(a.attname) OR a.attname = ANY (identity_columns))
          AND NOT EXISTS (SELECT 1 FROM pg_class ct JOIN pg_attribute ca ON ca.attrelid = ct.oid AND ca.attnum > 0 AND NOT ca.attisdropped
                          WHERE ct.relnamespace = canon AND ct.relname = t.relname AND ca.attname = a.attname));
    --    every CHECK that names an actor kind, unless it is listed as another use,
    out := out || ARRAY(
        SELECT format('%s: names an actor kind on core.%s, and the canon neither holds it nor lists it as another use: %s',
                      k.conname, t.relname, pg_get_expr(k.conbin, k.conrelid))
        FROM pg_constraint k
        JOIN pg_class t ON t.oid = k.conrelid
        WHERE t.relnamespace = core AND k.contype = 'c' AND pg_temp.names_a_kind(pg_get_expr(k.conbin, k.conrelid))
          AND NOT EXISTS (SELECT 1 FROM pg_temp.other_uses() u WHERE u.rel = t.relname AND u.con = k.conname)
          AND NOT EXISTS (SELECT 1 FROM pg_class ct JOIN pg_constraint ck ON ck.conrelid = ct.oid AND ck.contype = 'c'
                          WHERE ct.relnamespace = canon AND ct.relname = t.relname AND ck.conname = k.conname));
    --    and every DEFAULT that names one, which must be an actor column's.
    out := out || ARRAY(
        SELECT format('core.%s.%s: defaults to %s, an actor kind, and is not an actor column of the canon',
                      t.relname, a.attname, pg_get_expr(d.adbin, d.adrelid))
        FROM pg_attrdef d
        JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
        JOIN pg_class t ON t.oid = d.adrelid
        WHERE t.relnamespace = core AND pg_temp.names_a_kind(pg_get_expr(d.adbin, d.adrelid))
          AND NOT (pg_temp.is_actor_column(a.attname)
                   AND EXISTS (SELECT 1 FROM pg_class ct JOIN pg_attribute ca ON ca.attrelid = ct.oid AND ca.attnum > 0 AND NOT ca.attisdropped
                               WHERE ct.relnamespace = canon AND ct.relname = t.relname AND ca.attname = a.attname)));
    --    And each other kind listed is some column's, so that a listing cannot outlive its column and wave a new one
    --    of its name past the census.
    out := out || ARRAY(
        SELECT format('%s: listed as another kind, and no column of core has the name: delete the entry', o.col)
        FROM pg_temp.other_kinds() o
        WHERE NOT EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid
                          WHERE t.relnamespace = core AND t.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
                            AND pg_temp.snake_case(a.attname) = o.col));

    -- 3. Each other use is still one: installed, naming an actor kind, and reading the columns its
    --    entry lists, no more and not the whole row, so a kind column folded into it is not swept
    --    past the canon.
    out := out || ARRAY(
        SELECT format('%s: listed as another use of an actor kind on core.%s, and %s', u.con, u.rel,
                      CASE WHEN k.oid IS NULL THEN 'it is not installed: delete the entry'
                           WHEN NOT pg_temp.names_a_kind(pg_get_expr(k.conbin, k.conrelid)) THEN 'it names none any more: delete the entry'
                           WHEN 0 = ANY (k.conkey) THEN format('it reads the whole row, every column of it, where the entry lists {%s}: a column it reads that the entry does not list belongs in the canon',
                                                              array_to_string(r.listed, ','))
                           ELSE format('it reads {%s} where the entry lists {%s}: a column it reads that the entry does not list belongs in the canon',
                                       array_to_string(pg_temp.reads(k.oid), ','), array_to_string(r.listed, ',')) END)
        FROM pg_temp.other_uses() u
        CROSS JOIN LATERAL (SELECT ARRAY(SELECT x FROM unnest(u.reads) AS x ORDER BY x COLLATE "C") AS listed) r
        LEFT JOIN pg_class t ON t.relnamespace = core AND t.relname = u.rel AND t.relkind IN ('r', 'p')
        LEFT JOIN pg_constraint k ON k.conrelid = t.oid AND k.conname = u.con AND k.contype = 'c'
        WHERE k.oid IS NULL OR NOT pg_temp.names_a_kind(pg_get_expr(k.conbin, k.conrelid))
           OR 0 = ANY (k.conkey) OR pg_temp.reads(k.oid) IS DISTINCT FROM r.listed);

    RETURN ARRAY(SELECT l FROM unnest(out) l ORDER BY l COLLATE "C");
END $f$;

-- What the lines of a run of the comparison name: the text before the first colon of each.
CREATE FUNCTION pg_temp.named(lines text[]) RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
    SELECT coalesce(array_agg(split_part(l, ':', 1)), '{}') FROM unnest(lines) l
$f$;

-- And what the lines a run adds to another's name.
CREATE FUNCTION pg_temp.added(lines text[], before text[]) RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
    SELECT coalesce(array_agg(split_part(l, ':', 1)), '{}') FROM unnest(lines) l WHERE NOT l = ANY (before)
$f$;

------------------------------------------------------------------------ the closure, as Postgres evaluates it

-- The kinds an actor may be, the one list (services/core/src/schema/columns.ts, ACTOR_KINDS), written again here.
CREATE FUNCTION pg_temp.actor_kinds() RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
    SELECT ARRAY['subject', 'api_key', 'system']
$f$;

-- Kinds no actor may be: invented ones, and near misses of the list's own.
CREATE FUNCTION pg_temp.no_actor_kinds() RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
    SELECT ARRAY['robot', 'oidc', 'Subject', 'SUBJECT', ' subject', 'subject ', 'API_KEY', 'api_key ', 'apikey', 'SYSTEM', '']
$f$;

-- Each actor column and the kinds of the list its CHECKs of its own admit, as the canon states them: the list a
-- column's writers may write, which the closure below holds each one to, admitted and no more.
CREATE FUNCTION pg_temp.actor_lists() RETURNS jsonb LANGUAGE sql IMMUTABLE AS $f$
    SELECT jsonb_build_object(
        'audit_logs.actor_kind', ARRAY['subject', 'api_key', 'system'],
        'conversation_messages.actor_kind', ARRAY['subject', 'api_key'],
        'conversations.actor_kind', ARRAY['subject', 'api_key'],
        'deletion_audits.actor_kind', ARRAY['subject', 'api_key', 'system'],
        'ingest_jobs.actor_kind', ARRAY['subject', 'api_key'],
        'memory_ids.published_by_kind', ARRAY['subject', 'api_key'],
        'release_audits.actor_kind', ARRAY['subject', 'api_key'])
$f$;

-- One value, as JSON, written into the column `col` of the probe's table: 'admitted', or the SQLSTATE and the
-- constraint that refused it (the message when there is none). Sent as it is written, never as a plan kept: the probe's
-- table is made again for each column.
CREATE FUNCTION pg_temp.probed(col text, value jsonb) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE
    cname text;
    state text;
    msg text;
BEGIN
    EXECUTE 'INSERT INTO pg_temp.actor_probe SELECT * FROM jsonb_populate_record(NULL::pg_temp.actor_probe, $1)'
        USING jsonb_build_object(col, value);
    RETURN 'admitted';
EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME, state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    RETURN state || ' ' || coalesce(nullif(cname, ''), msg);
END $f$;

-- What, in one of an actor column's CHECKs of its own, the forms the list writes never hold, one item each, none when it holds only
-- theirs: a node other than a column, a constant, an operator, AND, OR or NOT, a NULL test, an array built or coerced, a binary-compatible
-- cast; a function other than cardinality, array_ndims, array_lower and num_nulls; an operator outside pg_catalog. The planner folds a
-- term of constant arguments on the label the catalog gives it, so one reading a setting, a table or the clock under an IMMUTABLE label
-- is a line here by its form, whatever the proof says; pg_catalog's operators are trusted on the catalog's labels.
CREATE FUNCTION pg_temp.foreign_to_the_list(con oid) RETURNS text[] LANGUAGE sql STABLE AS $f$
    SELECT ARRAY(SELECT x FROM (SELECT DISTINCT x FROM (
        SELECT 'a node ' || m[1] AS x FROM regexp_matches(k.conbin::text, '\{([A-Z_]+)', 'g') m
         WHERE m[1] <> ALL (ARRAY['VAR', 'CONST', 'OPEXPR', 'SCALARARRAYOPEXPR', 'BOOLEXPR', 'NULLTEST', 'ARRAYEXPR', 'ARRAYCOERCEEXPR',
                                  'CASETESTEXPR', 'RELABELTYPE', 'FUNCEXPR'])
        UNION ALL
        SELECT 'the function ' || m[1]::oid::regprocedure::text FROM regexp_matches(k.conbin::text, '\{FUNCEXPR :funcid ([0-9]+)', 'g') m
         WHERE m[1]::oid <> ALL (ARRAY['pg_catalog.cardinality(anyarray)'::regprocedure, 'pg_catalog.array_ndims(anyarray)'::regprocedure,
                                       'pg_catalog.array_lower(anyarray,integer)'::regprocedure, 'pg_catalog.num_nulls("any")'::regprocedure]::oid[])
        UNION ALL
        SELECT 'the operator ' || o.oid::regoperator::text FROM regexp_matches(k.conbin::text, '\{(?:OPEXPR|SCALARARRAYOPEXPR) :opno ([0-9]+)', 'g') m
          JOIN pg_operator o ON o.oid = m[1]::oid
         WHERE o.oprnamespace <> 'pg_catalog'::regnamespace) s) d ORDER BY x COLLATE "C")
    FROM pg_constraint k WHERE k.oid = con
$f$;

-- A list of kinds in the order of the actor kinds, any other kind after them in its own order. The planner refutes a list of kinds
-- against the same array alone, so the canon states each in that order, whatever order its entry is written in.
CREATE FUNCTION pg_temp.in_kind_order(kinds text[]) RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
    SELECT ARRAY(SELECT a.k FROM unnest(pg_temp.actor_kinds()) WITH ORDINALITY a(k, i) WHERE a.k = ANY (kinds) ORDER BY a.i)
        || ARRAY(SELECT a.k FROM unnest(kinds) WITH ORDINALITY a(k, i) WHERE NOT a.k = ANY (pg_temp.actor_kinds()) ORDER BY a.i)
$f$;

-- Every way an actor column of core, by the census, is not closed to its list, one line each, the column first, in one order, none when
-- each is; the columns reached and those proved closed, which the run holds to the census. A column's CHECKs of its own are held to the
-- list's forms, then copied onto a probe's table: with constraint_exclusion on, the planner must refute from them alone any kind outside
-- the list (`One-Time Filter: false`), a proof where writing values is a sample; and each kind is written to, a refusal but by 23514 a
-- line. A column with no CHECK of its own or no list, and a list for no column or naming a kind outside the actor kinds, are lines.
CREATE FUNCTION pg_temp.unclosed(lists jsonb, OUT lines text[], OUT reached text[], OUT proven text[]) LANGUAGE plpgsql AS $f$
DECLARE
    core constant oid := 'core'::regnamespace;
    out text[] := '{}';
    c record;
    con record;
    listed text[];
    closure text[];
    foreign_terms text[];
    kind text;
    got text;
    v jsonb;
    named text;
    step text;
    proved boolean;
BEGIN
    reached := '{}';
    proven := '{}';
    PERFORM set_config('constraint_exclusion', 'on', true);
    FOR c IN
        SELECT t.oid AS rel_oid, t.relname::text AS rel, a.attname::text AS col, a.attnum, format_type(a.atttypid, a.atttypmod) AS type,
               pg_temp.collation_of(a.attcollation) AS collation, ty.typcategory = 'A' AS is_list
        FROM pg_attribute a
        JOIN pg_class t ON t.oid = a.attrelid
        JOIN pg_type ty ON ty.oid = a.atttypid
        WHERE t.relnamespace = core AND t.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped AND pg_temp.is_actor_column(a.attname)
        ORDER BY t.relname COLLATE "C", a.attname COLLATE "C"
    LOOP
        named := format('core.%s.%s', c.rel, c.col);
        IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.rel_oid AND k.contype = 'c' AND k.conkey = ARRAY[c.attnum]) THEN
            out := out || format('%s: an actor column with no CHECK of its own, which reads it alone and closes it to a list of the actor kinds', named);
            reached := reached || named;
            CONTINUE;
        END IF;
        EXECUTE format('CREATE TEMP TABLE actor_probe (%I %s%s)', c.col, c.type, coalesce(' COLLATE ' || c.collation, ''));
        FOR con IN SELECT k.oid, k.conname, pg_get_constraintdef(k.oid) AS def FROM pg_constraint k
                   WHERE k.conrelid = c.rel_oid AND k.contype = 'c' AND k.conkey = ARRAY[c.attnum] ORDER BY k.conname COLLATE "C" LOOP
            foreign_terms := pg_temp.foreign_to_the_list(con.oid);
            IF cardinality(foreign_terms) > 0 THEN
                out := out || format('%s: its CHECK %s is not of the forms the list writes: it holds %s, which the planner may fold before it proves',
                                     named, con.conname, array_to_string(foreign_terms, ', '));
            END IF;
            EXECUTE format('ALTER TABLE pg_temp.actor_probe ADD CONSTRAINT %I %s', con.conname, con.def);
        END LOOP;
        listed := CASE WHEN lists ? (c.rel || '.' || c.col) THEN ARRAY(SELECT jsonb_array_elements_text(lists -> (c.rel || '.' || c.col))) END;
        IF listed IS NULL THEN
            out := out || format('%s: an actor column whose list the canon does not state', named);
        ELSE
            -- The closure, proved from the CHECKs alone, to the column's list in the list's order.
            closure := pg_temp.in_kind_order(listed);
            proved := false;
            FOR step IN EXECUTE format('EXPLAIN (COSTS OFF) SELECT 1 FROM pg_temp.actor_probe WHERE %s',
                    CASE WHEN c.is_list THEN format('NOT (%I <@ %L::text[])', c.col, closure) ELSE format('%I <> ALL (%L::text[])', c.col, closure) END) LOOP
                proved := proved OR step LIKE '%One-Time Filter: false%';
            END LOOP;
            IF proved THEN
                proven := proven || named;
            ELSE
                out := out || format('%s: its CHECKs of its own do not prove it closed to %s: the planner refutes no kind outside it', named, closure);
            END IF;
        END IF;
        -- A kind no actor may be, refused by a CHECK; in a list alone, and beside a kind of the column's list.
        FOREACH kind IN ARRAY pg_temp.no_actor_kinds() LOOP
            FOR v IN SELECT x FROM unnest(CASE WHEN c.is_list
                        THEN ARRAY[jsonb_build_array(kind), jsonb_build_array(coalesce(listed[1], 'subject'), kind)] ELSE ARRAY[to_jsonb(kind)] END) x LOOP
                got := pg_temp.probed(c.col, v);
                IF got NOT LIKE '23514 %' THEN
                    out := out || format('%s: %s, no actor''s kind, is %s', named, v,
                                         CASE WHEN got = 'admitted' THEN 'admitted by its CHECKs of its own' ELSE 'refused by ' || got || ', not by a CHECK' END);
                END IF;
            END LOOP;
        END LOOP;
        IF listed IS NOT NULL THEN
            FOREACH kind IN ARRAY pg_temp.actor_kinds() LOOP
                v := CASE WHEN c.is_list THEN jsonb_build_array(kind) ELSE to_jsonb(kind) END;
                got := pg_temp.probed(c.col, v);
                IF kind = ANY (listed) AND got <> 'admitted' THEN
                    out := out || format('%s: %s, of its list, is refused, %s', named, v, got);
                ELSIF NOT kind = ANY (listed) AND got NOT LIKE '23514 %' THEN
                    out := out || format('%s: %s, an actor''s kind outside its list, is %s', named, v,
                                         CASE WHEN got = 'admitted' THEN 'admitted' ELSE 'refused by ' || got || ', not by a CHECK' END);
                END IF;
            END LOOP;
            IF c.is_list AND cardinality(listed) > 1 THEN
                got := pg_temp.probed(c.col, to_jsonb(listed));
                IF got <> 'admitted' THEN out := out || format('%s: %s, its whole list, is refused, %s', named, to_jsonb(listed), got); END IF;
            END IF;
        END IF;
        DROP TABLE pg_temp.actor_probe;
        reached := reached || named;
    END LOOP;
    -- And each list names an actor column of core, of kinds of the actor kinds alone.
    FOR named IN SELECT k FROM jsonb_object_keys(lists) k ORDER BY k COLLATE "C" LOOP
        IF NOT EXISTS (SELECT 1 FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid
                       WHERE t.relnamespace = core AND t.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
                         AND pg_temp.is_actor_column(a.attname) AND t.relname || '.' || a.attname = named) THEN
            out := out || format('%s: the canon states its list, and core has no such actor column: delete the entry', named);
        END IF;
        IF NOT ARRAY(SELECT jsonb_array_elements_text(lists -> named)) <@ pg_temp.actor_kinds() THEN
            out := out || format('%s: its list names a kind outside the actor kinds: %s', named, lists -> named);
        END IF;
    END LOOP;
    lines := ARRAY(SELECT l FROM unnest(out) l ORDER BY l COLLATE "C");
END $f$;

-- What a line of the closure says, as the column it names and a word: the reason a planted column is seen red for, to which the closure's
-- control holds each one, and not its name alone, so that a column red for two reasons holds each on its own.
CREATE FUNCTION pg_temp.closure_reason(line text) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
    SELECT split_part(line, ':', 1) || ' ' || CASE
        WHEN line LIKE '%: an actor column with no CHECK of its own,%' THEN 'no-check'
        WHEN line LIKE '%is not of the forms the list writes%' THEN 'form'
        WHEN line LIKE '%do not prove it closed%' THEN 'unproved'
        WHEN line LIKE '%: an actor column whose list the canon does not state' THEN 'no-list'
        WHEN line LIKE '%, no actor''s kind, is admitted%' THEN 'admits-a-non-kind'
        WHEN line LIKE '%, no actor''s kind, is refused by%' THEN 'a-non-kind-refused-by-no-check'
        WHEN line LIKE '%, of its list, is refused,%' THEN 'refuses-its-list'
        WHEN line LIKE '%, an actor''s kind outside its list, is admitted' THEN 'admits-outside-its-list'
        WHEN line LIKE '%, an actor''s kind outside its list, is refused by%' THEN 'outside-refused-by-no-check'
        WHEN line LIKE '%, its whole list, is refused,%' THEN 'refuses-its-whole-list'
        WHEN line LIKE '%: the canon states its list, and core has no such actor column%' THEN 'a-list-for-no-column'
        WHEN line LIKE '%: its list names a kind outside the actor kinds:%' THEN 'a-list-outside-the-kinds'
        ELSE 'unknown' END
$f$;

-- The columns of `reached` that are neither proved closed nor named by a verdict of their own -- not proved, no CHECK of
-- their own, no list --: a look skipped for one column, its proof among them, is not taken for a column closed.
CREATE FUNCTION pg_temp.unjudged(reached text[], proven text[], lines text[]) RETURNS text[] LANGUAGE sql IMMUTABLE AS $f$
    SELECT ARRAY(SELECT r FROM unnest(reached) r WHERE NOT r = ANY (proven)
                   AND NOT EXISTS (SELECT 1 FROM unnest(lines) l WHERE split_part(pg_temp.closure_reason(l), ' ', 1) = r
                                      AND split_part(pg_temp.closure_reason(l), ' ', 2) IN ('unproved', 'no-check', 'no-list')))
$f$;

----------------------------------------------------------------------- seen red, then the real run

DO $do$
DECLARE
    standing text[] := pg_temp.disagreements();
    unclosed text[];
    reached text[];
    proven text[];
    census text[];
    got text[];
    got_reached text[];
    got_proven text[];
    want text[];
    failures text[] := '{}';
    canon_checks integer;
    canon_columns integer;
    canon_identities integer;
BEGIN
    SELECT u.lines, u.reached, u.proven INTO unclosed, reached, proven FROM pg_temp.unclosed(pg_temp.actor_lists()) u;
    -- The comparison, seen red: 'Subject' admitted beside a job's kinds, a job's kind given a DEFAULT, an audit's kind given another
    -- collation, a constraint of the canon dropped, an identity its CHECK reads made nullable, a job's actor let act for another subject
    -- when its id looks like a key; and, in a block of its own, a table of the canon gone. Each found by its name, and nothing else added.
    BEGIN
        ALTER TABLE core.ingest_jobs DROP CONSTRAINT ingest_jobs_actor_kind_chk,
            ADD CONSTRAINT ingest_jobs_actor_kind_chk CHECK (actor_kind IN ('subject', 'api_key', 'Subject'));
        ALTER TABLE core.ingest_jobs ALTER COLUMN actor_kind SET DEFAULT 'api_key';
        ALTER TABLE core.audit_logs ALTER COLUMN actor_kind TYPE text COLLATE "C";
        ALTER TABLE core.audit_logs DROP CONSTRAINT audit_logs_actor_id_chk;
        ALTER TABLE core.audit_logs ALTER COLUMN actor_id DROP NOT NULL;
        EXECUTE format('ALTER TABLE core.ingest_jobs DROP CONSTRAINT ingest_jobs_actor_chk, '
                       'ADD CONSTRAINT ingest_jobs_actor_chk CHECK ((%s) OR actor_id ~ %L)',
                       (SELECT pg_get_expr(k.conbin, k.conrelid) FROM pg_constraint k
                         WHERE k.conrelid = 'core.ingest_jobs'::regclass AND k.conname = 'ingest_jobs_actor_chk'), '^key_');
        got := pg_temp.disagreements();
        RAISE SQLSTATE 'AC001';
    EXCEPTION
        WHEN SQLSTATE 'AC001' THEN NULL;
        -- Reported on a clean schema alone: on one the real run finds red, what stopped the control --
        -- a table, a column or a constraint it changes gone -- is what that run names already.
        WHEN OTHERS THEN
            IF cardinality(standing) = 0 THEN
                failures := failures || ('the control of the comparison could not run: ' || SQLERRM);
            END IF;
    END;
    want := ARRAY['ingest_jobs_actor_kind_chk', 'core.ingest_jobs.actor_kind', 'core.audit_logs.actor_kind', 'audit_logs_actor_id_chk',
                  'core.audit_logs.actor_id', 'ingest_jobs_actor_chk'];
    IF got IS NOT NULL AND NOT (pg_temp.named(got) @> want AND pg_temp.added(got, standing) <@ want) THEN
        failures := failures || format('the comparison was not seen red: expected %s, got %s',
                                       array_to_string(want, ', '), array_to_string(pg_temp.added(got, standing), ', '));
    END IF;
    got := NULL;
    BEGIN
        DROP TABLE core.audit_logs CASCADE;
        got := pg_temp.disagreements();
        RAISE SQLSTATE 'AC001';
    EXCEPTION
        WHEN SQLSTATE 'AC001' THEN NULL;
        WHEN OTHERS THEN
            IF cardinality(standing) = 0 THEN
                failures := failures || ('the control of a table gone could not run: ' || SQLERRM);
            END IF;
    END;
    want := ARRAY['core.audit_logs'];
    IF got IS NOT NULL AND NOT (pg_temp.named(got) @> want AND pg_temp.added(got, standing) <@ want) THEN
        failures := failures || format('a table of the canon gone was not seen red: expected %s, got %s',
                                       array_to_string(want, ', '), array_to_string(pg_temp.added(got, standing), ', '));
    END IF;

    -- The sweeps, seen red -- and a column listed as another kind gone, its entry then stale: a table planted with two
    -- actor columns, a CHECK on one of them, a CHECK
    -- naming a kind on another column, one holding the kinds inside a pattern, a DEFAULT naming one,
    -- an actor tied to its subject, and a CHECK reading the whole row; a listed other use dropped, a
    -- column folded into another, and a column read through the whole row by a third. The same rule.
    got := NULL;
    BEGIN
        CREATE TABLE core.actors_canon_control (
            actor_kind text CONSTRAINT actors_canon_control_actor_ck CHECK (actor_kind <> ''),
            creator_kind text,
            principal_kind text CONSTRAINT actors_canon_control_kind_ck CHECK (principal_kind = 'API_KEY'),
            requester_kind text CONSTRAINT actors_canon_control_pattern_ck CHECK (requester_kind ~* '^(subject|api_key)$'),
            audience text DEFAULT 'Subject',
            actor_id text,
            subject_id text,
            CONSTRAINT actors_canon_control_tie_ck CHECK (actor_id = subject_id),
            CONSTRAINT actors_canon_control_row_ck CHECK ((row_to_json(actors_canon_control.*) ->> 'actor_id') <> ''));
        ALTER TABLE core.memory_ids DROP CONSTRAINT memory_ids_owner_kind_chk;
        ALTER TABLE core.api_keys DROP COLUMN replace_kind CASCADE;
        ALTER TABLE core.memories ADD COLUMN actors_canon_control_folded text;
        ALTER TABLE core.documents ADD COLUMN actors_canon_control_folded text;
        EXECUTE format('ALTER TABLE core.memories DROP CONSTRAINT memories_owner_kind_chk, '
                       'ADD CONSTRAINT memories_owner_kind_chk CHECK ((%s) AND actors_canon_control_folded IN (%L, %L))',
                       (SELECT pg_get_expr(k.conbin, k.conrelid) FROM pg_constraint k
                         WHERE k.conrelid = 'core.memories'::regclass AND k.conname = 'memories_owner_kind_chk'),
                       'subject', 'api_key');
        EXECUTE format('ALTER TABLE core.documents DROP CONSTRAINT documents_owner_kind_chk, '
                       'ADD CONSTRAINT documents_owner_kind_chk CHECK ((%s) AND coalesce(row_to_json(documents.*) ->> %L, %L) IN (%L, %L))',
                       (SELECT pg_get_expr(k.conbin, k.conrelid) FROM pg_constraint k
                         WHERE k.conrelid = 'core.documents'::regclass AND k.conname = 'documents_owner_kind_chk'),
                       'actors_canon_control_folded', 'subject', 'subject', 'api_key');
        got := pg_temp.disagreements();
        RAISE SQLSTATE 'AC001';
    EXCEPTION
        WHEN SQLSTATE 'AC001' THEN NULL;
        -- As the comparison's control: reported on a clean schema alone.
        WHEN OTHERS THEN
            IF cardinality(standing) = 0 THEN
                failures := failures || ('the control of the sweeps could not run: ' || SQLERRM);
            END IF;
    END;
    want := ARRAY['core.actors_canon_control.actor_kind', 'core.actors_canon_control.creator_kind', 'actors_canon_control_actor_ck',
                  'core.actors_canon_control.principal_kind', 'core.actors_canon_control.requester_kind',
                  'actors_canon_control_kind_ck', 'actors_canon_control_pattern_ck', 'core.actors_canon_control.audience',
                  'core.actors_canon_control.actor_id', 'core.actors_canon_control.subject_id', 'actors_canon_control_tie_ck',
                  'actors_canon_control_row_ck', 'memory_ids_owner_kind_chk', 'memories_owner_kind_chk',
                  'documents_owner_kind_chk', 'replace_kind'];
    IF got IS NOT NULL AND NOT (pg_temp.named(got) @> want AND pg_temp.added(got, standing) <@ want) THEN
        failures := failures || format('the sweeps were not seen red: expected %s, got %s',
                                       array_to_string(want, ', '), array_to_string(pg_temp.added(got, standing), ', '));
    END IF;

    -- The closure, seen red: a table planted with an actor column of each way, each seen red for its reason, not by its name alone --
    -- widened by a kind no actor may be, by one the sample does not write, through an IMMUTABLE function reading a setting or pg_catalog's
    -- output function behind a cast; with no CHECK, or one reading another column; refusing a kind of its list or admitting one outside it;
    -- refused by its type; with no list, or one naming a kind outside the actor kinds --, beside a column closed, the control. Each reason
    -- found and nothing added to what the real run found; every planted column reached, proved closed or named by its verdict.
    got := NULL;
    BEGIN
        PERFORM set_config('extra_float_digits', '1', true);
        CREATE FUNCTION core.actors_closure_control_open() RETURNS boolean LANGUAGE sql IMMUTABLE
            AS $c$ SELECT coalesce(current_setting('genesysbrain.actors_closure_control', true), 'off') = 'on' $c$;
        CREATE TABLE core.actors_closure_control (
            open_kind text CONSTRAINT actors_closure_control_open_kind_chk CHECK (open_kind IN ('subject', 'api_key') OR 'robot' = open_kind),
            zebra_kind text CONSTRAINT actors_closure_control_zebra_kind_chk CHECK (zebra_kind IN ('subject', 'api_key') OR zebra_kind = 'zebra'),
            zebra_kinds text[] CONSTRAINT actors_closure_control_zebra_kinds_chk CHECK (cardinality(zebra_kinds) BETWEEN 1 AND 3
                AND zebra_kinds <@ ARRAY['subject', 'api_key', 'zebra']),
            func_kind text CONSTRAINT actors_closure_control_func_kind_chk CHECK (func_kind IN ('subject', 'api_key') OR core.actors_closure_control_open()),
            form_kind text CONSTRAINT actors_closure_control_form_kind_chk CHECK (form_kind IN ('subject', 'api_key')
                OR (1::float8 / 3)::text = '0.333333333333333'),
            bare_kind text,
            "camelKind" text,
            "delegatorAPIKind" text,
            tied_kind text,
            tied_id text,
            narrow_kind text CONSTRAINT actors_closure_control_narrow_kind_chk CHECK (narrow_kind = 'subject'),
            wide_kind text CONSTRAINT actors_closure_control_wide_kind_chk CHECK (wide_kind IN ('subject', 'api_key', 'system')),
            short_kind varchar(7) CONSTRAINT actors_closure_control_short_kind_chk CHECK (short_kind IN ('subject', 'api_key', 'system')),
            typed_kind varchar(6) CONSTRAINT actors_closure_control_typed_kind_chk CHECK (typed_kind = 'system'),
            unlisted_kind text CONSTRAINT actors_closure_control_unlisted_kind_chk CHECK (unlisted_kind = 'subject'),
            robot_kind text CONSTRAINT actors_closure_control_robot_kind_chk CHECK (robot_kind IN ('subject', 'robot')),
            overlap_kinds text[] CONSTRAINT actors_closure_control_overlap_kinds_chk CHECK (overlap_kinds && ARRAY['subject', 'api_key']),
            refusing_kinds text[] CONSTRAINT actors_closure_control_refusing_kinds_chk CHECK (cardinality(refusing_kinds) = 1
                AND refusing_kinds <@ ARRAY['subject', 'api_key']),
            closed_kinds text[] CONSTRAINT actors_closure_control_closed_kinds_chk CHECK (cardinality(closed_kinds) BETWEEN 1 AND 2
                AND closed_kinds <@ ARRAY['subject', 'api_key'] AND (cardinality(closed_kinds) = 1 OR closed_kinds @> ARRAY['subject', 'api_key'])),
            CONSTRAINT actors_closure_control_tied_chk CHECK (tied_kind = 'subject' AND tied_id IS NOT NULL));
        SELECT u.lines, u.reached, u.proven INTO got, got_reached, got_proven FROM pg_temp.unclosed(pg_temp.actor_lists() || jsonb_build_object(
            'actors_closure_control.open_kind', ARRAY['subject', 'api_key'], 'actors_closure_control.zebra_kind', ARRAY['subject', 'api_key'],
            'actors_closure_control.zebra_kinds', ARRAY['subject', 'api_key'], 'actors_closure_control.func_kind', ARRAY['subject', 'api_key'],
            'actors_closure_control.form_kind', ARRAY['subject', 'api_key'], 'actors_closure_control.bare_kind', ARRAY['subject'],
            'actors_closure_control.camelKind', ARRAY['subject'], 'actors_closure_control.delegatorAPIKind', ARRAY['subject'],
            'actors_closure_control.tied_kind', ARRAY['subject'], 'actors_closure_control.narrow_kind', ARRAY['subject', 'api_key'],
            'actors_closure_control.wide_kind', ARRAY['subject'], 'actors_closure_control.short_kind', ARRAY['subject', 'api_key', 'system'],
            'actors_closure_control.typed_kind', ARRAY['system'], 'actors_closure_control.robot_kind', ARRAY['subject', 'robot'],
            'actors_closure_control.overlap_kinds', ARRAY['subject', 'api_key'], 'actors_closure_control.refusing_kinds', ARRAY['subject', 'api_key'],
            'actors_closure_control.closed_kinds', ARRAY['api_key', 'subject'], 'actors_closure_control.gone_kind', ARRAY['subject'])) u;
        RAISE SQLSTATE 'AC001';
    EXCEPTION
        WHEN SQLSTATE 'AC001' THEN NULL;
        -- As the other controls': reported on a clean schema alone.
        WHEN OTHERS THEN
            IF cardinality(standing) = 0 AND cardinality(unclosed) = 0 THEN
                failures := failures || ('the control of the closure could not run: ' || SQLERRM);
            END IF;
    END;
    want := ARRAY(SELECT 'core.actors_closure_control.' || w FROM unnest(ARRAY[
                  'open_kind unproved', 'open_kind admits-a-non-kind', 'zebra_kind unproved', 'zebra_kinds unproved', 'func_kind form',
                  'form_kind form', 'bare_kind no-check', 'camelKind no-check', 'delegatorAPIKind no-check', 'tied_kind no-check',
                  'narrow_kind refuses-its-list', 'wide_kind unproved', 'wide_kind admits-outside-its-list',
                  'short_kind a-non-kind-refused-by-no-check', 'short_kind admits-a-non-kind', 'typed_kind a-non-kind-refused-by-no-check',
                  'typed_kind outside-refused-by-no-check', 'unlisted_kind no-list', 'robot_kind admits-a-non-kind', 'overlap_kinds unproved',
                  'overlap_kinds admits-a-non-kind', 'refusing_kinds refuses-its-whole-list']) w)
            || ARRAY['actors_closure_control.robot_kind a-list-outside-the-kinds', 'actors_closure_control.gone_kind a-list-for-no-column'];
    IF got IS NOT NULL AND NOT (ARRAY(SELECT pg_temp.closure_reason(l) FROM unnest(got) l) @> want
                                AND ARRAY(SELECT pg_temp.closure_reason(l) FROM unnest(got) l WHERE NOT l = ANY (unclosed)) <@ want) THEN
        failures := failures || format('the closure was not seen red for each reason: expected %s, got %s', array_to_string(want, ', '),
                                       array_to_string(ARRAY(SELECT pg_temp.closure_reason(l) FROM unnest(got) l WHERE NOT l = ANY (unclosed)), ', '));
    END IF;
    IF got IS NOT NULL AND NOT got_reached @> ARRAY(SELECT 'core.actors_closure_control.' || c FROM unnest(ARRAY['open_kind', 'zebra_kind',
            'zebra_kinds', 'func_kind', 'form_kind', 'bare_kind', 'camelKind', 'delegatorAPIKind', 'tied_kind', 'narrow_kind', 'wide_kind',
            'short_kind', 'typed_kind', 'unlisted_kind', 'robot_kind', 'overlap_kinds', 'refusing_kinds', 'closed_kinds']) c) THEN
        failures := failures || format('the closure did not reach every planted actor column: it reached %s', array_to_string(got_reached, ', '));
    END IF;
    IF got IS NOT NULL AND (cardinality(pg_temp.unjudged(got_reached, got_proven, got)) > 0
                            OR NOT 'core.actors_closure_control.closed_kinds' = ANY (got_proven)) THEN
        failures := failures || format('the closure proved closed %s, the control among them, and judged no verdict of %s',
                                       array_to_string(got_proven, ', '), array_to_string(pg_temp.unjudged(got_reached, got_proven, got), ', '));
    END IF;

    -- And the real run, on the schema as installed.
    SELECT count(*) INTO canon_checks FROM pg_constraint k JOIN pg_class t ON t.oid = k.conrelid
        WHERE t.relnamespace = pg_my_temp_schema() AND k.contype = 'c';
    SELECT count(*) INTO canon_columns FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid
        WHERE t.relnamespace = pg_my_temp_schema() AND a.attnum > 0 AND pg_temp.is_actor_column(a.attname);
    SELECT count(*) INTO canon_identities FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid
        WHERE t.relnamespace = pg_my_temp_schema() AND a.attnum > 0 AND a.attname = ANY (pg_temp.identity_columns());
    IF canon_checks = 0 OR canon_columns = 0 OR canon_identities = 0 THEN
        failures := failures || 'the canon holds no CHECK, no actor column or no identity column, so nothing is compared'::text;
    END IF;
    census := ARRAY(SELECT format('core.%s.%s', t.relname, a.attname) FROM pg_attribute a JOIN pg_class t ON t.oid = a.attrelid
                    WHERE t.relnamespace = 'core'::regnamespace AND t.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped
                      AND pg_temp.is_actor_column(a.attname)
                    ORDER BY t.relname COLLATE "C", a.attname COLLATE "C");
    IF reached IS DISTINCT FROM census OR cardinality(census) = 0 THEN
        failures := failures || format('the closure reached %s, where the census finds %s', array_to_string(reached, ', '), array_to_string(census, ', '));
    END IF;
    IF cardinality(pg_temp.unjudged(reached, proven, unclosed)) > 0 THEN
        failures := failures || format('the closure neither proved closed nor judged %s', array_to_string(pg_temp.unjudged(reached, proven, unclosed), ', '));
    END IF;
    failures := failures || standing || unclosed;

    IF cardinality(failures) > 0 THEN
        RAISE EXCEPTION E'actors.sql: % disagreement(s) between the canon of the actor kinds and the installed schema:\n  %',
            cardinality(failures), array_to_string(failures, E'\n  ');
    END IF;
    RAISE NOTICE 'actors.sql: the installed schema holds the canon, % CHECKs, % actor columns and % identity columns, and nothing of the kind outside it; each of the % actor columns of core closed to its list, as the planner proves from its CHECKs of its own, which hold the forms the list writes alone, and each kind of its list admitted; the comparison, the sweeps and the closure were seen red as well',
        canon_checks, canon_columns, canon_identities, cardinality(census);
END $do$;

ROLLBACK;
