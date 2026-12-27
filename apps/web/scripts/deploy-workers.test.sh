#!/bin/sh
set -eu

here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

mkdir -p "$work/bin" "$work/app/scripts"
cp "$here/deploy-workers.sh" "$work/app/scripts/deploy-workers.sh"
cat >"$work/bin/pnpm" <<'STAND_IN'
#!/bin/sh
echo "$*" >>"$CALLS"
case "$*" in
  *"d1 export"*) [ "${EXPORT_FAILS:-}" != "yes" ] || exit 1 ;;
esac
STAND_IN
chmod +x "$work/bin/pnpm"

run() {
  : >"$work/calls"
  CALLS="$work/calls" PATH="$work/bin:$PATH" sh "$work/app/scripts/deploy-workers.sh" "$@" >"$work/out" 2>&1
}

expect() {
  if ! "$@"; then
    echo "FAIL deploy-workers: $description" >&2
    failures=$((failures + 1))
  fi
}

in_order() {
  [ "$(cut -d' ' -f2-4 "$work/calls" | tr '\n' '|')" = "wrangler d1 export|wrangler d1 migrations|vite build|wrangler deploy|" ]
}

description="a deploy exports the database, then migrates, builds and deploys, in that order"
run staging
expect in_order
expect grep -q "d1 export tessera-staging --env staging --remote --output backups/tessera-staging-" "$work/calls"
expect grep -q "d1 migrations apply tessera-staging --env staging --remote" "$work/calls"

description="when the export fails nothing is migrated or deployed"
if EXPORT_FAILS=yes run production; then
  expect false
fi
expect [ "$(wc -l <"$work/calls" | tr -d ' ')" = "1" ]

description="an unknown environment is refused before any command runs"
if run preview; then
  expect false
fi
expect [ ! -s "$work/calls" ]

if [ "$failures" -gt 0 ]; then
  echo "     fix: keep the export before the migration in apps/web/scripts/deploy-workers.sh, so a migration on real data can always be undone" >&2
  exit 1
fi
