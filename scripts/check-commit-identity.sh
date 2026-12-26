#!/bin/sh
set -eu

scripts_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

if [ "$#" -gt 0 ]; then
  identities=$(printf '%s\n' "$@")
else
  identities=$(
    git var GIT_AUTHOR_IDENT | sed 's/ [0-9]* [-+][0-9]*$//'
    git var GIT_COMMITTER_IDENT | sed 's/ [0-9]* [-+][0-9]*$//'
  )
fi

hits=$(printf '%s\n' "$identities" |
  LC_ALL=C grep -i -E -f "$scripts_dir/ai-identity-patterns.txt" || true)

[ -z "$hits" ] && exit 0

cat >&2 <<EOF
Commit rejected: the author or committer is an AI tool identity.

$hits

Commits must be made under the identity of the human who owns the change.
Set it for this repository, then commit again:

  git config user.name "Your Name"
  git config user.email "you@example.com"
EOF
exit 1
