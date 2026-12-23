# The masker's NER runtime on Linux with an NVIDIA GPU (services/masker/ner-runtime/server.py): its cuda13 lock, torch's CUDA 13.0
# build and NVIDIA's libraries under their own licences, installed where this image is built and never published with the product;
# its weights at the manifest's revision, each file held to its size and sha256 (tools/gold/weights.ts). It runs as the masker's
# user, beside it, on the socket the masker reads. Built from the repository's root:
#   buildah build -f deploy/images/ner/Dockerfile -t genesysbrain/ner:<tag> .
FROM docker.io/library/node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS weights
WORKDIR /src
COPY tools/script.ts tools/
COPY tools/gold/weights.ts tools/gold/
COPY services/masker/ner-runtime/model.json services/masker/ner-runtime/
RUN node tools/gold/weights.ts fetch /weights services/masker/ner-runtime/model.json

FROM docker.io/library/python:3.11.18-slim-bookworm@sha256:239247b4474bd06f64928957080b8b3f0e6b889288c1d1c9cbe77ad489628254
COPY --from=ghcr.io/astral-sh/uv:0.13.5@sha256:32a7bb39b496babbd997b0a39a4d66c126bdaf5661b302bf6f06abda8deca6ff /uv /usr/local/bin/uv

ENV TZ=UTC UV_PYTHON_DOWNLOADS=never UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/opt/ner/env
WORKDIR /opt/ner
COPY services/masker/ner-runtime/cuda13/pyproject.toml services/masker/ner-runtime/cuda13/uv.lock lock/
RUN uv sync --frozen --no-cache --project lock --python /usr/local/bin/python3.11

COPY --from=weights /weights weights
# Each file it runs on is given its mode here, readable by the user it runs as: a copy keeps the mode the file has in the source, which a
# checkout under a stricter umask than 022 leaves to its owner alone.
COPY --chmod=0755 services/masker/ner-runtime/server.py services/masker/ner-runtime/start.sh services/masker/ner-runtime/model.json runtime/
COPY --chmod=0755 deploy/images/runtime-health.py /opt/genesysbrain/runtime-health.py

# Offline, as ./tools/up starts it: no library looks anything up, and nothing reports home.
ENV GB_NER_PYTHON=/opt/ner/env/bin/python GB_NER_DEVICE=cuda HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 \
    HF_HOME=/tmp/hf TOKENIZERS_PARALLELISM=false PYTHONDONTWRITEBYTECODE=1
USER 10002:10002
ENTRYPOINT ["sh", "/opt/ner/runtime/start.sh", "--model-dir", "/opt/ner/weights"]
