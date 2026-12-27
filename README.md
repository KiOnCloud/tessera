# Tessera

A lightweight translation management system for software products.

Developers push translation files in, translators edit and approve strings on
the web, AI drafts what is missing, and approved translations return to the
repository through a CLI.

**Status:** early development. The app skeleton builds and runs on Cloudflare
Workers and on Node, with accounts, workspaces, team invitations, projects, a glossary, file
import and export, and the Strings board where translations are written and approved. See
[docs/feature-map.md](docs/feature-map.md) for what is built and what is planned.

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

To add the sample project "Kopi mobile" (6 keys, 4 languages) to the first
workspace of that local database, after you have signed up and created one:

```sh
pnpm --filter @tessera/web run seed:demo
```

The same source builds for either runtime:

```sh
pnpm --filter @tessera/web run build:node      # then: pnpm --filter @tessera/web start
pnpm --filter @tessera/web run build:workers   # then: wrangler deploy, from apps/web
```

### Configuration

The Node server reads environment variables. The Worker reads the same names
from `vars` in `apps/web/wrangler.jsonc`, and `BETTER_AUTH_SECRET` from a
secret (locally from `apps/web/.dev.vars`; copy `.dev.vars.example`).

| Name | Meaning | Default |
|---|---|---|
| `BETTER_AUTH_SECRET` | Signs sessions. Required in production. | none |
| `APP_URL` | Public address, used in invite and reset links | the address of the request |
| `SIGNUP_MODE` | `invite` or `open` | `invite` |
| `SIGNUP_ALLOWLIST` | Comma-separated emails that may sign up without an invitation | empty |
| `MAIL_FROM` | Sender address. Without it no email is sent and invitations are shared as links. | none |
| `SMTP_URL` | Node only: the SMTP server, for example `smtps://user:pass@host` | none |
| `DATABASE_URL` | Node only: the libSQL database | `file:./data/tessera.db` |

On a new server the first person to sign up needs no invitation; create that
account before sharing the address. With `SIGNUP_MODE=invite` everyone after
that needs an invite link or an allow-listed email. The Worker sends email
through the `EMAIL` binding of Cloudflare Email Sending, which needs a domain
onboarded to it.

### Browser tests

```sh
pnpm --filter @tessera/web exec playwright install chromium   # once
pnpm --filter @tessera/web run build:node && pnpm --filter @tessera/web run e2e
```

Commit messages must not credit an AI tool as author or co-author, and must not
link to an AI session. The hooks reject such commits and CI checks every pushed
commit again. The rules and the scripts that enforce them are listed in
[docs/quality-gates.md](docs/quality-gates.md).

## Working with AI agents

[AGENTS.md](AGENTS.md) is the single source of instructions for coding agents.
`CLAUDE.md` and `GEMINI.md` only import it.
