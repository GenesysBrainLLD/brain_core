# The core's image: its two processes, the API and the worker, and the schema's step, each started by its main
# (services/core/src/process/) on the Node the repository pins. Built from the repository's root:
#   buildah build -f deploy/images/core/Dockerfile -t genesysbrain/core:<commit> .
FROM docker.io/library/node:24.22.1-bookworm-slim@sha256:be8204d4bd327363357f532187b752ff62759c31bedf98e9e18fc08c9cbd605c

ENV TZ=UTC NODE_ENV=production
WORKDIR /opt/genesysbrain

# The core's dependencies alone, as the repository's lock resolves them, the CI's own install, each held to the integrity the lock records,
# with no install script run and none of the development's.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund --ignore-scripts && npm cache clean --force
COPY --chmod=0755 deploy/images/own.sh /usr/local/bin/gb-own

COPY packages packages
COPY services/core services/core

USER 10001:10001
