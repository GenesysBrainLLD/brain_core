#!/bin/sh
# pg_textsearch, BM25 in Postgres, built from its archive pinned here by version and SHA-256: the one place the pin is written.
# The extension's library must be preloaded (shared_preload_libraries) before ddl.sql can create it.
#   textsearch.sh build [<archive>]          inside a Debian image of Postgres 17, as root: build and install it, the tools removed after,
#                                            and pack what was installed into <archive>, where one is named
#   textsearch.sh container <id> [<folder>]  from the host, into a running container of that image (CI's service): build it there, then
#                                            preload it with ALTER SYSTEM, restart the container and wait until it answers. With <folder>,
#                                            the build it keeps is installed in place of a new one, if its SHA-256 is the one written when
#                                            it was built; else the new one is kept there
#   textsearch.sh key <id>                   the name to keep that container's build under: its architecture, its image and this script. The
#                                            compiler and the other tools, which Debian's mirrors give as they are that day, are not in it
#   textsearch.sh prefix <pg_config>         into a Postgres built from source on this machine; preloading is the cluster's
set -eu
PG_TEXTSEARCH_VERSION=1.7.0
SHA256=bf29d2ae14c0ae44f06ecac0bec03c707fda4e601cde2e295d3426d0ceee7afb
URL="https://github.com/timescale/pg_textsearch/archive/refs/tags/v$PG_TEXTSEARCH_VERSION.tar.gz"

# The server's headers and libpq-dev at the versions the image carries, from PostgreSQL's historical archive, which keeps every
# version: the live archive keeps a package's newest few alone, and a release drops the image's from it. Each .deb is held to its
# SHA-256, a line for each architecture the image is published for; moving the image moves these lines with it.
DEBS=https://apt-archive.postgresql.org/pub/repos/apt/pool/main/p
PINNED='postgresql-17/postgresql-server-dev-17_17.12-1.pgdg12+1_amd64.deb 034130e1e54d1d4d2ce8bbf6c31598e1b6645abb194af6f422b23fc4b2733c07
postgresql-17/postgresql-server-dev-17_17.12-1.pgdg12+1_arm64.deb f59a505f420c17ee3a633d2b39aa2a4a6688b5ca73dfc2b60ceb6ca6362a9073
postgresql-18/libpq-dev_18.7-1.pgdg12+2_amd64.deb b6e08ded6b38be61b8e704b6dd3ffd0aba0ccb5f1755dd7732220b168286ffdd
postgresql-18/libpq-dev_18.7-1.pgdg12+2_arm64.deb 7ca972e57f9de09921383c5aa7e5beb5ab0b313ca0a21bcc6ba12b7d681c3d3e'

digest() { (sha256sum "$1" 2>/dev/null || shasum -a 256 "$1") | cut -d' ' -f1; }

# The address $1, fetched to the path $2 and held to the SHA-256 $3 before anything reads it. A connection refused, cut or reset, a server
# that says it is busy, and one that takes the connection and says nothing for thirty seconds, in its handshake, before its first byte or
# after some, are tried again for some two minutes, each wait twice the one before; a slow line that still brings something is not cut. Any
# other answer is taken once: without curl's --fail, which would have it wait on a 404 as on a cut connection, what is not the file is told
# by its digest, with the server's own status.
get() {
  answered=$(curl -sSL --connect-timeout 30 --speed-limit 1 --speed-time 30 --retry 7 --retry-all-errors --retry-max-time 120 \
    -w '%{http_code}' -o "$2" "$1") || { echo "$1: not fetched, tried for two minutes" >&2; exit 1; }
  actual=$(digest "$2")
  [ "$actual" = "$3" ] || { echo "$1: answered HTTP $answered with a file of sha256 $actual, where $3 is pinned" >&2; exit 1; }
}

# The archive, fetched into a new work folder and unpacked there.
fetch() {
  work=$(mktemp -d)
  get "$URL" "$work/pg_textsearch.tar.gz" "$SHA256"
  mkdir "$work/src"
  tar -xzf "$work/pg_textsearch.tar.gz" -C "$work/src" --strip-components=1
}

