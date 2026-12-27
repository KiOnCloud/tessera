#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"

[ "$#" -gt 0 ] || set -- HEAD --not --remotes

if [ -n "${CI:-}" ]; then
  pnpm install --frozen-lockfile
fi

sh scripts/check.sh
node scripts/check-licenses.mjs
sh scripts/check-commits.sh "$@"
echo "ci: pass"
