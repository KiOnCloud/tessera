# Quality gates

How this repository stays trustworthy when most changes are written by AI
agents. The approach follows Lauren Tan's talk "All Code Is Slop (Except Mine)":
correctness belongs in deterministic checks, and prose instructions are the
weakest layer.

A rule counts as enforced only when a command fails without it. Everything else
is listed as pending, with the point at which it becomes enforceable.

## Enforced now

| Rule | Enforced by | Runs |
|---|---|---|
| Commit messages carry no AI attribution, co-author trailer or session link | `scripts/check-commit-message.sh` with `scripts/ai-attribution-patterns.txt` | `commit-msg` hook, `pre-push` hook, CI |
| Commits are not authored or committed under an AI tool identity | `scripts/check-commit-identity.sh` with `scripts/ai-identity-patterns.txt` | `pre-commit` hook, `pre-push` hook, CI |
| No pushed commit breaks the two rules above, whichever hook was skipped | `scripts/check-pushed-commits.sh` | `pre-push` hook |
| The commit and push policies themselves keep working | `scripts/check-commit-message.test.sh`, `scripts/check-pushed-commits.test.sh` | `scripts/check.sh` |
| `AGENTS.md` stays within 80 lines | `scripts/check.sh` | `pre-commit` hook, `pre-push` hook, CI |
| `CLAUDE.md` and `GEMINI.md` only import `AGENTS.md` | `scripts/check.sh` | `pre-commit` hook, `pre-push` hook, CI |
| Hooks are tracked as executable and installed in the clone | `scripts/check.sh` | `pre-commit` hook, `pre-push` hook, CI |

## Local CI

`sh scripts/ci.sh` is the whole pipeline: `scripts/check.sh` followed by the
commit policy over a range of commits. Without arguments the range is every
commit not yet on a remote. The GitHub workflow calls the same script with the
range of the push or pull request, so there is one definition of CI.

The `pre-push` hook runs the pipeline for exactly the commits being pushed and
stops the push when it fails. Hooks can be skipped with `--no-verify`; the
GitHub workflow then fails instead.

The local run uses the working tree and the shell on your machine. GitHub runs
a clean checkout on Ubuntu, so it remains the final word.

## Pending until application code exists

| Principle from the talk | Planned enforcement | Becomes possible when |
|---|---|---|
| Types and lints over prose | TypeScript strict mode and a linter wired into `scripts/check.sh` | The first package is added |
| Ban error-prone APIs instead of documenting them | Lint rules that forbid the API and name the replacement | The first misuse is found |
| Architecture boundaries are checked, not described | Import-boundary lint between server, client and shared packages | Two packages exist |
| Ban most comments | Lint rule that rejects comments outside an allow-list | The linter is added |
| Every correction becomes a check | A new row in the table above for each one | Ongoing |
| Review verification artifacts, not only diffs | Pull request template requiring test output or screenshots | The first UI change |
| Repeated agent workflows become small tested CLIs | Scripts under `scripts/` with a test beside each | Ongoing |
| Property-based tests for parsers and status rules | Round-trip properties for file formats | The format parsers are written |
| Measure outcomes, not volume | Revert rate tracked per month | After the first release |

## Adding a gate

1. Write the check so that it exits non-zero on violation.
2. Make the failure message name the root-cause fix, not a local workaround.
3. Call it from `scripts/check.sh`.
4. Move its row from "Pending" to "Enforced now".

## Tool settings

`.claude/settings.json` turns off Claude Code's commit and pull request
attribution so the hook is a backstop, not the first line of defence. Other
tools keep this setting in user-level configuration; the hooks and CI cover
them.
