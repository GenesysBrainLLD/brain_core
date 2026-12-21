#!/bin/sh
# A command run beside the identity step's judge (services/masker/judge-runtime/), as with-runtime.sh runs one beside the NER: the judge
# started on its pinned weights, offline, on a Unix socket in the run's folder, in a session of its own; the command run with
# GB_JUDGE_SOCKET and GB_JUDGE_FINGERPRINT naming it once its health answer names its fingerprint; its process group stopped at the end.
#   with-judge.sh <weights dir> <judge python> <judge log> <command> [<argument>]...
# GB_BENCH_SOCKET_DIR names the folder of the socket, a short path. Exit: the command's, or 2 when the judge did not become ready.
set -u
WEIGHTS=$1; PY=$2; LOG=$3
shift 3
DIR=$(cd "$(dirname "$0")/../.." && pwd)
S=${GB_BENCH_SOCKET_DIR:?the folder of the sockets}
mkdir -p "$S"
chmod 700 "$S"

stop() {
  if [ -n "${pid:-}" ]; then
    kill -TERM -- "-$pid" 2> /dev/null || kill -TERM "$pid" 2> /dev/null
    i=0; while kill -0 -- "-$pid" 2> /dev/null && [ $i -lt 20 ]; do sleep 0.5; i=$((i + 1)); done
    kill -KILL -- "-$pid" 2> /dev/null
    wait "$pid" 2> /dev/null
  fi
  rm -f "$S/j.sock"
}
trap stop EXIT

"$PY" -I -c 'import os, sys; os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' \
  env -i PATH=/usr/bin:/bin HOME="${HOME:-/}" HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
  HF_HOME="$S/jhf" TOKENIZERS_PARALLELISM=false PYTHONDONTWRITEBYTECODE=1 GB_JUDGE_PYTHON="$PY" \
  sh "$DIR/services/masker/judge-runtime/start.sh" --model-dir "$WEIGHTS" --uds "$S/j.sock" \
  > "$LOG" 2>&1 &
pid=$!

# Ready is a health answer that names its fingerprint, 64 lowercase hex.
fingerprint=''
i=0
while [ $i -lt 600 ]; do
  answer=$(curl -s --max-time 5 --unix-socket "$S/j.sock" http://localhost/health 2> /dev/null || true)
  fingerprint=$(printf '%s' "$answer" | "$PY" -I -c '
import json, re, sys
try:
    answer = json.load(sys.stdin)
except (ValueError, RecursionError):
    sys.exit(1)
identity = answer.get("identity") if isinstance(answer, dict) and answer.get("status") == "ok" else None
fingerprint = identity.get("fingerprint") if isinstance(identity, dict) else None
if not isinstance(fingerprint, str) or not re.fullmatch("[0-9a-f]{64}", fingerprint):
    sys.exit(1)
print(fingerprint)
') && break
  if ! kill -0 "$pid" 2> /dev/null; then break; fi
  sleep 0.5; i=$((i + 1))
done
if [ -z "$fingerprint" ]; then
  printf '%s\n' "the judge did not become ready"; cat "$LOG"; exit 2
fi
printf '%s\n' "the judge ready: $fingerprint"
GB_JUDGE_SOCKET="$S/j.sock" GB_JUDGE_FINGERPRINT="$fingerprint" "$@"
