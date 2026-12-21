-- The role the operator's reader of the audits signs in as (audits.sh), made for a rehearsal and dropped after it: it may read
-- core.audit_logs and core.release_audits and nothing else, and its transactions write nothing. It has no
-- password, and the database asks one of whoever comes over the network: it is let in inside the database's own pod alone.
BEGIN;
CREATE ROLE rehearsal_audits LOGIN;
ALTER ROLE rehearsal_audits SET default_transaction_read_only = on;
GRANT USAGE ON SCHEMA core TO rehearsal_audits;
GRANT SELECT ON core.audit_logs, core.release_audits TO rehearsal_audits;
COMMIT;
