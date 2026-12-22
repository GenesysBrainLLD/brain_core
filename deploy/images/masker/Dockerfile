# The masker's image: services/masker/src/server/main.ts on the Node the repository pins, which needs no package of npm's.
# Built from the repository's root, with the core's image of the same commit:
#   buildah build -f deploy/images/masker/Dockerfile -t genesysbrain/masker:<commit> .
FROM docker.io/library/node:24.24.0-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202

ENV TZ=UTC NODE_ENV=production
WORKDIR /opt/genesysbrain

COPY package.json ./
COPY packages packages
COPY services/masker/src services/masker/src
COPY --chmod=0755 deploy/images/own.sh /usr/local/bin/gb-own

USER 10002:10002
