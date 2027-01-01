# A status page for Tessera

`apps/status` is a small Cloudflare Worker with a database of its own. Each minute
it asks your Tessera server whether it works, and it shows what it found at its own
address, in English and Vietnamese. It runs apart from Tessera, so it stays up when
Tessera is down. It works for a server on Cloudflare and for one that you host
yourself, as long as the server can be reached from the internet.

It is optional. Nothing of it runs until you deploy it.

## What it checks

| Part | It is down when |
|---|---|
| Website | The sign-in page does not open |
| API, command line and agents | The description of the API does not open, or `/mcp` does not ask a caller without a key to sign in |
| Database | `/api/health`, which writes to the database and reads from it, does not answer that all is well |
| Published texts | The file named in `LIVE_ADDRESS` does not open. Without this setting the part is not shown |

A check waits 10 seconds for an answer. When it fails, the Worker tries once more 3
seconds later, and only the second failure counts. An answer that says "asked too
often" (429) counts as working. An outage begins at the first failed check and ends
at the first good one, so its length is right to about a minute. Days and outages are
kept for 90 days.

The Worker calls itself `tessera-status` and sends no key, so it reads nothing that a
visitor could not read.

## Deploy it

You need a Cloudflare account. Run these in `apps/status`.

1. Create the database, and put the `database_id` that the command prints into
   `wrangler.jsonc`:

   ```sh
   pnpm exec wrangler d1 create tessera-status
   ```

2. Set the `vars` in `wrangler.jsonc`:

   | Name | What it is |
   |---|---|
   | `TARGET` | The address of your Tessera server, such as `https://tessera.example.com` |
   | `LIVE_ADDRESS` | Optional: the path of one published file, such as `/live/…/en.json` |
   | `CONTACT` | Optional: an email address for people who need help. Everyone who opens the page sees it |

3. Create the tables and deploy:

   ```sh
   pnpm exec wrangler d1 migrations apply tessera-status --remote
   pnpm exec wrangler deploy
   ```

4. Set `STATUS_URL` of your Tessera server to the address of the page. Tessera then
   links to it from the sign-in page, the navigation and the public pages.

The first figures come within a minute.

## For programs

`/status.json` has the same facts and can be read from any website. `status` is one of:

| Value | Meaning |
|---|---|
| `good` | Every part worked at the last check |
| `down` | At least one part did not |
| `late` | The last check is more than 5 minutes old, so the figures may be out of date |
| `new` | Nothing was checked yet |
| `unknown` | The database of the status page does not answer. The HTTP status is 503 |

## Limits

The page itself can be down when Cloudflare is down. If Tessera runs on Cloudflare too,
such an outage takes both, and it is not recorded.
