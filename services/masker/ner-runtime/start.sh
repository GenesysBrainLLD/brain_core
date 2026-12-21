#!/bin/sh
# Starts the masker's NER runtime (server.py) with the pinned model's manifest (model.json). GB_NER_PYTHON is the
# interpreter of the environment `uv sync --frozen` made from this directory's uv.lock, or on Linux with an NVIDIA GPU
# from cuda13/'s, there with GB_NER_DEVICE=cuda; the other arguments are the server's: --model-dir (the weights, by
# revision), and --uds PATH or --port N (loopback only), and --threads.
set -eu
DIR=$(cd "$(dirname "$0")" && pwd)
# The manifest is this directory's model.json, the masker's pinned description: a second --manifest would win over it
# (argparse keeps the last), and the runtime would serve another model under the same start.
for arg in "$@"; do
    case "$arg" in
        --manifest|--manifest=*) echo "start.sh: the manifest is this directory's model.json, never another" >&2; exit 2 ;;
    esac
done
exec "${GB_NER_PYTHON:?the runtime interpreter, from uv sync --frozen}" -I "$DIR/server.py" --manifest "$DIR/model.json" \
    --device "${GB_NER_DEVICE:-cpu}" "$@"
