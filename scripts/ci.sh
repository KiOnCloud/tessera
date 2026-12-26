#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"

[ "$#" -gt 0 ] || set -- HEAD --not --remotes

sh scripts/check.sh
sh scripts/check-commits.sh "$@"
echo "ci: pass"
