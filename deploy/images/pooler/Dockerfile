# The database's pooler: PgBouncer 1.26.2, built from its release's archive held to its sha256 (ISC licence), on Debian 12, its packages
# Debian's archive's as it held them at one instant (tools/db/debian.sources), the same at every build. It carries every session's settings the
# core's client names to the server session it hands out (deploy/kubernetes/pooler.ini).
# Built from the repository's root:
#   buildah build -f deploy/images/pooler/Dockerfile -t genesysbrain/pooler:<tag> .
FROM docker.io/library/debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS build
COPY tools/db/debian.sources /etc/apt/sources.list.d/debian.sources
RUN apt-get -o Acquire::Check-Valid-Until=false update -qq && apt-get install -y -qq --no-install-recommends ca-certificates curl gcc \
    libc-ares-dev libc6-dev libevent-dev libssl-dev make pkg-config > /dev/null
WORKDIR /src
# A connection cut or refused, or one on which the server says nothing for thirty seconds, is tried again for some two minutes; without
# curl's --fail an answer that is not the file, a 404's page among them, is taken once, and its digest stops the build.
RUN curl -sSL --connect-timeout 30 --speed-limit 1 --speed-time 30 --retry 7 --retry-all-errors --retry-max-time 120 \
    -w 'pgbouncer: HTTP %{http_code}\n' -o pgbouncer.tar.gz https://www.pgbouncer.org/downloads/files/1.26.2/pgbouncer-1.26.2.tar.gz \
    && echo "bc3c7241160cda1648d34a89bea317b2a0be5db0a276b4232b4a880d603956d7  pgbouncer.tar.gz" | sha256sum -c - \
    && tar -xzf pgbouncer.tar.gz --strip-components=1 \
    && ./configure --prefix=/usr/local --without-pam --without-ldap --without-systemd > /dev/null \
    && make -s -j"$(nproc)" pgbouncer > /dev/null && install -m 0755 pgbouncer /usr/local/bin/pgbouncer

FROM docker.io/library/debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c
COPY tools/db/debian.sources /etc/apt/sources.list.d/debian.sources
RUN apt-get -o Acquire::Check-Valid-Until=false update -qq && apt-get install -y -qq --no-install-recommends ca-certificates libc-ares2 \
    libevent-2.1-7 libssl3 > /dev/null && rm -rf /var/lib/apt/lists/*
COPY --from=build /usr/local/bin/pgbouncer /usr/local/bin/pgbouncer
COPY --chmod=0755 deploy/images/own.sh /usr/local/bin/gb-own
USER 10003:10003
ENTRYPOINT ["/usr/local/bin/pgbouncer"]
