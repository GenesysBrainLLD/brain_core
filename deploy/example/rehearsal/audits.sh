#!/bin/sh
# The operator's reader of a project's audits, which the rehearsal is given as GENESYSBRAIN_REHEARSAL_AUDIT:
# the lines of core.audit_logs of its requests served in clear and those of core.release_audits, one JSON object a line, its `table` and
# each column of its row by its name, by their time and then their id. It reads alone, as a role that may read those two tables
# (audits-role.sql). Its one argument, the project's id, is held to its form before any statement, and is the statement's parameter, never
# its text. An installation whose database is reached otherwise changes the command, and not what it prints.
set -eu
LC_ALL=C
export LC_ALL
case "$#:${1:-}" in
  1:prj_*[!0-9a-f]*) id= ;;
  1:prj_????????????????????????) id=$1 ;;
  *) id= ;;
esac
if [ -z "$id" ]; then
  echo "usage: audits.sh <a project's id: prj_ and 24 lowercase hexadecimal digits>" >&2
  exit 2
fi
exec kubectl --namespace=genesysbrain exec --stdin database-0 --container=postgres -- \
  psql --username=rehearsal_audits --dbname=genesysbrain --no-password --no-psqlrc --quiet --tuples-only --no-align \
  --set=ON_ERROR_STOP=1 --set=project="$id" <<'SQL'
SET TIME ZONE 'UTC';
SELECT line FROM (
  SELECT occurred_at, id, pg_catalog.jsonb_build_object('table', 'audit_logs') || pg_catalog.to_jsonb(a) AS line
  FROM core.audit_logs a WHERE project_id = $1 AND action = 'served_in_clear'
  UNION ALL
  SELECT occurred_at, id, pg_catalog.jsonb_build_object('table', 'release_audits') || pg_catalog.to_jsonb(r)
  FROM core.release_audits r WHERE project_ref = $1
) audits ORDER BY occurred_at, id
\bind :project \g
SQL
