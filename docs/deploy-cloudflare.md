# Deploying to Cloudflare

How the hosted service runs on Cloudflare Workers with a D1 database. There
are two environments, `staging` and `production`, both described in
`apps/web/wrangler.jsonc` under `env`. The top level of that file is only for
local development and the local browser tests.

Run every command on this page from `apps/web`.

## What the account needs

- **Workers Paid.** Password hashing needs more CPU time than the free plan
  gives a request, and on the free plan Email Sending delivers only to
  addresses verified in the account.
- **A domain that uses Cloudflare DNS**, for the app address and for sending
  email.

## Set up an environment once

The steps are the same for `staging` and `production`; they are shown for
`staging`.

1. Sign in: `pnpm exec wrangler login`.
2. Create the database: `pnpm exec wrangler d1 create tessera-staging`. Put the
   `database_id` it prints into `env.staging.d1_databases` in `wrangler.jsonc`.
3. Create the bucket for uploaded files:
   `pnpm exec wrangler r2 bucket create tessera-staging-files`. Without it the
   deploy fails. An installation from before file storage needs this once too.
4. In `env.staging.vars`, set `APP_URL` to the public address and `MAIL_FROM`
   to the sender address. Keep `SIGNUP_MODE` at `invite`: open sign-up needs
   terms of use that the service does not have yet.
5. Store the secrets. `BETTER_AUTH_SECRET` signs sessions and is required;
   `ANTHROPIC_API_KEY` turns AI draft on. `GOOGLE_CLIENT_ID` with
   `GOOGLE_CLIENT_SECRET`, and `GITHUB_CLIENT_ID` with `GITHUB_CLIENT_SECRET`,
   turn on signing in there; their callback address is
   `<APP_URL>/api/auth/callback/google` or `.../github`.

   ```sh
   pnpm exec wrangler secret put BETTER_AUTH_SECRET --env staging
   pnpm exec wrangler secret put ANTHROPIC_API_KEY --env staging
   ```

6. Set up email, described below.
7. Deploy, described below. To serve the app on its own domain, add
   `"routes": [{ "pattern": "app.example.org", "custom_domain": true }]` to the
   environment before deploying.

`AI_MONTHLY_CELL_LIMIT` in `vars` is how many AI drafts one workspace may
request in a calendar month. Without [billing](billing.md) this
number is the only limit on what a workspace can spend on the Claude API key.

`FEATURES` in `vars` turns optional features on, as in
[self-hosting](self-hosting.md#settings). Their keys, such as `OPENAI_API_KEY`, are
secrets, and `AI_SECOND_MODELS`, `SITE_LINKS`, `STATUS_URL`, `GUIDE_MAIL_FROM` and `SUMMARY_TO` go into `vars`.
The settings for [selling plans](billing.md) go there too, except `POLAR_ACCESS_TOKEN` and
`POLAR_WEBHOOK_SECRET`, which are secrets. A cron trigger starts background work
every minute, such as deleting a project in parts and sending webhooks again.

A Worker cannot look up where a host name leads, so a webhook address is checked
as it is written: private addresses and `http` are refused, and a public name
that leads to a private address is not noticed.

The `ratelimits` of `apps/web/wrangler.jsonc` stop one network that reads
[public addresses](feature-map.md#publishing) too often. They need no set-up.
Their `namespace_id` has to be a number that no other Worker of the account uses.

## Email

Invitations and password resets go out through Cloudflare Email Sending, bound
as `EMAIL`. Before turning it on for a domain:

1. Look at the domain's DMARC record, the TXT record at `_dmarc.<domain>`. If
   there is none, Cloudflare adds `v=DMARC1; p=reject;`. From then on, mail
   that another service sends from the same domain is rejected unless that
   service passes SPF or DKIM for the domain. If anything else sends from the
   domain, either give it a DMARC record of your own first, or send Tessera's
   email from a subdomain such as `mail.example.org`.
2. Turn sending on: `pnpm exec wrangler email sending enable mail.example.org`.
3. Turn Email preview off. New sending domains store every sent message for
   about seven days, and invitation and reset emails carry single-use links. In
   the dashboard, open Compute, then Email Service, then Email Sending, select
   the domain, open Settings and switch "Enable email preview" off.

A new account starts with a low daily sending quota shared by everything in the
account. Ask for a higher one on the Limits page of the dashboard before
inviting many people. When a send fails, the app still shows the invite link so
the owner can copy it.

## Deploy

```sh
pnpm run deploy:workers staging
```

The script does four things in order and stops at the first failure:

1. exports the database to `apps/web/backups/tessera-staging-<time>.sql`;
2. applies new migrations to the database;
3. builds the Worker for that environment (`CLOUDFLARE_ENV=staging`);
4. uploads it with `wrangler deploy`.

The exported file contains everything users stored in the database; uploaded
files stay in the R2 bucket and are not exported. The `backups` folder is
ignored by git; keep the files somewhere private and never attach them to an
issue or a workflow run. Deploying to production is always this command, run by
a person: the release workflow builds the Docker image and does not deploy.

## After the first deploy to staging

Local tests cannot show these, so check them by hand on the deployed Worker:

- signing up, signing in and accepting an invitation finish without a timeout;
- importing a file with 5,000 keys finishes;
- an invitation email and a password reset email reach a mailbox outside the
  domain.

Then run the browser scenarios against staging. They need an empty database,
because the first account signs up without an invitation, so run them right
after creating the staging database:

```sh
E2E_BASE_URL=https://staging.example.org E2E_TARGET=workers pnpm run e2e
```

## Roll back

`pnpm exec wrangler rollback --name tessera-production` returns to the previous
upload. Migrations only add tables and columns, so the previous version runs on
the migrated database.

To undo a migration's effect on data, restore the export made before it into an
empty database. The export lists some tables before the tables they refer to,
so order it first:

```sh
node ../../scripts/order-d1-export.mjs backups/tessera-staging-2026-03-01T093005Z.sql backups/restore.sql
pnpm exec wrangler d1 execute tessera-staging --env staging --remote --file backups/restore.sql
```

D1 also keeps Time Travel history for 30 days on Workers Paid:
`pnpm exec wrangler d1 time-travel restore tessera-staging --env staging --timestamp <time>`
returns the database to a moment before the migration.
