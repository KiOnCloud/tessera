#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"

git config core.hooksPath .githooks
echo "git hooks installed from .githooks"

if ! command -v pnpm >/dev/null 2>&1; then
  echo "FAIL pnpm is not installed" >&2
  echo "     fix: install the pnpm version named in package.json (https://pnpm.io/installation), then run sh scripts/setup.sh again" >&2
  exit 1
fi

pnpm install
echo "dependencies installed"
