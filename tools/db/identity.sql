-- What a row of project_admins does that a list of administrators in the project's own row could not, exercised on a live schema.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tools/db/identity.sql
-- Run by tools/db/check.ts on the schema it has just installed. EVERY ASSERTION RAISES, the same rule as verify.sql.
-- A TEST OF THE PROPERTY AND NOT OF THE TABLE: the table is type A (services/core/db/additive-tables.json), justified by a property, and a
-- test that writes a row and reads it back proves only that a table exists, and would pass if the justification were false. So each case
-- exhibits the property: a grant names an account and holds its delete, says who granted it and when, and keeps both once revoked.
-- Fixtures live in one project and are removed at the end, which the last block asserts.

\set ON_ERROR_STOP on

-- The file's own names resolve in the catalog alone. A function or an operator of the same name and of an
-- exact type, made in a schema the database's path names, is chosen over pg_catalog's, and this file
-- counts and compares with them: such a cardinality(text[]) answering 0 passes a file that counts its
-- failures, though every case disagrees. pg_temp last: it is never searched for a function or an
-- operator, and listed, it is searched after the catalog for a type or a relation.
SET search_path TO pg_catalog, pg_temp;

DO $identity$
DECLARE
    n       bigint;
    txt     text;
    cname   text;
    pid     CONSTANT text := 'additive_property_probe';
