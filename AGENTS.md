# Tessera

A lightweight translation management system for software products. Developers
push translation files in, translators edit and approve strings on the web, and
approved translations go back to the repository through a CLI.

The web app is `apps/web` (TanStack Start, built for Cloudflare Workers and for
Node), shared logic is `packages/core`, the CLI is `packages/cli`. Read
`docs/feature-map.md` for the product vocabulary before naming anything.

## Commands

| When | Run |
|---|---|
| Once after cloning, and after dependencies change | `sh scripts/setup.sh` |
| Before every commit, and before saying work is done | `sh scripts/check.sh` |
| Before pushing a large change, to run what GitHub will run | `sh scripts/ci.sh` |

`scripts/check.sh` is the definition of "passing". If it passes and the change
is still wrong, the fix includes a new check, not only the code. `scripts/ci.sh`
is the full pipeline: it adds the licence check, both builds, the database
tests on D1 and libSQL, and the commit policy for commits not yet pushed. GitHub runs it on every push; the `pre-push` hook
runs only the fast tier, `scripts/check.sh` and the commit policy.

## How this repository is governed

Rules live in checks, not in this file. `docs/quality-gates.md` lists every rule
and the script or lint that enforces it. This file is capped at 80 lines by
`scripts/check.sh` and holds only what a check cannot decide.

When you are corrected, or you find a mistake a check would have caught:

1. Add or extend a check under `scripts/` (later: a lint rule or a test).
2. Make its failure message say what to change at the root cause.
3. Record it in `docs/quality-gates.md`.

Add a sentence here only when no check can express the rule.

## Judgment calls

- **Ownership.** A human owns every commit. Commit messages carry no AI
  attribution, co-author trailer or session link; the hooks reject them.
- **Comments.** Do not write code comments. Put the intent in names, types and
  tests. A comment is acceptable only for a constraint that the code cannot
  show, such as a vendor bug with a link.
- **Banned over documented.** If an API is easy to misuse, propose banning it
  with a lint rule instead of documenting the correct usage.
- **Evidence over claims.** Show that a change works with the output of a
  command, a test, or a screenshot. Do not describe a result you did not
  observe.
- **Scope.** Do what was asked. Raise adjacent problems; do not fix them
  unasked.
- **Licence.** The code is under PolyForm Noncommercial 1.0.0. Do not add a
  dependency whose licence forbids that, and do not copy code from elsewhere
  without checking its licence.

## Ask a human first

- Pushing, opening a pull request, publishing a package, or deploying.
- Deleting or rewriting history, files you did not create, or data.
- Adding a dependency, a service, or a new top-level directory.
- Changing `LICENSE`, `.githooks/`, or the patterns that the hooks enforce.

## Commit messages

Conventional Commits: `type(scope): summary` in the imperative, under 72
characters. Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`, `ci`.
