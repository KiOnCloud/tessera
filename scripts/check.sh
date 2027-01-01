#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"

agents_line_budget=80
failures=0

fail() {
  echo "FAIL $1" >&2
  echo "     fix: $2" >&2
  failures=$((failures + 1))
}

agents_lines=$(wc -l <AGENTS.md | tr -d ' ')
if [ "$agents_lines" -gt "$agents_line_budget" ]; then
  fail "AGENTS.md has $agents_lines lines, budget is $agents_line_budget" \
    "move the rule into a check under scripts/ or a doc under docs/, then delete it from AGENTS.md"
fi

for pointer in CLAUDE.md GEMINI.md; do
  if [ "$(tr -d '\r' <"$pointer")" != "@AGENTS.md" ]; then
    fail "$pointer must contain only the line @AGENTS.md" \
      "put the guidance in AGENTS.md so every agent reads the same text"
  fi
done

for hook in .githooks/commit-msg .githooks/pre-commit .githooks/pre-push; do
  mode=$(git ls-files -s -- "$hook" | cut -d' ' -f1)
  if [ "$mode" != "100755" ]; then
    fail "$hook is not tracked as executable (mode '${mode:-untracked}')" \
      "git add --chmod=+x $hook"
  fi
done

if ! cmp -s LICENSE packages/cli/LICENSE; then
  fail "packages/cli/LICENSE differs from LICENSE" \
    "cp LICENSE packages/cli/LICENSE, so the published CLI carries the licence of the repository"
fi

if [ -z "${CI:-}" ] && [ "$(git config --get core.hooksPath || true)" != ".githooks" ]; then
  fail "git hooks are not installed in this clone" "sh scripts/setup.sh"
fi

sh scripts/check-commit-message.test.sh || failures=$((failures + 1))
sh scripts/check-pushed-commits.test.sh || failures=$((failures + 1))
sh apps/web/scripts/deploy-workers.test.sh || failures=$((failures + 1))

if [ ! -d node_modules ]; then
  fail "dependencies are not installed" "sh scripts/setup.sh"
else
  pnpm exec biome check . || failures=$((failures + 1))
  pnpm run --silent typecheck || failures=$((failures + 1))
  node scripts/check-comments.mjs || failures=$((failures + 1))
  node scripts/check-guarded-entry-points.mjs || failures=$((failures + 1))
  node scripts/check-interface-text.mjs || failures=$((failures + 1))
  node scripts/check-tile-contrast.mjs || failures=$((failures + 1))
  node scripts/check-style-tokens.mjs || failures=$((failures + 1))
  node scripts/check-licence-notices.mjs || failures=$((failures + 1))
  pnpm exec vitest run --project scripts --project core --project cli --project react --project unit || failures=$((failures + 1))
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures check(s) failed" >&2
  exit 1
fi
echo "all checks pass"
