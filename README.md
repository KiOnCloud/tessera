# Tessera

A lightweight translation management system for software products.

Developers push translation files in, translators edit and approve strings on
the web, AI drafts what is missing, and approved translations return to the
repository through a CLI.

**Status:** first release in preparation. The app runs on Cloudflare Workers and on Node,
with accounts, workspaces, team invitations, projects, a glossary, file import and export,
the Strings board where translations are written and approved, AI drafts, an HTTP API,
webhooks and the `tessera` command. See [docs/feature-map.md](docs/feature-map.md) for what is built.

## What it looks like

The screenshots show a sample project with made-up strings.

The Strings board lists every key beside its translation in each language, with the
state of each one: approved, waiting for review, changed at the source, or missing.

![The Strings board of a sample project, with Vietnamese and Japanese columns](apps/web/public/site/strings-board.png)

The Editor opens beside the board. It runs the checks as you type, and a translation
that drops a placeholder cannot be approved.

![The Editor open beside the board on a Vietnamese translation whose source changed](docs/images/translation-editor.png)

Importing a file shows every change before anything is applied.

![The import preview listing one changed source text](docs/images/file-import-preview.png)

## Run it

- On your own server, with Docker: [docs/self-hosting.md](docs/self-hosting.md).
- First steps, from an empty account to translated texts: [docs/getting-started.md](docs/getting-started.md).
- Show whether your server works: [docs/status-page.md](docs/status-page.md).
- Sell plans on a server you run for others, with a commercial licence: [docs/billing.md](docs/billing.md).
- Sync a repository with the `tessera` command: [docs/cli.md](docs/cli.md).
- Show the texts in a React, Next.js or other web app, and edit them on the page: [docs/react.md](docs/react.md).
- Connect other programs with the HTTP API and webhooks: [docs/api.md](docs/api.md).
- How the hosted service is deployed to Cloudflare:
  [docs/deploy-cloudflare.md](docs/deploy-cloudflare.md).

## Licence

Source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE).
You may use, modify and share this software for noncommercial purposes.
Commercial use is not permitted without a commercial licence from KiOnCloud;
[docs/self-hosting.md](docs/self-hosting.md) says how to ask for one. This is not an OSI-approved open source
licence. Parts adapted from other projects keep their licence:
[docs/third-party-notices.md](docs/third-party-notices.md).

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
pnpm --filter @tessera/web run build:workers   # then: wrangler deploy --dry-run, from apps/web
```

The Node server applies database migrations when it starts, and first copies a
database that holds data to `backups/` beside it. A real deploy to Cloudflare
goes through `pnpm --filter @tessera/web run deploy:workers staging`, which
exports the D1 database before it migrates.

### Configuration

The Node server reads environment variables. The Worker reads the same names
from `vars` in `apps/web/wrangler.jsonc`, and `BETTER_AUTH_SECRET` from a
secret (locally from `apps/web/.dev.vars`; copy `.dev.vars.example`). On the Worker
`ANTHROPIC_API_KEY` is a secret too: `wrangler secret put ANTHROPIC_API_KEY`.

| Name | Meaning | Default |
|---|---|---|
| `BETTER_AUTH_SECRET` | Signs sessions. Required in production. | none |
| `APP_URL` | Public address, used in invite and reset links | the address of the request |
| `SIGNUP_MODE` | `invite` or `open` | `invite` |
| `SIGNUP_ALLOWLIST` | Comma-separated emails that may sign up without an invitation | empty |
| `MAIL_FROM` | Sender address. Without it no email is sent and invitations are shared as links. | none |
| `SMTP_URL` | Node only: the SMTP server, for example `smtps://user:pass@host` | none |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | Sign-in with Google or GitHub, on when both values are set; secrets on the Worker | none |
| `CLIENT_ADDRESS_HEADER` | Node only: the header in which a reverse proxy passes the visitor's address | none |
| `DATABASE_URL` | Node only: the libSQL database | `file:./data/tessera.db` |
| `ANTHROPIC_API_KEY` | Claude API key. Without it AI draft is off and its buttons are hidden. | none |
| `AI_MODEL` | Claude model that writes AI drafts, for example `claude-haiku-5-5` for lower cost | `claude-sonnet-5-6` |
| `AI_MONTHLY_CELL_LIMIT` | Texts of one workspace that AI may draft or read in a calendar month (UTC). `0` turns both off. | no limit; `2000` in `wrangler.jsonc` |
| `ANTHROPIC_BASE_URL` | Address of the Claude API, for a gateway or a test server | the Claude API |

