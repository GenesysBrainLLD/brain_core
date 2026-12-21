#!/bin/sh
# A pod's first step: the files its process reads, copied from the folder its Secret is mounted at into a volume in memory, each owned by
# the process's user and read by that user alone, mode 0400, the volume's folder 0700 and that user's.
# usage: gb-own <user's id> <the Secret's folder> <the volume's folder> <file>...; a file named with a trailing `?` is copied where the
# Secret holds it, and left out where it holds none. Any other file missing ends the step, and the pod waits.
set -eu
uid=$1 from=$2 to=$3
shift 3
install -d -m 0700 "$to"
for name in "$@"; do
  case "$name" in
    *\?) name=${name%\?}; [ -e "$from/$name" ] || continue ;;
  esac
  install -m 0400 -o "$uid" -g "$uid" "$from/$name" "$to/$name"
done
chown "$uid:$uid" "$to"
chmod 0700 "$to"
