#!/bin/sh
# Starts the identity judge's runtime (server.py) with the pinned model's manifest (model.json). GB_JUDGE_PYTHON is the
# interpreter of the environment `uv sync --frozen` made from this directory's uv.lock; the other arguments are the
# server's: --model-dir (the weights, by revision), and --uds PATH or --port N (loopback only).
set -eu
DIR=$(cd "$(dirname "$0")" && pwd)
# The manifest is this directory's model.json, the masker's pinned description: a second --manifest would win over it
# (argparse keeps the last), and the runtime would serve another model under the same start.
for arg in "$@"; do
    case "$arg" in
        --manifest|--manifest=*) echo "start.sh: the manifest is this directory's model.json, never another" >&2; exit 2 ;;
    esac
done
exec "${GB_JUDGE_PYTHON:?the runtime interpreter, from uv sync --frozen}" -I "$DIR/server.py" --manifest "$DIR/model.json" "$@"
