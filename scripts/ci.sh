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
pnpm --filter @tessera/react run build
pnpm --filter @tessera/react run size
if ! (cd packages/cli && npm pack --dry-run --json) | grep -q '"path": "LICENSE"'; then
  echo "FAIL the packed CLI does not contain LICENSE" >&2
  echo "     fix: keep \"LICENSE\" in \"files\" of packages/cli/package.json and the file in packages/cli" >&2
  exit 1
fi
pnpm --filter @tessera/status exec wrangler deploy --dry-run
pnpm exec vitest run --project integration-libsql --project integration-d1 --project status
sh scripts/check-commits.sh "$@"
echo "ci: pass"
