# Tessera

A lightweight translation management system for software products.

Developers push translation files in, translators edit and approve strings on
the web, AI drafts what is missing, and approved translations return to the
repository through a CLI.

**Status:** early setup. No application code yet. See
[docs/feature-map.md](docs/feature-map.md) for what is planned.

## Licence

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE).
You may use, modify and share this software for noncommercial purposes.
Commercial use is not permitted. This is not an OSI-approved open source
licence.

Required Notice: Copyright (c) 2026 KiOnCloud (https://github.com/KiOnCloud)

## Contributing

After cloning, install the git hooks:

```sh
sh scripts/setup.sh
```

Before committing:

```sh
sh scripts/check.sh
```

To run the same pipeline as GitHub before pushing:

```sh
sh scripts/ci.sh
```

The `pre-push` hook runs it for you and stops the push when it fails. On
Windows, run these commands from Git Bash.

Commit messages must not credit an AI tool as author or co-author, and must not
link to an AI session. The hooks reject such commits and CI checks every pushed
commit again. The rules and the scripts that enforce them are listed in
[docs/quality-gates.md](docs/quality-gates.md).

## Working with AI agents

[AGENTS.md](AGENTS.md) is the single source of instructions for coding agents.
`CLAUDE.md` and `GEMINI.md` only import it.
