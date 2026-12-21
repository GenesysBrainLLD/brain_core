#!/bin/sh
# The identity bench on the real model, one command: the runtime started on the pinned weights by
# with-runtime.sh, the bench run beside it on the corpus's folder, its report, times and verdict written to the output folder, and the
# runtime's socket folder left as it was found: made and removed here unless GB_BENCH_SOCKET_DIR names one. Told to stop (INT, TERM,
# HUP), it ends the bench and the runtime and drops the scratch databases the bench made, named with the pid it writes in that folder;
# --clear does the same for what a SIGKILL left in a socket folder.
#   run.sh <corpus folder> <weights dir> <runtime python> <out dir>
#   run.sh --clear <socket folder>
# Exit: the bench's, 1 for a red verdict; 2 when the runtime did not become ready; 128 and the signal's number when told to stop.
set -u
DIR=$(cd "$(dirname "$0")/../.." && pwd)
PSQL=${GENESYSBRAIN_PSQL:-psql}

# A process of this bench: one alive whose command line runs bench.real.ts, so a pid file left long ago signals nothing else.
ours() { [ -n "$1" ] && ps -o command= -p "$1" 2> /dev/null | grep -q 'identity-bench/bench\.real\.ts'; }

# The run's processes ended: with-runtime.sh and what it started, whose trap stops the runtime; the bench's runner, which ends the
# bench's own; what still names the folder's socket, which is the runtime's. Each is given 30 s to end, then killed.
end_run() {
  bench=''; runner=''
  if [ -f "$1/bench.pid" ]; then read -r bench runner < "$1/bench.pid"; fi
  if [ -n "${child:-}" ]; then pkill -TERM -P "$child" 2> /dev/null; kill -TERM "$child" 2> /dev/null; fi
  if ours "$runner"; then kill -TERM "$runner"; fi
  pkill -TERM -f "$1/n.sock" 2> /dev/null
  pkill -TERM -f "$1/j.sock" 2> /dev/null
  i=0
  while [ $i -lt 60 ] && { ours "$bench" || ours "$runner" || pgrep -f "$1/n.sock" > /dev/null || pgrep -f "$1/j.sock" > /dev/null; }; do sleep 0.5; i=$((i + 1)); done
  for p in "$bench" "$runner"; do if ours "$p"; then kill -KILL "$p"; fi; done
  pkill -KILL -f "$1/n.sock" 2> /dev/null
  pkill -KILL -f "$1/j.sock" 2> /dev/null
  return 0
}

# What a run leaves in its socket folder once nothing of it runs: the scratch databases named with the bench's pid, the runtime's
# socket and lock, the pid file. A database of another process is never touched.
clear_folder() {
  if [ -f "$1/bench.pid" ]; then
    read -r bench runner < "$1/bench.pid"
    case $bench in ''|*[!0-9]*) printf '%s\n' "run.sh: $1/bench.pid names no pid" >&2; return 1 ;; esac
    for db in $("$PSQL" "$DATABASE_URL" -Atc "SELECT datname FROM pg_database WHERE datname ~ '^genesysbrain_repository_test_${bench}_[0-9a-f]{8}\$'"); do
      "$PSQL" "$DATABASE_URL" -qc "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" || return 1
    done
  fi
  rm -f "$1/n.sock" "$1/n.sock.lock" "$1/j.sock" "$1/j.sock.lock" "$1/bench.pid"
}

if [ "${1:-}" = --clear ]; then
  if [ $# -ne 2 ] || [ ! -d "$2" ]; then printf '%s\n' 'run.sh --clear <socket folder>' >&2; exit 2; fi
  end_run "$2"
  clear_folder "$2" || exit 1
  rmdir "$2"
  exit
fi

CORPUS=$1; WEIGHTS=$2; PY=$3; OUT=$4
mkdir -p "$OUT"
if [ -n "${GB_BENCH_SOCKET_DIR:-}" ]; then S=$GB_BENCH_SOCKET_DIR; MADE=''; else S=$(mktemp -d "${TMPDIR:-/tmp}/idb.XXXXXX"); MADE=$S; fi

child=''
stopped() {
  trap '' INT TERM HUP
  end_run "$S"
  if [ -n "$child" ]; then wait "$child" 2> /dev/null; fi
  clear_folder "$S"
  if [ -n "$MADE" ]; then rmdir "$MADE" 2> /dev/null; fi
  exit "$1"
}
trap 'stopped 130' INT
trap 'stopped 143' TERM
trap 'stopped 129' HUP

# The identity step's judge beside it where GB_JUDGE_WEIGHTS and GB_JUDGE_PYTHON name one, its answers kept in GB_JUDGE_MEMO.
JUDGE=''
if [ -n "${GB_JUDGE_WEIGHTS:-}" ]; then JUDGE="sh $DIR/tools/identity-bench/with-judge.sh ${GB_JUDGE_WEIGHTS} ${GB_JUDGE_PYTHON:?GB_JUDGE_PYTHON names the judge runtime interpreter} $OUT/judge.log"; fi
# In the background, so that a signal is taken at once: a shell waiting on a command in the foreground takes it only once that ends.
GB_BENCH_SOCKET_DIR=$S GB_IDENTITY_CORPUS=$CORPUS GB_IDENTITY_OUT=$OUT $JUDGE sh "$DIR/tools/masking-benchmark/with-runtime.sh" "$WEIGHTS" "$PY" 12 \
  "$OUT/runtime.log" "$DIR/tools/node" --test --test-concurrency=1 "$DIR/tools/identity-bench/bench.real.ts" &
child=$!
wait "$child"
code=$?
clear_folder "$S"
if [ -n "$MADE" ]; then rmdir "$MADE" 2> /dev/null; fi
exit $code
