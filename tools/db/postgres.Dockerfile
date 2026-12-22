# The pinned Postgres with pgvector, as CI's service runs it, with pg_textsearch built into it from the archive textsearch.sh pins; the
# build's tools Debian's archive's as it held them at one instant (debian.sources, snapshot.debian.org, its signed index), the same at
# every build, which the build's log lists by version (textsearch.sh). The image's own Debian sources put back after it. Then the copies'
# and the watch's tools on the core's pinned Node, which they alone run; built from the repository's root.
# Last, the image's own tag as the build gives it (--build-arg GENESYSBRAIN_VERSION=<tag>), empty where it gives none: the version the
# copies' sidecar says it runs, which the watch holds against the folder's newest copy's.
FROM docker.io/library/node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node
FROM docker.io/pgvector/pgvector:0.8.7-pg17@sha256:b513c48566e4777cd3370451400000c78eda6a08131d68f4c31d4a76f27bd8fd
COPY tools/db/textsearch.sh tools/db/debian.sources /tmp/
RUN mv /etc/apt/sources.list.d/debian.sources /tmp/debian.sources.image && cp /tmp/debian.sources /etc/apt/sources.list.d/debian.sources \
    && printf 'Acquire::Check-Valid-Until "false";\n' > /etc/apt/apt.conf.d/99snapshot \
    && sh /tmp/textsearch.sh build \
    && mv /tmp/debian.sources.image /etc/apt/sources.list.d/debian.sources && rm /etc/apt/apt.conf.d/99snapshot /tmp/textsearch.sh /tmp/debian.sources
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY deploy/images/own.sh /usr/local/bin/gb-own
COPY tools/script.ts /opt/genesysbrain/tools/script.ts
COPY tools/copies /opt/genesysbrain/tools/copies
COPY tools/watch /opt/genesysbrain/tools/watch
COPY packages/masker-wire/src/settingFiles.ts /opt/genesysbrain/packages/masker-wire/src/settingFiles.ts
RUN printf '{ "type": "module" }\n' > /opt/genesysbrain/package.json && chmod 0755 /usr/local/bin/gb-own && node --version && ! ldd /usr/local/bin/node | grep -q 'not found'
ARG GENESYSBRAIN_VERSION=
ENV GENESYSBRAIN_VERSION=${GENESYSBRAIN_VERSION}
