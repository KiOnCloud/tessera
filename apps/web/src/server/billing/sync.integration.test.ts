import { expect, test } from "vitest";
import { openShop, RETURN_TO, said } from "../../../test/billing-shop";
import { addMember, addWorkspace } from "../../../test/project-fixture";
import { billingEvent, creditGrant, workspacePlan } from "../db/schema";
import { countWordsInTurn } from "../jobs/billing";
import type { JobDeps } from "../jobs/run";
import { deleteAccount, deleteWorkspace } from "../repo/deletion";
import { readWorkspacePlan } from "../repo/plan";
import { createKey } from "../repo/strings";
import { buy, visitPortal } from "./desk";
import { receivePolarEvent } from "./receive";
import { syncEverything, syncWorkspace } from "./sync";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

test("a paid checkout gives the workspace its plan once Polar tells about it", async () => {
  const { polar, pay, deliver, plan, page, place } = await openShop();
  const subscription = await pay("pro-month");
  expect(polar.asked.find(({ path }) => path === "/v1/checkouts/")?.body).toMatchObject({
    products: ["pro-month"],
    external_customer_id: place.buyer.id,
    metadata: { workspace_id: place.workspaceId, buyer_id: place.buyer.id },
    success_url: RETURN_TO,
  });
  expect(await plan()).toMatchObject({ planId: "free", wordLimit: 10 });

  expect(await said(await deliver("subscription.active", subscription))).toEqual([200, "applied"]);
  expect(await plan()).toMatchObject({
    planId: "pro",
    wordLimit: 100,
    creditLimit: 20,
    seatLimit: 5,
    subscriptionId: subscription.id,
  });
  expect(await page()).toMatchObject({
    planName: "Pro",
    subscription: { period: "month", buyer: "Mai", isBuyer: true, endsWithPeriod: false },
    plans: [
      { id: "free", offers: {} },
      {
        id: "pro",
        offers: { month: { price: { amount: 1900, currency: "USD", perSeat: false } } },
      },
      { id: "team", offers: { month: { price: { amount: 850, perSeat: true } } } },
    ],
  });
});

test("late, repeated and reordered events end in the plan that Polar has now", async () => {
  const { db, polar, pay, deliver, plan, pass } = await openShop();
  const subscription = await pay("pro-month");
  const asItWas = { ...subscription };
  const stored = polar.subscriptions.get(String(subscription.id));
  if (stored === undefined) throw new Error("expected a subscription");
  stored.status = "canceled";

  expect(await said(await deliver("subscription.revoked", stored, "ended"))).toEqual([
    200,
    "applied",
  ]);
  pass(MINUTE);
  expect(await said(await deliver("subscription.active", asItWas, "begun"))).toEqual([
    200,
    "applied",
  ]);
  expect(await plan()).toMatchObject({ planId: "free", subscriptionId: null, wordLimit: 10 });

  const asked = polar.asked.length;
  expect(await said(await deliver("subscription.active", asItWas, "begun"))).toEqual([
    200,
    "known",
  ]);
  expect(polar.asked).toHaveLength(asked);
  expect(await db.select().from(billingEvent)).toHaveLength(2);
});

test("a slow older reading does not replace a newer one", async () => {
  const { billing, place, pay, plan, clock } = await openShop();
  await pay("pro-month");
  await syncWorkspace(billing, place.workspaceId, () => new Date(clock().getTime() + MINUTE));
  const nobodyPays = { ...billing, polar: { ...billing.polar, fetch: emptyPolar } };
  await syncWorkspace(nobodyPays, place.workspaceId, clock);
  expect(await plan()).toMatchObject({ planId: "pro" });
});

const emptyPolar: typeof fetch = async () =>
  Response.json({ items: [], pagination: { total_count: 0, max_page: 0 } });

