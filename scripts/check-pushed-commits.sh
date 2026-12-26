#!/bin/sh
set -eu

remote=${1:?usage: check-pushed-commits.sh <remote-name> < pre-push-ref-lines}
scripts_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

failed=0
while read -r _ local_sha _ remote_sha; do
  case $local_sha in
    *[!0]*) ;;
    *) continue ;;
  esac
  if git cat-file -e "$remote_sha^{commit}" 2>/dev/null; then
    set -- "$remote_sha..$local_sha"
  else
    set -- "$local_sha" --not "--remotes=$remote"
  fi
  sh "$scripts_dir/check-commits.sh" "$@" </dev/null || failed=1
done

exit "$failed"
