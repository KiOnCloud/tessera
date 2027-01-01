# Selling plans

With the optional feature `billing`, the operator of a Tessera server can sell plans,
seats and AI credits through [Polar](https://polar.sh). Without it nothing is counted
or limited, and the Plan page does not exist.

Tessera's own licence does not allow commercial use, and selling plans is commercial
use. You need a commercial licence from KiOnCloud first, see
[self-hosting](self-hosting.md#what-you-may-use-it-for).

## How it works

- A plan belongs to a workspace and covers all its projects.
- It limits three things: the words that are stored, the AI credits of a calendar
  month, and the people in the workspace.
- The words are those of every source text and every translation into a language of its
  project. Texts in the trash and deleted projects do not count. Markup tags are not
  words, and languages without spaces are split into words by their dictionary.
- One AI credit is one draft, one text read by AI or one screenshot described. The
  credits of the plan are used first, then the bought ones, which do not expire.
- Members and open invitations take a seat each.
- At a limit only what adds to it is refused. Reading, exporting, shortening, approving
  and deleting always work, and a workspace that moves to a smaller plan keeps all its
  texts. The API answers 402.
- People pay on a page of Polar. Tessera never sees a card.

## Set it up

1. In Polar, create one product for each plan and period that you sell, with a fixed
   price, or a price for each seat for a plan that sells seats. Create a product that is
   paid once for each pack of credits.
2. Create an access token for your organization that may read products, orders and
   subscriptions, change subscriptions, and create checkouts and customer sessions.
3. Create a webhook endpoint with the address `<APP_URL>/api/polar` and the events
   `subscription.*` and `order.*`.
4. Set these on the server:

   | Name | Meaning |
   |---|---|
   | `FEATURES` | Add `billing` |
   | `POLAR_ACCESS_TOKEN` | The access token. Keep it secret |
   | `POLAR_WEBHOOK_SECRET` | The secret of the webhook endpoint. Keep it secret |
   | `BILLING_PLANS` | The plans, smallest first, as JSON |
   | `BILLING_CREDIT_PACKS` | Optional: the packs of credits, as JSON |
   | `POLAR_API_URL` | Optional: `https://sandbox-api.polar.sh` to try it without money |

   ```text
   BILLING_PLANS='[
     {"id": "free", "name": "Free", "words": 5000, "credits": 50, "seats": 2},
     {"id": "pro", "name": "Pro", "words": 200000, "credits": 2000, "seats": 10,
      "month": "<product>", "year": "<product>"},
     {"id": "team", "name": "Team", "words": null, "credits": 5000, "seats": "bought",
      "month": "<product>"}
   ]'
   BILLING_CREDIT_PACKS='[{"product": "<product>", "credits": 1000}]'
   ```

The numbers are an example, not advice. `null` means no limit, and `"bought"` means as
many people as were paid for. Exactly one plan has no product: the free one, which every
workspace has until it pays. The server does not start when a setting is missing or wrong.
Prices are not in the settings: the Plan page shows the ones that Polar has, at most ten
minutes old.

Try the whole path with the sandbox of Polar before you take money.

## What happens then

**Turning it on.** Tessera counts the words of every workspace in the background. Until
that is done the Plan page says Counting and no write is refused for its words. Afterwards each
write changes the count in the same step, and every text is counted again once a day.

**A payment.** Polar tells Tessera that something changed. Tessera uses this only as a
hint: it reads the subscription from Polar before it changes the plan, so an event that
comes late, twice or out of order does no harm. Once an hour it compares every plan with
Polar, for events that never came.

**Changing a plan.** An owner does this on the Plan page. A larger plan starts at once and
the difference is charged at once; a smaller one starts when the paid period ends. Any
owner can change or end the plan, but only the person who paid can open the page with the
card and the invoices.

**Deleting and leaving.** A workspace with a paid plan can be deleted only after the plan
is set to end, and so can the account of the person who pays for it or of its last member.
A person who paid and then left the workspace ends the plan on the Your account page. When
the account of the person who paid is gone, the plan runs out and has to be bought again.

**Paying too much.** Two people can pay for one workspace at the same moment, and a payment
page that is still open can be paid after the workspace is deleted. Tessera then sets the
subscription that nobody needs to end, so it is charged once and not again. It does not give
money back: the log names the subscription, and you refund its payment in Polar.

**Changing the settings.** New limits apply to all workspaces within an hour. Do not
take a product out of `BILLING_PLANS` while people pay for it: their plan then stays as it
is, and the log says so.

**Turning it off.** Limits no longer apply, and Polar goes on charging. End the
subscriptions in Polar first.

With `public-pages` on as well, `/pricing` shows the plans to visitors.