test("only signed events count, and a failure asks Polar to send the event again", async () => {
  const { db, settings, polar, pay, deliver, plan, clock } = await openShop();
  const subscription = await pay("pro-month");
  const { headers, body } = await polar.eventAbout("subscription.active", subscription);
  const send = (changed: Record<string, string>, text = body) =>
    receivePolarEvent(
      new Request("https://tessera.test/api/polar", {
        method: "POST",
        headers: { ...headers, ...changed },
        body: text,
      }),
      db,
      settings,
      polar.asFetch,
      clock,
    );
  expect((await send({ "webhook-signature": "v1,AAAA" })).status).toBe(403);
  expect((await send({}, body.replace("active", "paused"))).status).toBe(403);
  expect((await send({ "webhook-timestamp": "1" })).status).toBe(403);
  expect((await send({ "webhook-id": "another" })).status).toBe(403);
  expect((await send({ "content-length": "1000001" })).status).toBe(413);

  polar.state.isDown = true;
  expect((await deliver("subscription.active", subscription, "first")).status).toBe(503);
  expect(await plan()).toMatchObject({ planId: "free" });
  polar.state.isDown = false;
  expect((await deliver("subscription.active", subscription, "first")).status).toBe(200);
  expect(await plan()).toMatchObject({ planId: "pro" });

  const elsewhere = { ...subscription, metadata: { workspace_id: "gone" } };
  expect(await said(await deliver("subscription.active", elsewhere))).toEqual([200, "ignored"]);
  expect((await deliver("benefit.created", {})).status).toBe(202);
  expect((await receivePolarEvent(new Request("https://t.test"), db, null)).status).toBe(404);
});

test("the hourly look finds what no event told", async () => {
  const { polar, pay, plan, look, pass } = await openShop();
  const subscription = await pay("pro-month");
  await pay("pack-10");
  await look();
  expect(await plan()).toMatchObject({ planId: "pro", creditsLeft: 10 });

  const stored = polar.subscriptions.get(String(subscription.id));
  if (stored === undefined) throw new Error("expected a subscription");
  stored.status = "past_due";
  pass(60 * MINUTE);
  await look();
  expect(await plan()).toMatchObject({ planId: "pro", subscriptionStatus: "past_due" });

  polar.state.isDown = true;
  pass(60 * MINUTE);
  await expect(look()).rejects.toMatchObject({ status: 503 });
  expect(await plan()).toMatchObject({ planId: "pro" });

  polar.state.isDown = false;
  stored.status = "canceled";
  pass(60 * MINUTE);
  await look();
  expect(await plan()).toMatchObject({ planId: "free", creditsLeft: 10 });
});

test("a product that the settings do not name leaves the plan as it is", async () => {
  const { polar, pay, deliver, plan, pass } = await openShop();
  const subscription = await pay("pro-month");
  await deliver("subscription.active", subscription);
  const stored = polar.subscriptions.get(String(subscription.id));
  if (stored === undefined) throw new Error("expected a subscription");
  stored.product_id = "not-in-the-settings";
  pass(MINUTE);
  await deliver("subscription.updated", stored);
  expect(await plan()).toMatchObject({ planId: "pro", productId: "pro-month" });
});

test("bought credits are added once and taken back by a refund", async () => {
  const { db, pay, deliver, plan, pass } = await openShop();
  const order = await pay("pack-10");
  await deliver("order.paid", order);
  pass(MINUTE);
  await deliver("order.updated", order);
  expect(await plan()).toMatchObject({ planId: "free", creditsLeft: 10 });

  order.status = "partially_refunded";
  order.refunded_amount = 100;
  pass(MINUTE);
  await deliver("order.refunded", order);
  expect(await plan()).toMatchObject({ creditsLeft: 8 });
  await db.update(workspacePlan).set({ creditsLeft: 3 });
  order.status = "refunded";
  pass(MINUTE);
  await deliver("order.refunded", order);
  expect(await plan()).toMatchObject({ creditsLeft: 0 });
  expect(await db.select().from(creditGrant)).toMatchObject([{ credits: 10, refunded: 10 }]);
});

