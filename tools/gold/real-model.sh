#!/bin/sh
# The gold sets through the real model, as the CI job runs it (.github/workflows/ci.yml, real-model): the runtime
# started on the pinned weights, offline -- the Hub's client told so, and the runtime in a network namespace of its own
# where the runner allows one, which the log says with a control from inside and from outside --, every set of
# tools/gold/sets.ts read through the real mask() (services/masker/src/testing/gold/run.ts) -- the gold set and the
# detection set's two parts, a part the tree leaves out as a private dataset said and not run --, and the runtime's
# process group stopped whatever happened. Its exit is the sets': 0 every outcome as pinned, 1 one changed, 2 a set could
# not run.
#   real-model.sh <weights dir> <runtime python> <report.json>
set -u
WEIGHTS=$1; PY=$2; REPORT=$3
DIR=$(cd "$(dirname "$0")/../.." && pwd)
# A short path: a Unix socket's is at most 103 bytes on macOS, 107 on Linux.
S=$(mktemp -d "${RUNNER_TEMP:-/tmp}/ner.XXXXXX")
chmod 700 "$S"
THREADS=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 2)

# The namespace: a user namespace of the runner's own first, then one sudo makes; none on a machine without unshare.
isolate=''
if command -v unshare > /dev/null 2>&1; then
  if unshare --user --map-root-user --net true 2> /dev/null; then
    isolate='unshare --user --map-root-user --net --'
  elif sudo -n unshare --net true 2> /dev/null; then
    isolate="sudo -n unshare --net -- setpriv --reuid=$(id -u) --regid=$(id -g) --init-groups --"
  fi
fi
if [ -n "$isolate" ]; then
  outside=$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://huggingface.co/ 2>&1)
  inside=$($isolate curl -s -o /dev/null -w '%{http_code}' --max-time 5 https://huggingface.co/ 2>&1)
  echo "network: the runtime in a namespace of its own ($isolate); https://huggingface.co/ from outside it: $outside, from inside it: $inside"
  case "$inside" in 000*) ;; *) echo "network: the namespace reached the network; refused"; exit 2 ;; esac
else
  echo 'network: no network namespace on this machine; the runtime runs offline by HF_HUB_OFFLINE alone'
fi

stop() {
  if [ -n "${pid:-}" ]; then
    kill -TERM -- "-$pid" 2> /dev/null || kill -TERM "$pid" 2> /dev/null
    i=0; while kill -0 -- "-$pid" 2> /dev/null && [ $i -lt 20 ]; do sleep 0.5; i=$((i + 1)); done
    kill -KILL -- "-$pid" 2> /dev/null
    wait "$pid" 2> /dev/null
  fi
  # Found by this run's own socket, which its command line names: another runtime on the machine is never this one.
  left=$(pgrep -f "$S/n.sock" 2> /dev/null || true)
  if [ -n "$left" ]; then echo "the runtime outlived its group, ended: $left"; sudo -n kill -KILL $left 2> /dev/null || kill -KILL $left 2> /dev/null; fi
  rm -rf "$S"
}
trap stop EXIT

t0=$(date +%s)
# A session of its own, so that the runtime and whatever it starts are one process group, ended as one: made by the
# runtime's own interpreter, which every system here has, where setsid(1) is Linux's alone.
"$PY" -I -c 'import os, sys; os.setsid(); os.execvp(sys.argv[1], sys.argv[1:])' \
  $isolate env -i PATH=/usr/bin:/bin HOME="${HOME:-/}" HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
  HF_HOME="$S/hf" TOKENIZERS_PARALLELISM=false PYTHONDONTWRITEBYTECODE=1 GB_NER_PYTHON="$PY" \
  sh "$DIR/services/masker/ner-runtime/start.sh" --model-dir "$WEIGHTS" --uds "$S/n.sock" --threads "$THREADS" \
  > "$S/runtime.log" 2>&1 &
pid=$!

# Ready is a health answer that names its runtime: "ok", an identity, and in it a runtime string -- printable, not empty,
# nothing around it --, which the gold set is then run with. The runtime answers "ok" only once its identity is set
# (server.py, Runtime.loaded), and this reads the identity all the same: an "ok" with a null identity names no runtime
# to run the gold set with. Any other answer, or none, is asked again, within the bound; past it, or once the runtime
# has ended, the script fails with the last answer it read. Printed with printf: dash's echo reads backslashes.
health=''
runtime=''
i=0
while [ $i -lt 600 ]; do
  answer=$(curl -s --max-time 5 --unix-socket "$S/n.sock" http://localhost/health 2> /dev/null || true)
  if [ -n "$answer" ]; then health=$answer; fi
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
  printf '%s\n' "the runtime did not become ready; its last answer: ${health:-none}"; cat "$S/runtime.log"; exit 2
fi
printf '%s\n' "the runtime ready in $(( $(date +%s) - t0 )) s: $health"

"$DIR/tools/node" "$DIR/services/masker/src/testing/gold/run.ts" --socket "$S/n.sock" --runtime "$runtime" --report "$REPORT"
code=$?
echo "the gold set, exit $code, in $(( $(date +%s) - t0 )) s with the runtime's start"
exit $code