# A package's .deb, fetched to the path $1 before apt reads it; a file with no pin stops the build.
deb() {
  file=${1##*/}
  pin=$(printf '%s\n' "$PINNED" | grep -F "/$file ") || { echo "$file: not pinned in textsearch.sh" >&2; exit 1; }
  get "$DEBS/${pin%% *}" "$1" "${pin#* }"
  echo "$file: sha256 ${pin#* }, as pinned ($DEBS/${pin%% *})"
}

# make on what was fetched, for the Postgres of $config, by the arguments after the first, which says what comes of it. Quiet where all is
# well; where it is not, the script ends with the compiler's last words, what was not done and what to do.
made() {
  what=$1
  shift
  make -s -C "$work/src" "$@" PG_CONFIG="$config" > "$work/make.log" 2>&1 && return
  tail -n 40 "$work/make.log" >&2
  echo "pg_textsearch $PG_TEXTSEARCH_VERSION was not $what: put right what is said above, then run this again" >&2
  exit 1
}

# How the script is used, said and ended on, 64, where it is given no command, or one that lacks what it is of. By an `exit`: under the trap
# below a Mac's sh, bash 3.2, ends 0 on a ${2:?} that fails, and whoever called would go on as if the extension were built.
usage() {
  echo 'usage: tools/db/textsearch.sh build [<archive>] | container <id> [<folder>] | key <id> | prefix <pg_config>' >&2
  exit 64
}

# However the script ends, stopped by hand too, what it had fetched goes: its work folder, and the two .debs in apt's cache.
work= headers= dev=
trap 'trap "" HUP INT TERM; rm -rf ${work:+"$work"} ${headers:+"$headers"} ${dev:+"$dev"}' EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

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
    config=/usr/lib/postgresql/17/bin/pg_config
    fetch
    made built -j"$(nproc)"
    made installed install
    if [ -n "${2:-}" ]; then
      made packed install DESTDIR="$work/installed"
      tar -cf "$2" -C "$work/installed" .
    fi
    apt-get purge -y -qq --auto-remove build-essential postgresql-server-dev-17 libpq-dev > /dev/null
    rm -rf /var/lib/apt/lists/*
    now=$(dpkg-query -W -f='${Version}' postgresql-17)
    [ "$now" = "$server" ] || { echo "pg_textsearch's build moved the server from $server to $now" >&2; exit 1; }
    ;;
  container)
    [ -n "${2:-}" ] || usage
    id=$2
    kept=${3:+$3/pg_textsearch.tar}
    archive=/tmp/pg_textsearch.tar
    if [ -f "$kept" ] && [ "$(digest "$kept")" = "$(cat "$kept.sha256" 2>/dev/null)" ]; then
      echo "pg_textsearch $PG_TEXTSEARCH_VERSION from the build kept in $3, whose sha256 is $(cat "$kept.sha256")"
      docker cp "$kept" "$id:$archive"
      docker exec "$id" tar -xf "$archive" -C / --no-overwrite-dir
    else
      [ ! -f "$kept" ] || echo "$kept is not the build whose sha256 was written with it: it is built again" >&2
      docker cp "$0" "$id:/tmp/textsearch.sh"
      docker exec "$id" sh /tmp/textsearch.sh build ${kept:+"$archive"}
      if [ -n "$kept" ]; then
        mkdir -p "$3"
        docker cp "$id:$archive" "$kept"
        digest "$kept" > "$kept.sha256"
      fi
    fi
    docker exec "$id" psql -X -q -U postgres -d postgres -c "ALTER SYSTEM SET shared_preload_libraries = 'pg_textsearch'"
    docker restart "$id" > /dev/null
    tries=0
    until docker exec "$id" pg_isready -q -U postgres -d postgres; do tries=$((tries + 1)); [ "$tries" -lt 60 ] || exit 1; sleep 1; done
    docker exec "$id" psql -X -tA -U postgres -d postgres -c 'SHOW shared_preload_libraries' -c 'SHOW server_version'
    ;;
  key)
    [ -n "${2:-}" ] || usage
    id=$2
    arch=$(docker exec "$id" dpkg --print-architecture)
    image=$(docker inspect --format '{{.Image}}' "$id")
    echo "pg_textsearch-$arch-${image#sha256:}-$(digest "$0")"
    ;;
  prefix)
    [ -n "${2:-}" ] || usage
    config=$2
    fetch
    made built
    made installed install
    echo "pg_textsearch $PG_TEXTSEARCH_VERSION installed into $("$config" --pkglibdir): preload it, shared_preload_libraries = 'pg_textsearch'"
    ;;
  *) usage ;;
esac
