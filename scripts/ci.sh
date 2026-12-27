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
pnpm --filter @tessera/web run build:workers
pnpm --filter @tessera/web exec wrangler deploy --dry-run
pnpm --filter @tessera/web run build:node
pnpm --filter @tessera/cli run build
pnpm exec vitest run --project integration-libsql --project integration-d1
sh scripts/check-commits.sh "$@"
echo "ci: pass"