test("a larger plan starts at once, a smaller one when the period ends", async () => {
  const { polar, pay, deliver, plan, page, pass, change } = await openShop();
  await deliver("subscription.active", await pay("pro-month"));
  const sentTo = () => polar.asked.findLast(({ method }) => method === "PATCH")?.body;

  pass(MINUTE);
  await change({ kind: "plan", product: "pro-year" });
  expect(sentTo()).toEqual({ product_id: "pro-year", proration_behavior: "invoice" });
  expect(await page()).toMatchObject({ subscription: { period: "year", next: null } });

  pass(MINUTE);
  await change({ kind: "plan", product: "pro-month" });
  expect(sentTo()).toEqual({ product_id: "pro-month", proration_behavior: "next_period" });
  expect(await page()).toMatchObject({
    subscription: { period: "year", next: { name: "Pro", period: "month" } },
  });
  pass(MINUTE);
  await change({ kind: "keep" });
  expect(await page()).toMatchObject({ subscription: { next: null } });

  pass(MINUTE);
  await change({ kind: "end" });
  expect(await plan()).toMatchObject({ planId: "pro", endsWithPeriod: true });
  await expect(change({ kind: "plan", product: "team-month" })).rejects.toMatchObject({
    status: 409,
  });
  pass(MINUTE);
  await change({ kind: "keep" });
  expect(await plan()).toMatchObject({ endsWithPeriod: false });

  polar.state.declinesCards = true;
  pass(MINUTE);
  await expect(change({ kind: "plan", product: "team-month" })).rejects.toThrow(
    "The card could not be charged",
  );
  expect(await plan()).toMatchObject({ planId: "pro" });
});

test("a plan paid by the person has room for the members and never for fewer", async () => {
  const { db, project, pay, deliver, plan, page, pass, change, place, billing, clock } =
    await openShop();
  await addMember(db, project, "Nam", { role: "developer" });
  await expect(
    buy(billing, place, { product: "team-month", seats: 1 }, clock),
  ).rejects.toMatchObject({ status: 409 });
  await deliver("subscription.active", await pay("pro-month"));
  pass(MINUTE);
  await change({ kind: "plan", product: "team-month" });
  expect(await plan()).toMatchObject({ planId: "team", seatLimit: 2, wordLimit: null });

  pass(MINUTE);
  await change({ kind: "seats", seats: 4 });
  expect(await page()).toMatchObject({
    seats: { used: 2, limit: 4, members: 2 },
    subscription: { sellsSeats: true },
  });
  await expect(change({ kind: "seats", seats: 1 })).rejects.toMatchObject({ status: 409 });
  await expect(change({ kind: "seats", seats: 1.5 })).rejects.toMatchObject({ status: 400 });
});

test("one workspace cannot pay twice, and only the buyer opens the card page", async () => {
  const { db, project, billing, place, pay, page, clock } = await openShop();
  await expect(buy(billing, place, { product: "not-sold", seats: 1 }, clock)).rejects.toMatchObject(
    { status: 404 },
  );
  await pay("pro-month");
  await expect(buy(billing, place, { product: "pro-year", seats: 1 }, clock)).rejects.toMatchObject(
    { status: 409 },
  );

  expect(await visitPortal(billing, place, clock())).toContain("https://polar.test/portal");
  const id = await addMember(db, project, "Nam", { role: "owner" });
  const other = { id, email: "nam@tessera.test" };
  await expect(visitPortal(billing, { ...place, buyer: other }, clock())).rejects.toMatchObject({
    status: 403,
  });
  expect(await page(other)).toMatchObject({ subscription: { buyer: "Mai", isBuyer: false } });
});

test("a running paid plan has to end before its workspace or its buyer goes", async () => {
  const { db, workspaceId, buyer, pay, deliver, pass, change, clock } = await openShop();
  await deliver("subscription.active", await pay("pro-month"));
  const paid = { status: 409, message: expect.stringContaining("Acme has a paid plan") };
  await expect(deleteWorkspace(db, workspaceId, "Acme", clock())).rejects.toMatchObject(paid);
  await expect(deleteAccount(db, buyer.id, clock())).rejects.toMatchObject(paid);
  pass(MINUTE);
  await change({ kind: "end" });
  await deleteWorkspace(db, workspaceId, "Acme", clock());
  await deleteAccount(db, buyer.id, clock());
});