BEGIN
    ---------------------------------------------------------------------------------
    -- 0. The catalog agrees that the integrity these tests exercise is declared: a refusal
    --    proves nothing if the constraint under test is missing.
    ---------------------------------------------------------------------------------
    FOR txt IN
        SELECT want FROM (VALUES
            ('project_admins_subject_fk'), ('project_admins_project_fk'), ('projects_owner_fk')
        ) v(want)
        WHERE NOT EXISTS (SELECT 1 FROM pg_constraint c WHERE c.conname = v.want AND c.contype = 'f')
    LOOP
        RAISE EXCEPTION 'foreign key % does not exist, so nothing below is testing it', txt;
    END LOOP;

    -- RESTRICT, specifically: an account holding an admin grant cannot be deleted out from under it, where a CASCADE would silently
    -- delete the grant.
    FOR txt IN
        SELECT format('%s is ON DELETE %s', c.conname,
                      CASE c.confdeltype WHEN 'a' THEN 'NO ACTION' WHEN 'r' THEN 'RESTRICT'
                                         WHEN 'c' THEN 'CASCADE' WHEN 'n' THEN 'SET NULL'
                                         WHEN 'd' THEN 'SET DEFAULT' ELSE c.confdeltype::text END)
          FROM pg_constraint c
         WHERE c.conname IN ('project_admins_subject_fk', 'projects_owner_fk')
           AND c.confdeltype <> 'r'
    LOOP
        RAISE EXCEPTION 'expected ON DELETE RESTRICT: %', txt;
    END LOOP;

    -- An authorizing fact has one copy: a list of administrators on the project's row, its index or its list CHECK is a second place for it.
    IF EXISTS (
        SELECT 1 FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
          JOIN pg_namespace ns ON ns.oid = c.relnamespace
         WHERE ns.nspname = 'core' AND c.relname = 'projects' AND a.attname = 'administrators'
           AND NOT a.attisdropped
    ) THEN
        RAISE EXCEPTION 'projects.administrators is there: an administrator grant held in two places, '
                        'the array beside project_admins, which is the one copy';
    END IF;
    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
                WHERE ns.nspname = 'core' AND c.relname = 'projects_administrators_idx')
       OR EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_administrators_list_ck') THEN
        RAISE EXCEPTION 'the array''s GIN index or its list CHECK is there without it: the column''s drop is half made';
    END IF;

    -- Fixtures.
    INSERT INTO core.users (subject) VALUES ('probe_owner'), ('probe_admin'), ('probe_no_grant');
    INSERT INTO core.projects (project_id, owner_id, project_name)
         VALUES (pid, 'probe_owner', 'Property probe');

    ---------------------------------------------------------------------------------
    -- 1. An admin grant has referential integrity and provenance.
    ---------------------------------------------------------------------------------
    -- 1a. The table refuses an administrator who is not an account.
    BEGIN
        INSERT INTO core.project_admins (project_id, subject, granted_by)
             VALUES (pid, 'probe_ghost', 'probe_owner');
        RAISE EXCEPTION 'project_admins accepted an administrator who is not an account: the foreign key '
                        'that is the entire justification for this table is not doing anything';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;

    -- 1b. Deleting the account. A grant held as a row RESTRICTS the delete, as projects_owner_fk
    --     restricts the owner's: the whole of the admin set held to one rule. The control, an
    --     account that holds no grant, is deleted.
    INSERT INTO core.project_admins (project_id, subject, granted_by) VALUES (pid, 'probe_admin', 'probe_owner');
    BEGIN
        DELETE FROM core.users WHERE subject = 'probe_admin';
        RAISE EXCEPTION 'an account holding an admin grant was deleted, leaving the grant behind';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    DELETE FROM core.users WHERE subject = 'probe_no_grant';
    IF NOT EXISTS (SELECT 1 FROM core.users WHERE subject = 'probe_admin')
       OR EXISTS (SELECT 1 FROM core.users WHERE subject = 'probe_no_grant') THEN
        RAISE EXCEPTION 'expected the row-held grant''s account to survive and the account with no grant to go';
    END IF;

    -- 1c. PROVENANCE. A row answers who granted it and when, as a membership's answers who added its person and when.
    SELECT format('%s granted by %s', a.subject, a.granted_by) INTO txt
      FROM core.project_admins a WHERE a.project_id = pid AND a.subject = 'probe_admin';
    IF txt <> 'probe_admin granted by probe_owner' THEN
        RAISE EXCEPTION 'provenance did not come back: %', coalesce(txt, '<nothing>');
    END IF;
    IF (SELECT granted_at FROM core.project_admins WHERE project_id = pid AND subject = 'probe_admin') IS NULL THEN
        RAISE EXCEPTION 'granted_at is null, so the grant has no time';
    END IF;

    -- 1d. Revocation keeps the history: who granted and who revoked stay on the row.
    UPDATE core.project_admins SET revoked_at = now(), revoked_by = 'probe_owner'
     WHERE project_id = pid AND subject = 'probe_admin';
    SELECT format('%s / %s', a.granted_by, a.revoked_by) INTO txt
      FROM core.project_admins a WHERE a.project_id = pid AND a.subject = 'probe_admin';
    IF txt <> 'probe_owner / probe_owner' THEN
        RAISE EXCEPTION 'a revoked grant lost its provenance: %', coalesce(txt, '<the row is gone>');
    END IF;

    -- 1e. The tombstone pairing is not vacuous.
    BEGIN
        UPDATE core.project_admins SET revoked_by = NULL WHERE project_id = pid AND subject = 'probe_admin';
        RAISE EXCEPTION 'a revoked grant with no revoking subject was accepted';
    EXCEPTION WHEN check_violation THEN
        GET STACKED DIAGNOSTICS cname = CONSTRAINT_NAME;
        IF cname <> 'project_admins_tombstone_chk' THEN
            RAISE EXCEPTION 'refused by % rather than the tombstone pairing', cname;
        END IF;
    END;
    BEGIN
        UPDATE core.project_admins SET revoked_at = granted_at - interval '1 second'
         WHERE project_id = pid AND subject = 'probe_admin';
        RAISE EXCEPTION 'a revocation dated before its own grant was accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    ---------------------------------------------------------------------------------
    -- 2. Nothing of this survives. A probe that leaves rows behind is a probe that will
    --    be mistaken for data.
    ---------------------------------------------------------------------------------
    DELETE FROM core.project_admins WHERE project_id = pid;
    DELETE FROM core.projects WHERE project_id = pid;
    DELETE FROM core.users WHERE subject LIKE 'probe\_%';

    SELECT (SELECT count(*) FROM core.project_admins) + (SELECT count(*) FROM core.projects) + (SELECT count(*) FROM core.users) INTO n;
    IF n <> 0 THEN RAISE EXCEPTION '% fixture row(s) survived', n; END IF;

    RAISE NOTICE 'identity.sql: project_admins has the integrity and the provenance a list in the project''s row cannot';
END
$identity$;
