#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
cd "$root"

git config core.hooksPath .githooks
echo "git hooks installed from .githooks"
