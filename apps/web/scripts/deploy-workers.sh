#!/bin/sh
set -eu

environment=${1:-}
case "$environment" in
  staging | production) ;;
  *)
    echo "usage: sh scripts/deploy-workers.sh staging|production" >&2
    exit 2
    ;;
esac

app=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$app"

database="tessera-$environment"
backup="backups/$database-$(date -u +%Y-%m-%dT%H%M%SZ).sql"
mkdir -p backups

pnpm exec wrangler d1 export "$database" --env "$environment" --remote --output "$backup"
echo "the database $database was exported to apps/web/$backup before applying migrations"
pnpm exec wrangler d1 migrations apply "$database" --env "$environment" --remote
CLOUDFLARE_ENV="$environment" TARGET=workers pnpm exec vite build
pnpm exec wrangler deploy
