# The identity judge's runtime on Linux with an NVIDIA GPU (services/masker/judge-runtime/server.py): its lock with the cuda13 extra,
# mlx's CUDA 13 backend and NVIDIA's libraries under their own licences, installed where this image is built and never published
# with the product; its weights at the manifest's revision, each file held to its size and sha256 (tools/gold/weights.ts). It runs
# as the masker's user, beside it, on the socket the masker reads. Built from the repository's root:
#   buildah build -f deploy/images/judge/Dockerfile -t genesysbrain/judge:<tag> .
FROM docker.io/library/node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS weights
WORKDIR /src
COPY tools/script.ts tools/
COPY tools/gold/weights.ts tools/gold/
COPY services/masker/judge-runtime/model.json services/masker/judge-runtime/
RUN node tools/gold/weights.ts fetch /weights services/masker/judge-runtime/model.json

FROM docker.io/library/python:3.11.18-slim-bookworm@sha256:239247b4474bd06f64928957080b8b3f0e6b889288c1d1c9cbe77ad489628254
COPY --from=ghcr.io/astral-sh/uv:0.13.5@sha256:32a7bb39b496babbd997b0a39a4d66c126bdaf5661b302bf6f06abda8deca6ff /uv /usr/local/bin/uv

ENV TZ=UTC UV_PYTHON_DOWNLOADS=never UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PROJECT_ENVIRONMENT=/opt/judge/env
WORKDIR /opt/judge
COPY services/masker/judge-runtime/pyproject.toml services/masker/judge-runtime/uv.lock lock/
RUN uv sync --frozen --no-cache --extra cuda13 --project lock --python /usr/local/bin/python3.11

COPY --from=weights /weights weights
# Each file it runs on is given its mode here, readable by the user it runs as: a copy keeps the mode the file has in the source, which a
# checkout under a stricter umask than 022 leaves to its owner alone.
COPY --chmod=0755 services/masker/judge-runtime/server.py services/masker/judge-runtime/start.sh services/masker/judge-runtime/model.json runtime/
COPY --chmod=0755 deploy/images/runtime-health.py /opt/genesysbrain/runtime-health.py

# Offline, as ./tools/up starts it; the driver's cache of the kernels mlx compiles at its first pass, on the volume the pod gives it.
ENV GB_JUDGE_PYTHON=/opt/judge/env/bin/python HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 HF_HOME=/tmp/hf \
    TOKENIZERS_PARALLELISM=false PYTHONDONTWRITEBYTECODE=1 CUDA_CACHE_PATH=/var/cache/judge/nv
USER 10002:10002
ENTRYPOINT ["sh", "/opt/judge/runtime/start.sh", "--model-dir", "/opt/judge/weights"]
