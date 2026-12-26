# The pinned Postgres with pgvector that CI's service runs, its Debian packages raised to Debian's archive as it held them at one instant
# (debian.sources, snapshot.debian.org, its signed index), for what Debian corrected since the image was built: a list not fetched stops
# the build, where the upgrade would find nothing to raise. PostgreSQL's own, whose list is live, stay the image's. pg_textsearch is built
# into it from the archive textsearch.sh pins, the build's tools of that same instant. The build's log lists each package by version, and
# the image's own Debian sources are put back. Then the copies' and the watch's tools on the core's pinned Node, which they alone run;
# built from the repository's root.
# Last, the image's own tag as the build gives it (--build-arg GENESYSBRAIN_VERSION=<tag>), empty where it gives none: the version the
# copies' sidecar says it runs, which the watch holds against the folder's newest copy's.
FROM docker.io/library/node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS node
FROM docker.io/pgvector/pgvector:0.8.7-pg17@sha256:b513c48566e4777cd3370451400000c78eda6a08131d68f4c31d4a76f27bd8fd
COPY tools/db/textsearch.sh tools/db/debian.sources /tmp/
RUN mv /etc/apt/sources.list.d/debian.sources /tmp/debian.sources.image && cp /tmp/debian.sources /etc/apt/sources.list.d/debian.sources \
    && printf 'Acquire::Check-Valid-Until "false";\n' > /etc/apt/apt.conf.d/99snapshot \
    && debian='-o Dir::Etc::sourcelist=sources.list.d/debian.sources -o Dir::Etc::sourceparts=-' && apt-get $debian update -qq --error-on=any \
    && { apt-get $debian upgrade -s | grep '^Inst' || true; } && DEBIAN_FRONTEND=noninteractive apt-get $debian upgrade -y -qq > /dev/null \
    && sh /tmp/textsearch.sh build \
    && mv /tmp/debian.sources.image /etc/apt/sources.list.d/debian.sources && rm /etc/apt/apt.conf.d/99snapshot /tmp/textsearch.sh /tmp/debian.sources
COPY --from=node /usr/local/bin/node /usr/local/bin/node
# Each file it runs on is given its mode here, readable by the user it runs as: a copy keeps the mode the file has in the source, which a
# checkout under a stricter umask than 022 leaves to its owner alone.
COPY --chmod=0755 deploy/images/own.sh /usr/local/bin/gb-own
COPY --chmod=0755 tools/script.ts /opt/genesysbrain/tools/script.ts
COPY --chmod=0755 tools/copies /opt/genesysbrain/tools/copies
COPY --chmod=0755 tools/watch /opt/genesysbrain/tools/watch
COPY --chmod=0755 packages/masker-wire/src/settingFiles.ts /opt/genesysbrain/packages/masker-wire/src/settingFiles.ts
# The tag declared before a step that is run: buildah, looking for a layer it has already, reads a `RUN` with the tag's value, and an `ENV`
# as it stands here. With nothing run between the two, a release none of whose files here changed would be given the last one's version.
ARG GENESYSBRAIN_VERSION=
RUN printf '{ "type": "module" }\n' > /opt/genesysbrain/package.json && node --version && ! ldd /usr/local/bin/node | grep -q 'not found'
ENV GENESYSBRAIN_VERSION=${GENESYSBRAIN_VERSION}
