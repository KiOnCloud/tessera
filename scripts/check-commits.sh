#!/bin/sh
set -eu

[ "$#" -gt 0 ] || { echo "usage: check-commits.sh <git rev-list arguments>" >&2; exit 2; }

scripts_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
message_file=$(mktemp)
trap 'rm -f "$message_file"' EXIT

commits=$(git rev-list "$@")

failed=0
for commit in $commits; do
  git log -1 --format=%B "$commit" >"$message_file"
  author=$(git log -1 --format='%an <%ae>' "$commit")
  committer=$(git log -1 --format='%cn <%ce>' "$commit")
  if ! sh "$scripts_dir/check-commit-message.sh" "$message_file" ||
    ! sh "$scripts_dir/check-commit-identity.sh" "$author" "$committer"; then
    echo "  in commit $commit" >&2
    failed=1
  fi
done

exit "$failed"
