#!/bin/sh
set -eu

message_file=${1:?usage: check-commit-message.sh <commit-message-file>}
scripts_dir=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)

hits=$(sed '/^# -\{24\} >8 -\{24\}$/,$d' "$message_file" |
  LC_ALL=C grep -n -i -E -f "$scripts_dir/ai-attribution-patterns.txt" || true)

[ -z "$hits" ] && exit 0

cat >&2 <<EOF
Commit rejected: the message carries AI attribution.

$hits

Commits in this repository are owned by the human who makes them, so the
message must not name an AI tool as author, co-author or generator, and must
not link to an AI session.

Fix the cause, not this one message:
  - Claude Code: .claude/settings.json in this repo already turns attribution
    off. If the lines still appear, a user-level setting or an explicit prompt
    is adding them.
  - Any other tool: turn off its commit attribution setting, then rewrite the
    message without those lines.

To block or allow another tool, edit scripts/ai-attribution-patterns.txt and add
a case to scripts/check-commit-message.test.sh.
EOF
exit 1
