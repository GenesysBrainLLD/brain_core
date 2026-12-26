#!/bin/sh
# pg_textsearch, BM25 in Postgres, built from its archive pinned here by version and SHA-256: the one place the pin is written.
# The extension's library must be preloaded (shared_preload_libraries) before ddl.sql can create it.
#   textsearch.sh build             inside a Debian image of Postgres 17, as root: build and install it, the tools removed after
#   textsearch.sh container <id>    from the host, into a running container of that image (CI's service): build it there, preload
#                                   it with ALTER SYSTEM, restart the container and wait until it answers
#   textsearch.sh prefix <pg_config> into a Postgres built from source on this machine; preloading is the cluster's
set -eu
PG_TEXTSEARCH_VERSION=1.5.1
SHA256=2e7fb76ed96176afc6d16cc5d095ced2cb233ff27fbeaa8c7bfffc82e02f7498
URL="https://github.com/timescale/pg_textsearch/archive/refs/tags/v$PG_TEXTSEARCH_VERSION.tar.gz"

# The server's headers and libpq-dev at the versions the image carries, from PostgreSQL's historical archive, which keeps every
# version: the live archive keeps a package's newest few alone, and a release drops the image's from it. Each .deb is held to its
# SHA-256, a line for each architecture the image is published for; moving the image moves these lines with it.
DEBS=https://apt-archive.postgresql.org/pub/repos/apt/pool/main/p
PINNED='postgresql-17/postgresql-server-dev-17_17.12-1.pgdg12+1_amd64.deb 034130e1e54d1d4d2ce8bbf6c31598e1b6645abb194af6f422b23fc4b2733c07
postgresql-17/postgresql-server-dev-17_17.12-1.pgdg12+1_arm64.deb f59a505f420c17ee3a633d2b39aa2a4a6688b5ca73dfc2b60ceb6ca6362a9073
postgresql-18/libpq-dev_18.7-1.pgdg12+2_amd64.deb b6e08ded6b38be61b8e704b6dd3ffd0aba0ccb5f1755dd7732220b168286ffdd
postgresql-18/libpq-dev_18.7-1.pgdg12+2_arm64.deb 7ca972e57f9de09921383c5aa7e5beb5ab0b313ca0a21bcc6ba12b7d681c3d3e'

# The archive, fetched into a new directory and held to its SHA-256 before anything reads it.
fetch() {
  curl -sSfL --retry 3 -o "$1/pg_textsearch.tar.gz" "$URL"
  actual=$( (sha256sum "$1/pg_textsearch.tar.gz" 2>/dev/null || shasum -a 256 "$1/pg_textsearch.tar.gz") | cut -d' ' -f1)
  [ "$actual" = "$SHA256" ] || { echo "pg_textsearch $VERSION: sha256 $actual, where $SHA256 is pinned" >&2; exit 1; }
  mkdir "$1/src" && tar -xzf "$1/pg_textsearch.tar.gz" -C "$1/src" --strip-components=1
}

