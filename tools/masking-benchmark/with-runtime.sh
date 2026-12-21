#!/bin/sh
# A command run beside the NER runtime: the runtime started on the pinned weights, offline, on a Unix socket in a folder only this
# run writes, as tools/gold/real-model.sh starts it; the command run with GB_BENCH_SOCKET and GB_BENCH_RUNTIME naming it, once its
# health answer names its runtime; the runtime's process group stopped whatever happened. The masking benchmark's runs go through it.
#   with-runtime.sh <weights dir> <runtime python> <threads> <runtime log> <command> [<argument>]...
# GB_BENCH_SOCKET_DIR names the folder of the socket (a short path: a Unix socket's is at most 103 bytes on macOS); a fresh one under
# TMPDIR otherwise. Exit: the command's, or 2 when the runtime did not become ready.
set -u
WEIGHTS=$1; PY=$2; THREADS=$3; LOG=$4
shift 4
DIR=$(cd "$(dirname "$0")/../.." && pwd)
S=${GB_BENCH_SOCKET_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/nerb.XXXXXX")}
mkdir -p "$S"
chmod 700 "$S"

stop() {
  if [ -n "${pid:-}" ]; then
    kill -TERM -- "-$pid" 2> /dev/null || kill -TERM "$pid" 2> /dev/null
    i=0; while kill -0 -- "-$pid" 2> /dev/null && [ $i -lt 20 ]; do sleep 0.5; i=$((i + 1)); done
    kill -KILL -- "-$pid" 2> /dev/null
    wait "$pid" 2> /dev/null
  fi
  rm -f "$S/n.sock"
}
trap stop EXIT

# A session of its own, so that the runtime and whatever it starts are one process group, ended as one.
"$PY" -I -c 'import os, sys; os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' \
  env -i PATH=/usr/bin:/bin HOME="${HOME:-/}" HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
  HF_HOME="$S/hf" TOKENIZERS_PARALLELISM=false PYTHONDONTWRITEBYTECODE=1 GB_NER_PYTHON="$PY" GB_NER_DEVICE="${GB_NER_DEVICE:-cpu}" \
  sh "$DIR/services/masker/ner-runtime/start.sh" --model-dir "$WEIGHTS" --uds "$S/n.sock" --threads "$THREADS" \
  > "$LOG" 2>&1 &
pid=$!

# Ready is a health answer that names its runtime, read as real-model.sh reads it.
runtime=''
i=0
while [ $i -lt 600 ]; do
  answer=$(curl -s --max-time 5 --unix-socket "$S/n.sock" http://localhost/health 2> /dev/null || true)
  runtime=$(printf '%s' "$answer" | "$PY" -I -c '
import json, sys
try:
    answer = json.load(sys.stdin)
except (ValueError, RecursionError):
    sys.exit(1)
identity = answer.get("identity") if isinstance(answer, dict) and answer.get("status") == "ok" else None
runtime = identity.get("runtime") if isinstance(identity, dict) else None
if not isinstance(runtime, str) or not runtime or runtime != runtime.strip() or not runtime.isprintable():
    sys.exit(1)
print(runtime)
') && break
  if ! kill -0 "$pid" 2> /dev/null; then break; fi
  sleep 0.5; i=$((i + 1))
done
if [ -z "$runtime" ]; then
  printf '%s\n' "the runtime did not become ready"; cat "$LOG"; exit 2
fi
printf '%s\n' "the runtime ready: $runtime"

# GB_BENCH_ROOT: this process, the root of the run's own processes -- the runtime above and the command below are its children -- which a
# latency series reads apart from the machine's others (latency.ts).
GB_BENCH_SOCKET="$S/n.sock" GB_BENCH_RUNTIME="$runtime" GB_BENCH_ROOT=$$ "$@"
