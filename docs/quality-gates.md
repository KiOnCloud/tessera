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
| Dependencies are installed before any check runs; the failure names `sh scripts/setup.sh` | `scripts/check.sh` | `pre-commit` hook, `pre-push` hook, CI |
| Code is formatted, and passes the recommended lint rules | `biome check` with `biome.json` | `scripts/check.sh` |
| Types are strict, including `noUncheckedIndexedAccess`; check scripts are type-checked too | `tsc --noEmit` with `tsconfig.base.json` | `scripts/check.sh` |
| No explicit `any`, no non-null assertion, no `console.log` (`error`, `warn` and `info` are allowed) | Biome `noExplicitAny`, `noNonNullAssertion`, `noConsole` | `scripts/check.sh` |
| `useEffect` and `useLayoutEffect` exist only in `apps/web/src/hooks/`; React is imported by name elsewhere so the ban cannot be bypassed through `React.useEffect` | Biome `noRestrictedImports` | `scripts/check.sh` |
| `drizzle-orm` is imported only in `apps/web/src/server/{db,repo,platform}/` | Biome `noRestrictedImports` | `scripts/check.sh` |
| `process.env`, `node:*`, `cloudflare:*` and `@libsql/*` are used only in `apps/web/src/server/platform/` | Biome `noProcessEnv`, `noNodejsModules`, `noRestrictedImports` | `scripts/check.sh` |
| `packages/core` imports nothing from `apps/`, from `node:*` or from a runtime-specific package | Biome `noRestrictedImports`, `noNodejsModules` | `scripts/check.sh` |
| Every lint rule above rejects a fixture in each directory it covers, and accepts it where it is allowed | `scripts/lint-rules.test.mjs` with `scripts/lint-fixtures/` | `scripts/check.sh` |
| Source under `apps/` and `packages/` has no comments, except tool directives with a reason and comments that carry a URL | `scripts/check-comments.mjs`, tested by `scripts/check-comments.test.mjs` | `scripts/check.sh` |
| Every installed dependency carries a licence from `scripts/allowed-licenses.txt` | `scripts/check-licenses.mjs`, tested by `scripts/check-licenses.test.mjs` | `scripts/ci.sh` |
| A pull request shows its evidence: the output of `scripts/ci.sh`, and screenshots for a visible change | `.github/pull_request_template.md` | Review |

The boundary rules apply to `apps/web/src/**` and `packages/**`. Configuration
files and `apps/web/scripts/` are outside them. In `biome.json`, an override
that sets `noRestrictedImports` replaces the restrictions of that rule for its
directory, so each override restates every restriction that still applies
there. `scripts/lint-rules.test.mjs` places each fixture in each directory to
prove the combinations.

## Two tiers

`sh scripts/check.sh` is the fast tier: repository hygiene, formatting, lint,
types, the comment check and unit tests. The `pre-commit` and `pre-push` hooks
run it. If it takes more than 60 seconds on a developer machine, its slowest
step moves to the full tier.

`sh scripts/ci.sh` is the full tier and the whole pipeline: the fast tier, the
dependency licence check, and the commit policy over a range of commits.
Without arguments the range is every commit not yet on a remote. The GitHub
workflow calls the same script with the range of the push or pull request, so
there is one definition of CI. Run it by hand before pushing a large change.

The `pre-push` hook does not run the full tier. It checks the commit policy
for exactly the commits being pushed, then runs the fast tier, and stops the
push when either fails. Hooks can be skipped with `--no-verify`; the GitHub
workflow then fails instead.

The local run uses the working tree and the shell on your machine. GitHub runs
a clean checkout on Ubuntu, so it remains the final word.

## Pending

| Principle from the talk | Planned enforcement | Becomes possible when |
|---|---|---|
| Every correction becomes a check | A new row in the table above for each one | Ongoing |
| Repeated agent workflows become small tested CLIs | Scripts under `scripts/` with a test beside each | Ongoing |
| Property-based tests for parsers and status rules | Round-trip properties for file formats | The format parsers are written |
| Measure outcomes, not volume | Revert rate tracked per month | After the first release |

## Adding a gate

1. Write the check so that it exits non-zero on violation.
2. Make the failure message name the root-cause fix, not a local workaround.
3. Add a fixture it rejects and a test that proves it, beside the check.
4. Call it from `scripts/check.sh`, or from `scripts/ci.sh` when it is slow.
5. Move its row from "Pending" to "Enforced now".

## Tool settings

`.claude/settings.json` turns off Claude Code's commit and pull request
attribution so the hook is a backstop, not the first line of defence. Other
tools keep this setting in user-level configuration; the hooks and CI cover
them.
