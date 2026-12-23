# The masker's image: services/masker/src/server/main.ts on the Node the repository pins, which needs no package of npm's.
# Built from the repository's root, with the core's image of the same commit:
#   buildah build -f deploy/images/masker/Dockerfile -t genesysbrain/masker:<tag> .
FROM docker.io/library/node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

ENV TZ=UTC NODE_ENV=production
WORKDIR /opt/genesysbrain

# Each file it runs on is given its mode here, readable by the user it runs as: a copy keeps the mode the file has in the source, which a
# checkout under a stricter umask than 022 leaves to its owner alone.
COPY --chmod=0755 package.json ./
COPY --chmod=0755 packages packages
COPY --chmod=0755 services/masker/src services/masker/src
COPY --chmod=0755 deploy/images/own.sh /usr/local/bin/gb-own

USER 10002:10002
