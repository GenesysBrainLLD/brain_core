#!/bin/sh
# The masking benchmark's sets of single texts through the real model: run.ts measure beside the NER runtime (with-runtime.sh), then
# run.ts score, of the sets named, each by --set, none by default, into a folder of the run's own.
#   run.sh <weights dir> <runtime python> <out dir> <threads> --set <name> [--set <name>]...
# Exit: run.ts's, or 2 when the runtime did not become ready.
set -u
WEIGHTS=$1; PY=$2; OUT=$3; THREADS=$4
shift 4
DIR=$(cd "$(dirname "$0")/../.." && pwd)
mkdir -p "$OUT"
sh "$DIR/tools/masking-benchmark/with-runtime.sh" "$WEIGHTS" "$PY" "$THREADS" "$OUT/runtime.log" \
  sh -c 'd=$1; o=$2; shift 2; "$d/tools/node" "$d/tools/masking-benchmark/run.ts" measure --socket "$GB_BENCH_SOCKET" --runtime "$GB_BENCH_RUNTIME" --out "$o" "$@"' measure "$DIR" "$OUT" "$@" || exit $?
"$DIR/tools/node" "$DIR/tools/masking-benchmark/run.ts" score --out "$OUT" "$@" --commit "$(git -C "$DIR" rev-parse HEAD)" --weights "$WEIGHTS"