test("two checkouts that were both paid leave one plan that renews", async () => {
  const { polar, billing, place, pay, plan, change, look, clock } = await openShop();
  const addresses = [];
  for (const product of ["pro-month", "team-month", "pro-month"]) {
    addresses.push(await buy(billing, place, { product, seats: 3 }, clock));
  }
  for (const address of addresses) polar.pay(address.slice(address.lastIndexOf("/") + 1));
  polar.state.declinesChanges = true;
  await syncWorkspace(billing, place.workspaceId, clock);
  expect(await plan()).toMatchObject({ planId: "team", seatLimit: 3 });
  expect(polar.live().filter((held) => held.cancel_at_period_end)).toEqual([]);

  polar.state.declinesChanges = false;
  await look();
  const renewing = () => polar.live().filter((held) => !held.cancel_at_period_end);
  expect(renewing()).toMatchObject([{ product_id: "team-month" }]);
  await change({ kind: "end" });
  expect(renewing()).toEqual([]);
  await change({ kind: "keep" });
  expect(renewing()).toMatchObject([{ product_id: "team-month" }]);
  await expect(pay("pro-month")).rejects.toMatchObject({ status: 409 });
});

test("a subscription that slips between two pages does not cost the workspace its plan", async () => {
  const { polar, billing, place, pay, plan, clock } = await openShop();
  await pay("pro-month");
  await syncWorkspace(billing, place.workspaceId, clock);
  const withoutIt: typeof fetch = async (input, init) => {
    const { searchParams } = new URL(new Request(input, init).url);
    return searchParams.has("metadata[workspace_id]")
      ? polar.asFetch(input, init)
      : emptyPolar(input, init);
  };
  const shifting = { ...billing, polar: { ...billing.polar, fetch: withoutIt } };
  await syncEverything(shifting, clock);
  expect(await plan()).toMatchObject({ planId: "pro" });
});

test("a refund takes back what was sold, whatever the pack holds today", async () => {
  const { polar, billing, place, pay, plan, clock } = await openShop();
  const order = await pay("pack-10");
  await syncWorkspace(billing, place.workspaceId, clock);
  const { creditsLeft } = await plan();
  expect(creditsLeft).toBeGreaterThan(1);
  const packs = billing.plans.packs.map((pack) => ({ ...pack, credits: 1 }));
  const stored = polar.orders.get(String(order.id));
  if (stored === undefined) throw new Error("expected an order");
  stored.status = "refunded";
  await syncWorkspace({ ...billing, plans: { ...billing.plans, packs } }, place.workspaceId, clock);
  expect(await plan()).toMatchObject({ creditsLeft: 0 });
});

test("other workspaces keep their plan when one of them pays", async () => {
  const { db, pay, look, plan, clock } = await openShop();
  const other = await addWorkspace(db, "Other");
  await pay("pro-month");
  await look();
  expect(await plan()).toMatchObject({ planId: "pro" });
  expect(await readWorkspacePlan(db, other, clock())).toMatchObject({
    planId: "free",
    subscriptionId: null,
  });
});

test("the count runs as a job and is not asked for while it has nothing to do", async () => {
  const { db, billing, look, project, actorId, clock, plan } = await openShop();
  await createKey(db, project, { name: "a", sourceText: "Two words" }, actorId, clock());
  await look();
  expect(await plan()).toMatchObject({ countedAt: null });
  const deps = { db, billing, clock } as JobDeps;
  expect(await countWordsInTurn({}, deps)).toBe("done");
  expect(await plan()).toMatchObject({ words: 2, countedAt: clock() });
  expect(await countWordsInTurn({}, { ...deps, billing: null })).toBe("done");
});

test("old events are forgotten after a month", async () => {
  const { db, pay, deliver, look, pass } = await openShop();
  await deliver("subscription.active", await pay("pro-month"));
  pass(29 * DAY);
  await look();
  expect(await db.select().from(billingEvent)).toHaveLength(1);
  pass(2 * DAY);
  await look();
  expect(await db.select().from(billingEvent)).toEqual([]);
});