On a new server the first person to sign up needs no invitation; create that
account before sharing the address. With `SIGNUP_MODE=invite` everyone after
that needs an invite link or an allow-listed email. The Worker sends email
through the `EMAIL` binding of Cloudflare Email Sending, which needs a domain
onboarded to it.

### AI draft

AI draft is optional. With `ANTHROPIC_API_KEY` set, a person who may translate a
language can ask Claude for a first draft of a missing translation, one tile
from the Editor or every missing tile from the Strings board. The self-hosting guide
lists [what a draft sends](docs/self-hosting.md#ai-draft) to the Claude API. AI can also
read translations for spelling and grammar on the Checks page. Nothing is sent until
someone asks for one of these, or turns on that a project drafts its new texts by
itself. A draft is saved as To review and is never approved by the server. The
key stays on the server: it is not sent to the browser and not written to logs.
Usage is counted per workspace and month in the `ai_usage` table and shown in
the project's Settings; the bill itself is on the Claude Console account that
owns the key.

### API keys and the CLI

A project's Settings has an API keys section for people who manage it. A key
is shown once and stored only as a SHA-256 hash; it works for one project,
within the scopes chosen for it (`read`, `write`, `translate`), at up to 120 requests a minute. The
HTTP API under `/api/v1/projects/<project>/` takes it as
`Authorization: Bearer <key>`; [docs/api.md](docs/api.md) describes it, and
`/api/v1/openapi.json` describes it for machines. The CLI in `packages/cli` is a
client of that API; [docs/cli.md](docs/cli.md) describes it. To build it:

```sh
pnpm --filter @tessera/cli run build   # writes packages/cli/dist/tessera.mjs
```

### AI agents

An AI agent works with a server at `/mcp`, after a person approves it in the
browser or with an API key. [docs/mcp.md](docs/mcp.md) describes how to connect
one and what it may do.

### Browser tests

```sh
pnpm --filter @tessera/web exec playwright install chromium   # once
pnpm --filter @tessera/cli run build
pnpm --filter @tessera/web run build:node && pnpm --filter @tessera/web run e2e
```

To run the same scenarios against the Docker image, start it with the test
settings and point the tests at it:

```sh
BETTER_AUTH_SECRET=$(openssl rand -hex 32) docker compose -f docker-compose.yml -f apps/web/e2e/compose.e2e.yml up --detach --build --wait
E2E_BASE_URL=http://localhost:3000 pnpm --filter @tessera/web run e2e
docker compose down --volumes
```

The CLI scenario runs the built `tessera` command against the test server, and
runs every `npx tessera` line of [docs/cli.md](docs/cli.md) so the document
cannot drift from the command.

The AI scenario talks to a stand-in Claude server that the test starts on port
3190, so the browser tests need no key and spend nothing. To try a real key
against six sample strings, run
`ANTHROPIC_API_KEY=... pnpm exec vitest run --config apps/web/vitest.smoke.config.ts`;
without a key those tests are skipped. They are not part of `scripts/check.sh`
or `scripts/ci.sh`, because they spend money.

Commit messages must not credit an AI tool as author or co-author, and must not
link to an AI session. The hooks reject such commits and CI checks every pushed
commit again. The rules and the scripts that enforce them are listed in
[docs/quality-gates.md](docs/quality-gates.md).

## Working with AI agents

[AGENTS.md](AGENTS.md) is the single source of instructions for coding agents.
`CLAUDE.md` and `GEMINI.md` only import it.
