# Tessera

A lightweight translation management system for software products.

Developers push translation files in, translators edit and approve strings on
the web, AI drafts what is missing, and approved translations return to the
repository through a CLI.

**Status:** early development. The app skeleton builds and runs on Cloudflare
Workers and on Node; no product feature is built yet. See
[docs/feature-map.md](docs/feature-map.md) for what is planned.

## Licence

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE).
You may use, modify and share this software for noncommercial purposes.
Commercial use is not permitted. This is not an OSI-approved open source
licence.

Required Notice: Copyright (c) 2026 KiOnCloud (https://github.com/KiOnCloud)

## Contributing

During the MVP the project takes issues, not pull requests from outside the
team. [CONTRIBUTING.md](CONTRIBUTING.md) explains why.

## Development

You need Node.js (the version in `.node-version`) and pnpm (the version in
`package.json`). After cloning, install the git hooks and the dependencies:

```sh
sh scripts/setup.sh
```

Before committing, run the fast tier: formatting, lint, types, the comment
check and unit tests.

```sh
sh scripts/check.sh
```

Before pushing a large change, run the full pipeline that GitHub runs:

```sh
sh scripts/ci.sh
```

The `pre-commit` and `pre-push` hooks run the fast tier for you. On Windows,
run these commands from Git Bash.

To run the app locally on Node with a SQLite file under `apps/web/data/`:

```sh
pnpm --filter @tessera/web dev
```

The same source builds for either runtime:

```sh
pnpm --filter @tessera/web run build:node      # then: pnpm --filter @tessera/web start
pnpm --filter @tessera/web run build:workers   # then: wrangler deploy, from apps/web
```

Commit messages must not credit an AI tool as author or co-author, and must not
link to an AI session. The hooks reject such commits and CI checks every pushed
commit again. The rules and the scripts that enforce them are listed in
[docs/quality-gates.md](docs/quality-gates.md).

## Working with AI agents

[AGENTS.md](AGENTS.md) is the single source of instructions for coding agents.
`CLAUDE.md` and `GEMINI.md` only import it.
