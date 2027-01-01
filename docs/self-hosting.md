# Self-hosting Tessera

Tessera runs as one container with one SQLite file. This page takes you from a
clone of the repository to a server your team can use, and covers upgrades,
backups and restoring.

## What you may use it for

Tessera is under the [PolyForm Noncommercial License 1.0.0](../LICENSE). You
may run, change and share it for noncommercial purposes: personal projects,
study, research, charities, schools and public bodies. Running it for a
business, or as part of a paid product or service, is commercial use and the
licence does not allow it. The Docker image carries the same licence as the
label `org.opencontainers.image.licenses` and as the file `/app/LICENSE`.

To use Tessera commercially you need a commercial licence from KiOnCloud. Ask
for one by opening an issue at https://github.com/KiOnCloud/tessera/issues, or
use the hosted service instead.

## Start a server

You need Docker with the compose plugin.

```sh
git clone https://github.com/KiOnCloud/tessera.git
cd tessera
cp .env.example .env
```

Open `.env` and set `BETTER_AUTH_SECRET` to a long random value, for example
the output of `openssl rand -hex 32`. The server signs sessions with it, so
keep it private and do not change it later: changing it signs everyone out.

```sh
docker compose up --detach --build --wait
```

The first build takes a few minutes; later starts take seconds. When the
command returns, open http://localhost:3000/sign-up and create the first
account. The first account on a new server needs no invitation, so create it
before you share the address. Everyone after that joins through an invite link
from the Team page.

## Settings

`docker compose` reads these from `.env`. Change a value, then run
`docker compose up --detach` again.

| Name | Meaning | Default |
|---|---|---|
| `BETTER_AUTH_SECRET` | Signs sessions. Required. | none |
| `APP_URL` | The public address, used in invite and reset links | `http://localhost:3000` |
| `PORT` | The port on the host | `3000` |
| `SIGNUP_MODE` | `invite`, or `open` to let anyone create an account | `invite` |
| `SIGNUP_ALLOWLIST` | Comma-separated emails that may sign up without an invitation | empty |
| `MAIL_FROM` | Sender address for invitations and password resets | none |
| `SMTP_URL` | The SMTP server, for example `smtps://user:password@mail.example.org` | none |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | An OAuth client of Google. With both, people can sign in with Google. | none |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | An OAuth app of GitHub. With both, people can sign in with GitHub. | none |
| `CLIENT_ADDRESS_HEADER` | The header in which your reverse proxy passes the address of the visitor, such as `x-forwarded-for`. The last address in it counts. | none |
| `ANTHROPIC_API_KEY` | Claude API key. Without it AI draft is off and its buttons are hidden. | none |
| `AI_MODEL` | Claude model that writes AI drafts | `claude-sonnet-5-6` |
| `AI_SECOND_MODELS` | With the feature `ai-vendors`: the models that take a second look at drafts, as `vendor/model`, separated by commas. The vendor is `openai`, `google` or `anthropic`. The next one is asked only when one gives no answer. | none |
| `OPENAI_API_KEY`, `GEMINI_API_KEY` | The keys for the vendors that `AI_SECOND_MODELS` names. `OPENAI_BASE_URL` and `GEMINI_BASE_URL` change the address, for a gateway. | none |
| `AI_MONTHLY_CELL_LIMIT` | Texts of one workspace that AI may draft or read in a calendar month. `0` turns both off. | no limit |
| `WEBHOOK_PRIVATE_HOSTS` | Comma-separated hosts of your own network that webhooks may be sent to, such as `ci.internal` | none |
| `SITE_LINKS` | With the feature `public-pages`: links at the foot of each page, such as `Privacy=https://example.com/privacy, Terms=https://example.com/terms` | none |
| `STATUS_URL` | The address of your [status page](status-page.md). Tessera then links to it from the sign-in page and the navigation. | none |
| `GUIDE_MAIL_FROM` | With the feature `guide-emails`: the sender of these emails. An address of its own keeps a complaint about them away from sign-in codes. | `MAIL_FROM` |
| `SUMMARY_TO` | With the feature `guide-emails`: the address of the operator, which gets one summary a day | none |
| `BILLING_PLANS`, `BILLING_CREDIT_PACKS`, `POLAR_ACCESS_TOKEN`, `POLAR_WEBHOOK_SECRET`, `POLAR_API_URL` | With the feature `billing`: what you sell and your account at Polar, see [selling plans](billing.md) | none |
| `FEATURES` | Comma-separated optional features to turn on: `ai-vendors`, `public-pages`, `guide-emails`, `billing`. An unknown name stops the server. | empty |

Without `MAIL_FROM` and `SMTP_URL` the server sends no email. Invitations are
then shared as links that the owner copies from the Team page, and the password
reset page says that email is not set up.

### Signing in

With email set up, the sign-in page also offers a code by email. Google and
GitHub need an OAuth client of your own with this callback address:

- Google: `<APP_URL>/api/auth/callback/google`
- GitHub: `<APP_URL>/api/auth/callback/github`

Tessera asks them for the name and the verified email address, and stores
neither their tokens nor the picture.

A wrong password is counted per email address: 100 an hour. Set
`CLIENT_ADDRESS_HEADER` when a reverse proxy is in front of the server; then
ten an address and network in 15 minutes count as well, and codes are limited
per network. Set it only to a header that your proxy always writes itself: a
visitor who can write it can get around these limits.

### Webhooks

A webhook is an address that a person who manages a project chooses, so the
server sends only to the public internet: it looks the name up, refuses it when
one of its addresses is private, and connects to the address it checked. To let
webhooks reach a service in your own network, put its host name in
`WEBHOOK_PRIVATE_HOSTS`; `http` is allowed there too. Everyone who manages a
project can then make the server send a `POST` to that host. Link-local
addresses, where clouds keep the credentials of a machine, are never allowed.