# A package's .deb, fetched to the path $1 and held to its pinned SHA-256 before apt reads it; a file with no pin stops the build.
deb() {
  file=${1##*/}
  pin=$(printf '%s\n' "$PINNED" | grep -F "/$file ") || { echo "$file: not pinned in textsearch.sh" >&2; exit 1; }
  curl -sSfL --retry 3 -o "$1" "$DEBS/${pin%% *}" || { echo "$file: not fetched from $DEBS/${pin%% *}" >&2; exit 1; }
  actual=$(sha256sum "$1" | cut -d' ' -f1)
  [ "$actual" = "${pin#* }" ] || { echo "$file: sha256 $actual, where ${pin#* } is pinned" >&2; exit 1; }
  echo "$file: sha256 $actual, as pinned ($DEBS/${pin%% *})"
}

case "${1:-}" in
  build)
    # The headers of the installed server's own version, the server, its client and libpq held where the image put them: the
    # newest headers can bring the next minor's server with them, and the job would run another Postgres than its image pins.
    # The headers and libpq-dev come from the .debs pinned above; what apt would install is listed first.
    server=$(dpkg-query -W -f='${Version}' postgresql-17)
    libpq=$(dpkg-query -W -f='${Version}' libpq5)
    arch=$(dpkg --print-architecture)
    apt-mark hold postgresql-17 postgresql-client-17 libpq5 > /dev/null
    apt-get update -qq
    apt-get install -s --no-install-recommends curl ca-certificates | grep '^Inst' || true
    apt-get install -y -qq --no-install-recommends curl ca-certificates > /dev/null
    # Each checked .deb waits in apt's cache under the name apt gives its version, and apt installs it as already downloaded: a
    # version the live archive lists too would otherwise be fetched from there. Asked first, apt must fetch neither.
    headers=/var/cache/apt/archives/postgresql-server-dev-17_${server}_$arch.deb
    dev=/var/cache/apt/archives/libpq-dev_${libpq}_$arch.deb
    deb "$headers"
    deb "$dev"
    tools="build-essential $headers $dev"
    apt-get install -s --no-install-recommends $tools | grep '^Inst' || true
    # apt's plan is made in full before its URIs are searched: a plan apt could not make holds none, and would read as one
    # that fetches neither package. apt's own message reaches the log as apt writes it.
    uris=$(apt-get install -qq --print-uris --no-install-recommends $tools) || {
      echo "apt could not plan the install of the build's tools (exit $?): nothing is installed" >&2; exit 1; }
    if printf '%s\n' "$uris" | grep -E "^'[^']*/(postgresql-server-dev-17|libpq-dev)_"; then
      echo "apt would fetch a pinned package rather than install its checked .deb" >&2; exit 1
    fi
    apt-get install -y -qq --no-install-recommends $tools > /dev/null
    work=$(mktemp -d) && fetch "$work"
    make -s -C "$work/src" -j"$(nproc)" PG_CONFIG=/usr/lib/postgresql/17/bin/pg_config > /dev/null 2>&1
    make -s -C "$work/src" install PG_CONFIG=/usr/lib/postgresql/17/bin/pg_config > /dev/null
    apt-get purge -y -qq --auto-remove build-essential postgresql-server-dev-17 libpq-dev > /dev/null
    rm -rf "$work" "$headers" "$dev" /var/lib/apt/lists/*
    now=$(dpkg-query -W -f='${Version}' postgresql-17)
    [ "$now" = "$server" ] || { echo "pg_textsearch's build moved the server from $server to $now" >&2; exit 1; }
    ;;
  container)
    id=${2:?the container}
    docker cp "$0" "$id:/tmp/textsearch.sh"
    docker exec "$id" sh /tmp/textsearch.sh build
    docker exec "$id" psql -X -q -U postgres -d postgres -c "ALTER SYSTEM SET shared_preload_libraries = 'pg_textsearch'"
    docker restart "$id" > /dev/null
    tries=0
    until docker exec "$id" pg_isready -q -U postgres -d postgres; do tries=$((tries + 1)); [ "$tries" -lt 60 ] || exit 1; sleep 1; done
    docker exec "$id" psql -X -tA -U postgres -d postgres -c 'SHOW shared_preload_libraries' -c 'SHOW server_version'
    ;;
  prefix)
    config=${2:?the pg_config of the prefix}
    work=$(mktemp -d) && fetch "$work"
    make -s -C "$work/src" PG_CONFIG="$config" > /dev/null 2>&1 && make -s -C "$work/src" install PG_CONFIG="$config" > /dev/null
    rm -rf "$work"
    echo "pg_textsearch $PG_TEXTSEARCH_VERSION installed into $("$config" --pkglibdir): preload it, shared_preload_libraries = 'pg_textsearch'"
    ;;
  *) echo 'usage: tools/db/textsearch.sh build | container <id> | prefix <pg_config>' >&2; exit 64 ;;
esac
