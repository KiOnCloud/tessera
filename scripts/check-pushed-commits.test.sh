#!/bin/sh
set -eu

scripts_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
unset $(git rev-parse --local-env-vars)

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

git init -q -b main .
git config user.name "Test Human"
git config user.email "human@example.com"

commit() {
  git -c core.hooksPath=/dev/null commit -q --allow-empty --no-verify "$@"
  git rev-parse HEAD
}

zero=0000000000000000000000000000000000000000
clean_first=$(commit -m "feat: first")
attributed=$(commit -m "feat: second" -m "Co-Authored-By: Claude <noreply@anthropic.com>")
clean_after=$(commit -m "feat: third")

failures=0

expect_push() {
  expected=$1
  name=$2
  if printf '%s\n' "$3" | sh "$scripts_dir/check-pushed-commits.sh" origin 2>/dev/null; then
    actual=allowed
  else
    actual=rejected
  fi
  if [ "$actual" != "$expected" ]; then
    echo "FAIL push: $name (expected $expected, got $actual)" >&2
    failures=$((failures + 1))
  fi
}

expect_push allowed "new branch with a clean commit" \
  "refs/heads/main $clean_first refs/heads/main $zero"
expect_push rejected "new branch containing an attributed commit" \
  "refs/heads/main $clean_after refs/heads/main $zero"
expect_push rejected "update that adds an attributed commit" \
  "refs/heads/main $attributed refs/heads/main $clean_first"
expect_push allowed "update on top of an attributed commit the remote already has" \
  "refs/heads/main $clean_after refs/heads/main $attributed"
expect_push allowed "branch deletion" \
  "(delete) $zero refs/heads/old $attributed"
expect_push rejected "second ref in the same push is attributed" \
  "refs/heads/a $clean_first refs/heads/a $zero
refs/heads/b $attributed refs/heads/b $clean_first"

git update-ref refs/remotes/origin/main "$attributed"
expect_push allowed "new branch whose attributed commit is already on the remote" \
  "refs/heads/topic $clean_after refs/heads/topic $zero"

if [ "$failures" -gt 0 ]; then
  echo "$failures push policy case(s) failed" >&2
  exit 1
fi
echo "push policy: all cases pass"