The signing secrets are stored encrypted with `BETTER_AUTH_SECRET`. When you
change it, make each webhook again.

### Public addresses

Apps read [published texts](feature-map.md#publishing) from `/live/` on this
server, without signing in, so `APP_URL` has to be an address they reach. A
server that is not open to the internet can publish to apps in its own network
only. Answers may be kept for 15 seconds, so a cache in front of the server that
follows `Cache-Control` takes most of the load. With `CLIENT_ADDRESS_HEADER` set,
one network may read 1,200 files a minute; without it there is no limit.

### AI agents and logins

AI agents connect at `/mcp` and terminals with `tessera login`. Both need
`APP_URL` to be the address people use, because it is part of every sign-in. Use
`https` for it on anything but your own computer: most agents refuse to
sign in otherwise. An app may name itself with the address of a document, which the
server then reads from the public internet; it never reads one from a private
address, and `WEBHOOK_PRIVATE_HOSTS` does not change that. No setting turns
agents on, and none of this needs a Claude API key.

### AI draft

With `ANTHROPIC_API_KEY` set, a draft sends the source text, its context and
what it said before it last changed, the project description, the note for the
language, the glossary terms it contains, up to eight nearby strings and up to
three approved translations to the Claude API. These come from the same project,
and from another project of the workspace only when both share their translation
memory. Reading with AI sends the translation, its source text and the
glossary terms it contains. Screenshots are sent only from a project that turned
on Show screenshots to AI. Nothing is sent until someone asks for a draft or a
reading, or a project drafts its new texts automatically, which is off at
first. The bill is on the Claude Console account that owns the key.

With `public-pages` in `FEATURES`, a visitor who is not signed in finds a start page
at `/` instead of the sign-in form, with pages for the features, the file formats and
this documentation. They come with a site map, `/llms.txt`, and a Markdown version of
each page (`/features.md`). A server for your own team does not need them: without the
feature these addresses answer 404 and `/` leads to the sign-in form.

With `guide-emails` in `FEATURES`, the server writes to people who signed up and got
stuck: once when they have no texts after a day, and once when their texts have no
translation a day later. Only owners who started a workspace themselves in the last
14 days and proved their address get them. An email that could not be sent is not
tried again, so nobody gets one twice. Each has a link that stops them, and people
can turn them off under Your account. `SUMMARY_TO` also gets an email each day after
01:00 UTC with the number of people at each step and the addresses of the new ones. It
never has a text in it. Say in your privacy policy that you send these emails before
you turn them on.

With `ai-vendors` in `FEATURES`, a model of another company can take a second
look at each draft. Two people have to agree: you name the models in
`AI_SECOND_MODELS`, and an owner of each workspace allows it in the project
settings. Until both did, no request goes to another company. The same texts as
for the draft are sent, with the draft. The draft of Claude stays when there is no
answer within 45 seconds or when the change fails the checks. A draft with a second
look counts once towards the monthly limit, and costs more; the settings show the
tokens of each model. The server does not start when the feature is on and a model
or its key is missing.

To serve the app on your own domain, put a reverse proxy that terminates HTTPS
in front of port 3000 and set `APP_URL` to the public `https://` address.

## Where the data is

Everything is in the Docker volume `tessera-data`, mounted at `/data`: the
database `tessera.db`, the folder `files` with uploaded files, and the folder
`backups`. Deleting the volume deletes
the workspace, so `docker compose down --volumes` is the one command to avoid.

`GET /api/health` answers `{"ok":true,...}` when the server and the database
work. The image uses it as its health check. `failedJobs` in the answer counts
background work that stopped after five attempts; the log names each one.

## Upgrade

```sh
git pull
docker compose up --detach --build --wait
```

The server applies new database migrations when it starts. Before it applies
any, it copies the database to
`/data/backups/tessera-<time>-before-<migration>.db` and writes the name of the
copy to the log (`docker compose logs tessera`). Migrations only add tables and
columns, so the previous version still runs on the upgraded database.

## Back up

To copy the database of the running server:

```sh
docker compose exec tessera node scripts/backup-sqlite.ts
```

The command prints the file it wrote, `/data/backups/tessera-<time>-manual.db`.
It never overwrites a backup. Copy the backups off the machine regularly:

```sh
docker compose cp tessera:/data/backups ./tessera-backups
docker compose cp tessera:/data/files ./tessera-files
```

The database refers to the uploaded files, so copy both at the same time and
restore them together.

## Restore

Stop the server, put a backup in place of the database, and start it again.
Replace the file name with the backup you want.

```sh
docker compose stop tessera
docker compose run --rm --no-deps --entrypoint sh tessera -c "cp /data/backups/tessera-2026-03-01T093005Z-manual.db /data/tessera.db && rm -f /data/tessera.db-wal /data/tessera.db-shm"
docker compose start tessera
```

To go back to an earlier version after a bad upgrade, check out that version
with git, restore the copy made before the migration, and run
`docker compose up --detach --build --wait`.

## Without Docker

The same server runs on Node.js 24.15 or newer with pnpm:

```sh
sh scripts/setup.sh
pnpm --filter @tessera/web run build:node
BETTER_AUTH_SECRET=... pnpm --filter @tessera/web start
```

It listens on port 3000 and keeps its database in `apps/web/data/tessera.db`;
set `DATABASE_URL=file:/some/path/tessera.db` to move it. Uploaded files are in
`apps/web/data/files`; set `STORAGE_DIR` to move them. Back it up with
`pnpm --filter @tessera/web run db:backup`. The automatic copy before a
migration works the same way.
